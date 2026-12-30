"""Core Myanmar Intelligence Engine built on world-intel-mcp.

Combines world-intel-mcp's Fetcher, Cache, CircuitBreaker, AOIStore, and
source modules (ACLED, UCDP, HDX, NASA FIRMS, OpenSky/adsb.lol, UNHCR,
Cloudflare Radar, USGS, GDELT) with verified Myanmar-specific English &
Burmese OSINT RSS feeds, Burmese/English event classification, and
township-level geolocation.
"""

from __future__ import annotations

import asyncio
import csv
import hashlib
import html
import io
import logging
import os
import re
import time
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import feedparser

from world_intel_mcp.analysis.aoi import AOIStore, aoi_contains
from world_intel_mcp.analysis.convergence import detect_convergence
from world_intel_mcp.analysis.focal_points import detect_focal_points
from world_intel_mcp.cache import Cache
from world_intel_mcp.circuit_breaker import CircuitBreaker
from world_intel_mcp.fetcher import Fetcher, recording_stale_serves
from world_intel_mcp.sources import (
    conflict,
    displacement,
    infrastructure,
    migration,
    military,
    news,
    seismology,
    wildfire,
)
from world_intel_mcp.sources.freshness import text_answer_freshness

from .classifier import (
    MYANMAR_CATEGORIES,
    classify_myanmar_event,
    is_myanmar_relevant,
)
from .gazetteer import (
    DEFAULT_WATCH_ZONES,
    MILITARY_INSTALLATIONS,
    MYANMAR_FIRMS_BBOX,
    STATES_REGIONS,
    geolocate_text,
    is_in_myanmar_bbox,
    nearest_township,
)
from .neo4j_store import Neo4jGraphStore
from .store import MonitorStore, get_env_key_status

logger = logging.getLogger("myanmar-monitor.engine")

# Approved X and OSINT sources. These are displayed as a provenance catalog
# until an authorized recurring X/API or publisher relay is configured.
X_OSINT_SOURCES: list[dict[str, Any]] = [
    {
        "id": "myanmar_witness_x",
        "name": "Myanmar Witness",
        "handle": "@MyanmarWitness",
        "url": "https://x.com/MyanmarWitness",
        "kind": "OSINT investigation",
        "coverage": "Verified human-rights incidents, airstrikes, geolocation, and UGC evidence",
        "role": "Verification and corroboration",
        "tier": "A",
        "status": "approved_catalog",
    },
    {
        "id": "acled_x",
        "name": "ACLED",
        "handle": "@ACLEDINFO",
        "url": "https://x.com/ACLEDINFO",
        "kind": "Conflict-event data",
        "coverage": "Subnational conflict events, fatalities, and civilian exposure",
        "role": "Structured event data and trend scoring",
        "tier": "A",
        "status": "approved_catalog",
    },
    {
        "id": "isp_myanmar_x",
        "name": "ISP–Myanmar",
        "handle": "@IspMyanmar",
        "url": "https://x.com/IspMyanmar",
        "kind": "Conflict-analysis think tank",
        "coverage": "Myanmar Conflict & Security Tracker and airstrike risk baselines",
        "role": "Periodic risk and escalation context",
        "tier": "A",
        "status": "approved_catalog",
    },
    {
        "id": "irrawaddy_x",
        "name": "The Irrawaddy English",
        "handle": "@IrrawaddyNews",
        "url": "https://x.com/IrrawaddyNews",
        "kind": "National publisher",
        "coverage": "National conflict, airstrikes, displacement, and border reporting",
        "role": "Fast national lead detection",
        "tier": "A/B",
        "status": "approved_catalog",
    },
    {
        "id": "bni_x",
        "name": "Burma News International",
        "handle": "@bnionline1",
        "url": "https://x.com/bnionline1",
        "kind": "Ethnic-media network",
        "coverage": "Ethnic regions nationwide and regional civilian-impact reporting",
        "role": "Regional discovery and corroboration",
        "tier": "A/B",
        "status": "approved_catalog",
    },
    {
        "id": "chindwin_x",
        "name": "Chindwin News Agency",
        "handle": "@TheChindwin",
        "url": "https://x.com/TheChindwin",
        "kind": "Regional publisher",
        "coverage": "Sagaing, Kachin, northern Shan, Chin, and resistance conflict",
        "role": "Fast local leads; second-source required",
        "tier": "B",
        "status": "approved_catalog",
    },
    {
        "id": "ye_myo_hein_x",
        "name": "Ye Myo Hein",
        "handle": "@YeMyoHein5",
        "url": "https://x.com/YeMyoHein5",
        "kind": "Independent analyst",
        "coverage": "Multi-region conflict and airstrike event clusters",
        "role": "Analyst signal only; not standalone confirmation",
        "tier": "B",
        "status": "approved_catalog",
    },
    {
        "id": "cir_x",
        "name": "Centre for Information Resilience",
        "handle": "@Cen4infoRes",
        "url": "https://x.com/Cen4infoRes",
        "kind": "Parent OSINT organization",
        "coverage": "Human-rights investigations, disinformation, and Myanmar Witness work",
        "role": "Investigation announcements; do not double-count Myanmar Witness",
        "tier": "A",
        "status": "approved_catalog",
    },
]

# Verified Myanmar English & Burmese OSINT RSS feeds (live-tested)
#
# The query-backed feeds intentionally keep the upstream site in the query so
# the dashboard can cover outlets without a stable public RSS endpoint while
# still linking analysts to the originating article.
MYANMAR_RSS_FEEDS: list[dict[str, Any]] = [
    {"name": "The Irrawaddy", "url": "https://www.irrawaddy.com/feed", "lang": "en", "tier": "independent"},
    {"name": "Myanmar Now", "url": "https://myanmar-now.org/en/feed/", "lang": "en", "tier": "independent"},
    {"name": "DVB English", "url": "https://english.dvb.no/feed/", "lang": "en", "tier": "independent"},
    {"name": "RFA Myanmar", "url": "https://www.rfa.org/english/news/myanmar/rss2.xml", "lang": "en", "tier": "wire"},
    {"name": "BNI Online", "url": "https://www.bnionline.net/en/rss.xml", "lang": "en", "tier": "ethnic_media"},
    {
        "name": "Google News Myanmar Conflict",
        "url": "https://news.google.com/rss/search?q=Myanmar+(airstrike+OR+bombed+OR+burned+OR+village+OR+junta)&hl=en-US&gl=US&ceid=US:en",
        "lang": "en",
        "tier": "aggregator",
    },
    {"name": "Irrawaddy Burmese", "url": "https://burma.irrawaddy.com/feed", "lang": "my", "tier": "independent"},
    {"name": "Myanmar Now Burmese", "url": "https://myanmar-now.org/mm/feed/", "lang": "my", "tier": "independent"},
    {"name": "DVB Burmese", "url": "https://burmese.dvb.no/feed/", "lang": "my", "tier": "independent"},
    {"name": "RFA Burmese", "url": "https://www.rfa.org/burmese/rss2.xml", "lang": "my", "tier": "wire"},
    {"name": "BNI Burmese", "url": "https://www.bnionline.net/mm/rss.xml", "lang": "my", "tier": "ethnic_media"},
    {
        "name": "Karen News",
        "url": "https://karennews.org/feed/",
        "lang": "en",
        "tier": "ethnic_media",
        "coverage": "Karen State, Tanintharyi, and Thailand-border communities",
        "source_url": "https://karennews.org/",
    },
    {
        "name": "Kachin News",
        "url": "https://kachinnews.com/feed/",
        "lang": "en",
        "tier": "ethnic_media",
        "coverage": "Kachin State and northern Myanmar",
        "source_url": "https://kachinnews.com/",
    },
    {
        "name": "Thai PBS World — Myanmar",
        "url": "https://news.google.com/rss/search?q=site%3Athaipbsworld.com+Myanmar&hl=en-US&gl=US&ceid=US%3Aen",
        "lang": "en",
        "tier": "regional_media",
        "coverage": "Thailand and Myanmar regional reporting",
        "source_url": "https://www.thaipbsworld.com/",
        "relevance_filter": True,
    },
    {
        "name": "Bangkok Post — Myanmar",
        "url": "https://news.google.com/rss/search?q=site%3Abangkokpost.com+Myanmar&hl=en-US&gl=US&ceid=US%3Aen",
        "lang": "en",
        "tier": "regional_media",
        "coverage": "Thailand policy, border, and Myanmar reporting",
        "source_url": "https://www.bangkokpost.com/",
        "relevance_filter": True,
    },
    {
        "name": "Myanmar–Thailand Border News",
        "url": "https://news.google.com/rss/search?q=%28%22Thailand+Myanmar%22+OR+%22Thai-Myanmar%22+OR+%22Myanmar+border%22+OR+Myawaddy+OR+Mae+Sot+OR+Tak%29&hl=en-US&gl=US&ceid=US%3Aen",
        "lang": "en",
        "tier": "regional_media",
        "coverage": "Mae Sot–Myawaddy, Tak, border trade, refugees, and cross-border security",
        "source_url": "https://news.google.com/",
        "relevance_filter": True,
    },
    {
        "name": "Myanmar Ethnic Media — Karen/Shan/Kachin",
        "url": "https://news.google.com/rss/search?q=%28site%3Akarennews.org+OR+site%3Aenglish.shannews.org+OR+site%3Abnionline.net+OR+site%3Akachinnews.com%29+Myanmar&hl=en-US&gl=US&ceid=US%3Aen",
        "lang": "en",
        "tier": "ethnic_media",
        "coverage": "Ethnic-state reporting from Karen, Shan, Kachin, and allied outlets",
        "source_url": "https://www.bnionline.net/en/",
        "relevance_filter": True,
    },
    {
        "name": "IISS Myanmar Conflict Map",
        "url": "https://news.google.com/rss/search?q=site%3Amyanmar.iiss.org%2Fanalysis+Myanmar&hl=en-US&gl=US&ceid=US%3Aen",
        "lang": "en",
        "tier": "think_tank",
        "coverage": "IISS conflict analysis and Myanmar Conflict Map research",
        "source_url": "https://myanmar.iiss.org/",
        "relevance_filter": True,
    },
    {
        "name": "Karen Information Center",
        "url": "https://kicnews.org/feed/",
        "lang": "en",
        "tier": "ethnic_media",
        "coverage": "Karen State local news and border communities",
        "source_url": "https://kicnews.org/",
    },
    {
        "name": "Independent Mon News Agency",
        "url": "https://monnews.org/feed/",
        "lang": "en",
        "tier": "ethnic_media",
        "coverage": "Mon State, Thai–Myanmar border, and trade",
        "source_url": "https://monnews.org/",
    },
    {
        "name": "Shan Herald — English",
        "url": "https://english.shannews.org/feed",
        "lang": "en",
        "tier": "ethnic_media",
        "coverage": "Shan State, Tachileik, Muse, and border trade",
        "source_url": "https://english.shannews.org/",
    },
    {
        "name": "Shan Herald — Burmese",
        "url": "https://shannews.org/feed",
        "lang": "my",
        "tier": "ethnic_media",
        "coverage": "Shan State, Muse, Kokang, and local-language reporting",
        "source_url": "https://shannews.org/",
    },
    {
        "name": "Kachin News Group",
        "url": "https://www.kachinnews.com/feed",
        "lang": "en",
        "tier": "ethnic_media",
        "coverage": "Kachin State, China border, jade, and rare-earth routes",
        "source_url": "https://www.kachinnews.com/",
    },
    {
        "name": "Benar News — Burmese",
        "url": "https://www.benarnews.org/arc/outboundfeeds/burmese/rss/",
        "lang": "my",
        "tier": "regional_media",
        "coverage": "Border, rights, and security reporting in Burmese",
        "source_url": "https://www.benarnews.org/burmese/",
    },
    {
        "name": "The Diplomat — Myanmar",
        "url": "https://thediplomat.com/feed/",
        "lang": "en",
        "tier": "regional_media",
        "coverage": "Regional analysis and China–Myanmar relations",
        "source_url": "https://thediplomat.com/",
    },
    {
        "name": "Nikkei Asia — Myanmar",
        "url": "https://asia.nikkei.com/rss/feed/nar",
        "lang": "en",
        "tier": "regional_media",
        "coverage": "Supply chains, investment, and China–Myanmar trade",
        "source_url": "https://asia.nikkei.com/",
    },
    {
        "name": "South China Morning Post — Myanmar",
        "url": "https://www.scmp.com/rss/4/feed",
        "lang": "en",
        "tier": "regional_media",
        "coverage": "China-facing regional framing and cross-border economy",
        "source_url": "https://www.scmp.com/",
    },
    {
        "name": "Prachatai English — Myanmar",
        "url": "https://prachataienglish.com/rss.xml",
        "lang": "en",
        "tier": "regional_media",
        "coverage": "Rights, migration, and Thailand border policy",
        "source_url": "https://prachataienglish.com/",
    },
    {
        "name": "Prachatai — Thai",
        "url": "https://feeds.feedburner.com/prachatai",
        "lang": "th",
        "tier": "regional_media",
        "coverage": "Thai-language rights, migration, and border policy",
        "source_url": "https://prachatai.com/",
    },
    {
        "name": "Khaosod — Thai",
        "url": "https://www.khaosod.co.th/feed",
        "lang": "th",
        "tier": "regional_media",
        "coverage": "Thai breaking news, crime, and border reporting",
        "source_url": "https://www.khaosod.co.th/",
    },
    {
        "name": "Thairath — Thai",
        "url": "https://www.thairath.co.th/rss/news",
        "lang": "th",
        "tier": "regional_media",
        "coverage": "High-volume Thai national and regional reporting",
        "source_url": "https://www.thairath.co.th/",
    },
    {
        "name": "Matichon — Thai",
        "url": "https://www.matichon.co.th/feed",
        "lang": "th",
        "tier": "regional_media",
        "coverage": "Thai politics, economy, and regional reporting",
        "source_url": "https://www.matichon.co.th/",
    },
    {
        "name": "Chiang Rai Times",
        "url": "https://www.chiangraitimes.com/feed/",
        "lang": "en",
        "tier": "regional_media",
        "coverage": "Northern Thailand, Mae Sai, and border communities",
        "source_url": "https://www.chiangraitimes.com/",
    },
    {
        "name": "Channel NewsAsia — Asia",
        "url": "https://www.channelnewsasia.com/api/v1/rss-outbound-feed?_format=xml&category=6511",
        "lang": "en",
        "tier": "regional_media",
        "coverage": "Regional wire and scam-network reporting",
        "source_url": "https://www.channelnewsasia.com/",
    },
    {
        "name": "The Nation Thailand — Myanmar",
        "url": "https://news.google.com/rss/search?q=site%3Anationthailand.com+Myanmar&hl=en-US&gl=US&ceid=US%3Aen",
        "lang": "en",
        "tier": "regional_media",
        "coverage": "Thailand policy and Myanmar regional reporting",
        "source_url": "https://www.nationthailand.com/",
        "relevance_filter": True,
    },
    {
        "name": "Khaosod English — Myanmar",
        "url": "https://news.google.com/rss/search?q=site%3Akhaosodenglish.com+Myanmar&hl=en-US&gl=US&ceid=US%3Aen",
        "lang": "en",
        "tier": "regional_media",
        "coverage": "English Thai regional, crime, and border reporting",
        "source_url": "https://www.khaosodenglish.com/",
        "relevance_filter": True,
    },
    {
        "name": "Frontier Myanmar",
        "url": "https://news.google.com/rss/search?q=site%3Afrontiermyanmar.net&hl=en-US&gl=US&ceid=US%3Aen",
        "lang": "en",
        "tier": "independent",
        "coverage": "Investigative Myanmar reporting and border affairs",
        "source_url": "https://www.frontiermyanmar.net/",
        "relevance_filter": True,
    },
    {
        "name": "BNI — Google News discovery",
        "url": "https://news.google.com/rss/search?q=site%3Abnionline.net&hl=en-US&gl=US&ceid=US%3Aen",
        "lang": "en",
        "tier": "ethnic_media",
        "coverage": "Ethnic-state reporting and local conflict coverage",
        "source_url": "https://www.bnionline.net/en/",
        "relevance_filter": True,
    },
    {
        "name": "Narinjara — English",
        "url": "https://news.google.com/rss/search?q=site%3Anarinjara.com&hl=en-US&gl=US&ceid=US%3Aen",
        "lang": "en",
        "tier": "ethnic_media",
        "coverage": "Rakhine State and western Myanmar reporting",
        "source_url": "https://www.narinjara.com/",
        "relevance_filter": True,
    },
    {
        "name": "Scam Centers — Myanmar",
        "url": "https://news.google.com/rss/search?q=scam+center+Myanmar&hl=en-US&gl=US&ceid=US%3Aen",
        "lang": "en",
        "tier": "aggregator",
        "coverage": "Scam compounds, cyber fraud, and Myanmar-linked networks",
        "source_url": "https://news.google.com/",
        "relevance_filter": True,
    },
    {
        "name": "Scam Victims, Trafficking, Repatriation",
        "url": "https://news.google.com/rss/search?q=Myanmar+scam+victims&hl=en-US&gl=US&ceid=US%3Aen",
        "lang": "en",
        "tier": "aggregator",
        "coverage": "Trafficking, rescued victims, and repatriation reporting",
        "source_url": "https://news.google.com/",
        "relevance_filter": True,
    },
    {
        "name": "Myanmar–China Trade",
        "url": "https://news.google.com/rss/search?q=Myanmar+China+trade&hl=en-US&gl=US&ceid=US%3Aen",
        "lang": "en",
        "tier": "aggregator",
        "coverage": "China border crossings, trade corridors, and economic security",
        "source_url": "https://news.google.com/",
        "relevance_filter": True,
    },
    {
        "name": "Tachileik / Mae Sai",
        "url": "https://news.google.com/rss/search?q=Tachileik&hl=en-US&gl=US&ceid=US%3Aen",
        "lang": "en",
        "tier": "aggregator",
        "coverage": "Tachileik–Mae Sai border incidents and trade",
        "source_url": "https://news.google.com/",
        "relevance_filter": True,
    },
    {
        "name": "Myawaddy / Mae Sot",
        "url": "https://news.google.com/rss/search?q=Myawaddy&hl=en-US&gl=US&ceid=US%3Aen",
        "lang": "en",
        "tier": "aggregator",
        "coverage": "Myawaddy–Mae Sot border security, trade, and displacement",
        "source_url": "https://news.google.com/",
        "relevance_filter": True,
    },
    {
        "name": "Shan State — discovery",
        "url": "https://news.google.com/rss/search?q=Shan+State&hl=en-US&gl=US&ceid=US%3Aen",
        "lang": "en",
        "tier": "aggregator",
        "coverage": "Shan State conflict, politics, and border reporting",
        "source_url": "https://news.google.com/",
        "relevance_filter": True,
    },
]

_HTML_TAG_RE = re.compile(r"<[^>]+>")


def _clean_text(raw: str | None, max_len: int = 280) -> str:
    if not raw:
        return ""
    stripped = html.unescape(_HTML_TAG_RE.sub(" ", str(raw)))
    collapsed = " ".join(stripped.split())
    if len(collapsed) > max_len:
        return collapsed[: max_len - 1].rstrip() + "…"
    return collapsed


def _item_id(prefix: str, title: str, url: str) -> str:
    digest = hashlib.sha256(f"{prefix}|{title}|{url}".encode("utf-8", errors="ignore")).hexdigest()[:14]
    return f"{prefix}-{digest}"


def _parse_published_iso(entry: Any) -> str:
    for key in ("published_parsed", "updated_parsed"):
        ts = entry.get(key)
        if ts:
            try:
                return datetime(*ts[:6], tzinfo=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            except Exception:
                pass
    return str(entry.get("published") or entry.get("updated") or "")


class MyanmarIntelEngine:
    """Orchestrates world-intel-mcp sources + Myanmar OSINT feeds & storage."""

    def __init__(self, data_dir: Path) -> None:
        self.data_dir = Path(data_dir)
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.cache_db_path = self.data_dir / "world_intel_cache.db"
        self.cache = Cache(db_path=self.cache_db_path)
        self.breaker = CircuitBreaker()
        self.fetcher = Fetcher(cache=self.cache, breaker=self.breaker)
        self.store = MonitorStore(self.data_dir / "myanmar_monitor.db")
        self._gdelt_lock = asyncio.Lock()
        self.neo4j = Neo4jGraphStore.from_env()

    def open_aoi_store(self) -> AOIStore:
        """Open thread-local AOIStore on the shared cache DB."""
        return AOIStore(self.cache.db_path)

    def seed_default_aois(self) -> list[dict[str, Any]]:
        """Create default Myanmar tactical Watch Zones if no Myanmar AOIs exist yet."""
        aoi_store = self.open_aoi_store()
        try:
            existing = {a["name"] for a in aoi_store.list_all()}
            created = []
            for z in DEFAULT_WATCH_ZONES:
                if z["name"] not in existing:
                    aoi_store.define(
                        name=z["name"],
                        lat=z["lat"],
                        lon=z["lon"],
                        radius_km=z["radius_km"],
                    )
                    created.append(z)
            return aoi_store.list_all()
        finally:
            aoi_store.close()

    async def _fetch_myanmar_rss(self) -> dict[str, Any]:
        """Fetch verified English + Burmese Myanmar feeds + user custom feeds."""
        feeds = list(MYANMAR_RSS_FEEDS)
        for cf in self.store.list_custom_feeds():
            if cf.get("enabled"):
                feeds.append({
                    "name": cf["name"],
                    "url": cf["url"],
                    "lang": cf.get("lang", "en"),
                    "tier": "custom",
                    "coverage": "Analyst-configured custom source",
                    "source_url": cf["url"],
                })

        sem = asyncio.Semaphore(8)
        failed: list[str] = []
        ok_feeds: list[str] = []

        async def _one(feed: dict[str, str]) -> list[dict[str, Any]]:
            safe = re.sub(r"[^a-z0-9_]", "_", feed["name"].lower())
            source = f"mmr_rss:{safe}"
            async with sem:
                try:
                    xml_text = await asyncio.wait_for(
                        self.fetcher.get_xml(
                            feed["url"],
                            source=source,
                            cache_key=f"mmr:rss:{safe}",
                            cache_ttl=300,
                            timeout=10.0,
                        ),
                        timeout=14.0,
                    )
                except asyncio.TimeoutError:
                    xml_text = None

            if not xml_text:
                failed.append(feed["name"])
                return []

            ok_feeds.append(feed["name"])
            parsed = feedparser.parse(xml_text)
            rows: list[dict[str, Any]] = []
            for entry in parsed.get("entries", [])[:40]:
                title = _clean_text(entry.get("title"), 220)
                if not title:
                    continue
                summary = _clean_text(entry.get("summary") or entry.get("description"), 320)
                link = str(entry.get("link") or "")
                # Targeted Google News queries can still return adjacent stories;
                # verify relevance without filtering direct Myanmar outlets.
                if feed.get("relevance_filter") and not is_myanmar_relevant(f"{title} {summary}"):
                    continue
                rows.append({
                    "id": _item_id("rss", title, link),
                    "title": title,
                    "summary": summary,
                    "url": link,
                    "published": _parse_published_iso(entry),
                    "source_name": feed["name"],
                    "source_tier": feed["tier"],
                    "lang": feed["lang"],
                    "coverage": feed.get("coverage") or "Myanmar conflict and current affairs",
                    "source_url": feed.get("source_url") or feed["url"],
                    "origin_type": "rss",
                })
            return rows

        batches = await asyncio.gather(*(_one(f) for f in feeds))
        items = [item for batch in batches for item in batch]
        return {
            "items": items,
            "feeds_total": len(feeds),
            "feeds_ok": sorted(ok_feeds),
            "feeds_failed": sorted(failed),
        }

    async def _fetch_myanmar_gdelt(self) -> dict[str, Any]:
        """Run targeted Myanmar GDELT searches with a bounded per-query budget.

        GDELT's TLS endpoint can take more than 10 seconds to answer and may
        return 429s. The shared Fetcher still enforces its five-second source
        floor and stale-cache behavior, while this layer prevents one slow
        upstream attempt from hiding the rest of the dashboard cycle.
        """
        async with self._gdelt_lock:
            q_conflict = '(Myanmar OR Burma) (airstrike OR "air strike" OR bombing OR "fighter jet" OR bombed OR paramotor OR burned OR burnt OR torched OR arson OR village OR junta OR troops OR clash OR fighting)'
            q_vol = '(Myanmar OR Burma) (airstrike OR burned OR junta OR clash OR fighting OR troops)'
            q_region_border = '(Myanmar OR Burma) (Thailand OR Thai OR Myawaddy OR "Mae Sot" OR border OR Kachin OR Shan OR Karen OR Rakhine OR Chin OR refugee)'

            async def _bounded(tag: str, query: str, mode: str, limit: int = 60) -> dict[str, Any]:
                try:
                    if mode == "timelinevolraw":
                        result = await asyncio.wait_for(
                            self.fetcher.get_json(
                                news._GDELT_DOC_URL,
                                source="gdelt",
                                cache_key="mmr:gdelt:timelinevol:14d",
                                cache_ttl=1800,
                                params={"query": query, "mode": mode, "timespan": "14d", "format": "json"},
                                timeout=news.GDELT_TIMEOUT,
                            ),
                            timeout=15.0,
                        )
                        return result if isinstance(result, dict) else {"timeline": []}
                    result = await asyncio.wait_for(
                        news.fetch_gdelt_search(self.fetcher, query=query, mode=mode, limit=limit),
                        timeout=15.0,
                    )
                    return result if isinstance(result, dict) else {"articles": []}
                except asyncio.TimeoutError:
                    empty: dict[str, Any] = {"articles": []} if mode == "artlist" else {"timeline": []}
                    empty.update({"error": f"{tag}: timeout after 15s", "degraded": True})
                    return empty
                except Exception as exc:
                    empty: dict[str, Any] = {"articles": []} if mode == "artlist" else {"timeline": []}
                    empty.update({"error": f"{tag}: {type(exc).__name__}: {exc}", "degraded": True})
                    return empty

            res_conflict = await _bounded("conflict_query", q_conflict, "artlist")
            res_region_border = await _bounded("regional_border_query", q_region_border, "artlist")
            vol_raw = await _bounded("timeline_query", q_vol, "timelinevolraw")

        articles: list[dict[str, Any]] = []
        errors: list[str] = []
        for tag, res in (
            ("conflict_query", res_conflict),
            ("regional_border_query", res_region_border),
        ):
            if res.get("error"):
                error_text = str(res["error"])
                errors.append(error_text if error_text.startswith(f"{tag}:") else f"{tag}: {error_text}")
            for a in res.get("articles") or []:
                title = _clean_text(a.get("title"), 220)
                url = str(a.get("url") or "")
                if not title:
                    continue
                # Format GDELT seendate (e.g. 20261202T053000Z) to ISO
                raw_dt = str(a.get("seendate") or "")
                pub = raw_dt
                if len(raw_dt) >= 15 and "T" in raw_dt:
                    try:
                        dt = datetime.strptime(raw_dt[:15], "%Y%m%dT%H%M%S").replace(tzinfo=timezone.utc)
                        pub = dt.strftime("%Y-%m-%dT%H:%M:%SZ")
                    except ValueError:
                        pass
                articles.append({
                    "id": _item_id("gdelt", title, url),
                    "title": title,
                    "summary": f"Domain: {a.get('domain') or 'unknown'} | Country: {a.get('sourcecountry') or 'N/A'}",
                    "url": url,
                    "published": pub,
                    "source_name": a.get("domain") or "GDELT",
                    "source_tier": "gdelt",
                    "lang": str(a.get("language") or "en")[:2].lower(),
                    "origin_type": "gdelt",
                    "coverage": (
                        "Myanmar–Thailand border and ethnic-state reporting"
                        if tag == "regional_border_query"
                        else "Myanmar conflict and current affairs"
                    ),
                })

        hostility_days: list[dict[str, Any]] = []
        if isinstance(vol_raw, dict) and isinstance(vol_raw.get("timeline"), list) and vol_raw["timeline"]:
            by_day: dict[str, int] = defaultdict(int)
            for pt in vol_raw["timeline"][0].get("data") or []:
                stamp = str(pt.get("date") or "")
                val = pt.get("value")
                if len(stamp) >= 8 and isinstance(val, (int, float)):
                    day_iso = f"{stamp[:4]}-{stamp[4:6]}-{stamp[6:8]}"
                    by_day[day_iso] += int(val)
            hostility_days = [{"date": d, "articles": by_day[d]} for d in sorted(by_day)]
        else:
            if vol_raw.get("error"):
                error_text = str(vol_raw["error"])
                errors.append(error_text if error_text.startswith("timeline_query:") else f"timeline_query: {error_text}")
            else:
                errors.append("timeline_query: GDELT volume timeline unavailable")

        return {
            "articles": articles,
            "errors": errors,
            "queries": {
                "conflict": q_conflict,
                "regional_border": q_region_border,
                "volume": q_vol,
            },
            "hostility_timeline": {
                "days": hostility_days,
                "source": "gdelt-doc-2.0",
            },
        }

    async def _fetch_myanmar_firms(self) -> dict[str, Any]:
        """Fetch high-confidence NASA FIRMS thermal hotspots inside Myanmar bbox."""
        key = os.environ.get("NASA_FIRMS_API_KEY")
        if not key:
            return {
                "configured": False,
                "error": "NASA_FIRMS_API_KEY not configured (free key at firms.modaps.eosdis.nasa.gov/api/)",
                "fires": [],
                "count": 0,
            }

        url = f"https://firms.modaps.eosdis.nasa.gov/api/area/csv/{key}/VIIRS_SNPP_NRT/{MYANMAR_FIRMS_BBOX}/2"
        cache_key = "mmr:firms:viirs:2d"
        csv_text = await self.fetcher.get_text(
            url=url,
            source="nasa-firms",
            cache_key=cache_key,
            cache_ttl=1200,
        )
        if csv_text is None:
            return {
                "configured": True,
                "degraded": True,
                "error": "NASA FIRMS request failed or rate limited",
                "fires": [],
                "count": 0,
            }

        fires = wildfire._parse_fires_csv(csv_text)
        enriched = []
        for f in fires[:300]:
            lat = f["latitude"]
            lon = f["longitude"]
            near = nearest_township(lat, lon)
            enriched.append({
                **f,
                "nearest_township": near["name"] if near else None,
                "state": near["state"] if near else None,
                "distance_km": near["distance_km"] if near else None,
            })
        return {
            "configured": True,
            "fires": enriched,
            "count": len(fires),
            "returned": len(enriched),
            "source": "nasa-firms-viirs",
            **text_answer_freshness(self.fetcher, cache_key, csv_text),
        }

    async def _sync_entity_graph(self, graph: dict[str, Any]) -> dict[str, Any]:
        if self.neo4j is None:
            return {
                "configured": False,
                "status": "disabled",
                "degraded": True,
                "error": "NEO4J_URI, NEO4J_USERNAME, and NEO4J_PASSWORD are not configured",
            }
        try:
            return await asyncio.to_thread(self.neo4j.sync_graph, graph)
        except Exception as exc:
            logger.warning("Neo4j graph sync failed: %s", exc)
            return {
                "configured": True,
                "status": "error",
                "degraded": True,
                "error": f"{type(exc).__name__}: {exc}",
            }

    async def get_snapshot(self) -> dict[str, Any]:
        """Gather a complete Myanmar situational intelligence snapshot."""
        cycle_started = time.monotonic()
        now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        keywords = self.store.list_keywords()
        active_kws = [k["keyword"].lower() for k in keywords if k.get("enabled")]

        source_runs: dict[str, dict[str, Any]] = {}

        async def _safe(name: str, coro: Any, timeout: float = 25.0) -> Any:
            started = time.monotonic()
            try:
                result = await asyncio.wait_for(coro, timeout=timeout)
                if not isinstance(result, dict):
                    result = {"data": result}
                result = dict(result)
                structured_errors = result.get("errors")
                first_structured_error = structured_errors[0] if isinstance(structured_errors, list) and structured_errors else None
                source_runs[name] = {
                    "status": "degraded" if result.get("degraded") or result.get("error") or structured_errors else "ok",
                    "duration_ms": round((time.monotonic() - started) * 1000),
                    "error": result.get("error") or first_structured_error,
                }
                return result
            except Exception as exc:
                logger.warning("Source %s failed: %s", name, exc)
                source_runs[name] = {
                    "status": "error",
                    "duration_ms": round((time.monotonic() - started) * 1000),
                    "error": f"{type(exc).__name__}: {exc}",
                }
                return {"error": f"{type(exc).__name__}: {exc}", "degraded": True}

        with recording_stale_serves() as stale_serves:
            (
                rss_res,
            gdelt_res,
            acled_res,
            ucdp_res,
            hdx_res,
            firms_res,
            flights_res,
            disp_res,
            mig_res,
            outage_res,
            quake_res,
            ) = await asyncio.gather(
                _safe("mmr_rss", self._fetch_myanmar_rss(), timeout=22.0),
                _safe("mmr_gdelt", self._fetch_myanmar_gdelt(), timeout=55.0),
                _safe("acled", conflict.fetch_acled_events(self.fetcher, country="Myanmar", days=30, limit=200), timeout=15.0),
                _safe("ucdp", conflict.fetch_ucdp_events(self.fetcher, days=90, limit=250), timeout=15.0),
                _safe("hdx", conflict.fetch_humanitarian_summary(self.fetcher, country="mmr"), timeout=15.0),
                _safe("firms", self._fetch_myanmar_firms(), timeout=15.0),
                _safe("military_flights", military.fetch_military_flights(self.fetcher, bbox="9.0,91.5,29.0,102.0"), timeout=15.0),
                _safe("displacement", displacement.fetch_displacement_summary(self.fetcher), timeout=15.0),
                _safe("migration", migration.fetch_migration_flows(self.fetcher, origin="MMR", limit=15), timeout=15.0),
                _safe("outages", infrastructure.fetch_internet_outages(self.fetcher), timeout=15.0),
                _safe("earthquakes", seismology.fetch_earthquakes(self.fetcher, min_magnitude=3.5, hours=168, limit=50), timeout=12.0),
            )

        stale_sources = sorted({x.source for x in stale_serves})
        for name in ("mmr_rss", "mmr_gdelt", "acled", "ucdp", "hdx", "firms", "military_flights", "displacement", "migration", "outages", "earthquakes"):
            meta = source_runs.setdefault(name, {"status": "unknown", "duration_ms": 0})
            meta["stale_cache"] = name in stale_sources or any(x.source == name or x.source.startswith(name + ":") for x in stale_serves)
            if meta["stale_cache"] and meta.get("status") == "ok":
                meta["status"] = "stale"

        # Merge + deduplicate news/OSINT items from RSS and GDELT
        seen_titles: set[str] = set()
        feed_items: list[dict[str, Any]] = []
        raw_articles = list(rss_res.get("items") or []) + list(gdelt_res.get("articles") or [])

        for art in raw_articles:
            norm = re.sub(r"[^a-z0-9\u1000-\u109f]", "", art["title"].lower())[:80]
            if not norm or norm in seen_titles:
                continue
            seen_titles.add(norm)

            cls = classify_myanmar_event(art["title"], art.get("summary", ""))
            geo = geolocate_text(f"{art['title']} {art.get('summary', '')}")
            combined_lower = f"{art['title']} {art.get('summary', '')}".lower()
            kw_hits = [kw for kw in active_kws if kw in combined_lower]

            feed_items.append({
                **art,
                **cls,
                "geo": geo,
                "watchlist_hits": kw_hits,
            })

        feed_items.sort(key=lambda x: x.get("published") or "", reverse=True)

        # Build unified geolocated map incidents (RSS/GDELT + ACLED + UCDP + Manual Logs)
        map_events: list[dict[str, Any]] = []

        for item in feed_items:
            if item.get("geo") and item["category"] in (
                "airstrike", "village_arson", "military_column", "artillery_drone", "humanitarian"
            ):
                map_events.append({
                    "id": item["id"],
                    "origin": "osint_report",
                    "title": item["title"],
                    "category": item["category"],
                    "category_label": item["category_label"],
                    "color": item["color"],
                    "severity": item["severity"],
                    "lat": item["geo"]["lat"],
                    "lon": item["geo"]["lon"],
                    "location": item["geo"]["location"],
                    "state": item["geo"]["state"],
                    "precision": item["geo"]["precision"],
                    "date": item.get("published") or "",
                    "source": item.get("source_name") or "",
                    "url": item.get("url") or "",
                    "actors": item.get("actors") or [],
                    "burned_houses": item.get("burned_houses"),
                    "reported_killed": item.get("reported_killed"),
                    "summary": item.get("summary") or "",
                })

        # ACLED events for Myanmar
        acled_events = acled_res.get("events") or []
        for ev in acled_events:
            try:
                lat = float(ev["latitude"])
                lon = float(ev["longitude"])
            except (TypeError, ValueError, KeyError):
                continue
            notes = ev.get("notes") or ""
            sub = ev.get("sub_event_type") or ev.get("event_type") or "Conflict"
            cls = classify_myanmar_event(sub, notes)
            map_events.append({
                "id": f"acled-{ev.get('event_id_cnty')}",
                "origin": "acled",
                "title": f"{sub} — {ev.get('location') or ev.get('admin1') or 'Myanmar'}",
                "category": cls["category"],
                "category_label": cls["category_label"],
                "color": cls["color"],
                "severity": cls["severity"],
                "lat": lat,
                "lon": lon,
                "location": ev.get("location") or "",
                "state": ev.get("admin1") or "",
                "precision": "acled_exact",
                "date": ev.get("event_date") or "",
                "source": f"ACLED ({ev.get('source') or 'verified'})",
                "url": "",
                "actors": [a for a in (ev.get("actor1"), ev.get("actor2")) if a],
                "burned_houses": cls.get("burned_houses"),
                "reported_killed": ev.get("fatalities"),
                "summary": notes,
            })

        # UCDP events filtered to Myanmar
        ucdp_all = ucdp_res.get("events") or []
        ucdp_mmr = [e for e in ucdp_all if (e.get("country") or "").lower() in ("myanmar", "myanmar (burma)", "burma")]
        for ev in ucdp_mmr:
            try:
                lat = float(ev["latitude"])
                lon = float(ev["longitude"])
            except (TypeError, ValueError, KeyError):
                continue
            headline = ev.get("source_headline") or ev.get("type_of_violence_label") or "UCDP Event"
            cls = classify_myanmar_event(headline, "")
            map_events.append({
                "id": f"ucdp-{ev.get('id')}",
                "origin": "ucdp",
                "title": headline,
                "category": cls["category"],
                "category_label": cls["category_label"],
                "color": cls["color"],
                "severity": cls["severity"],
                "lat": lat,
                "lon": lon,
                "location": ev.get("region") or "Myanmar",
                "state": "",
                "precision": "ucdp_exact",
                "date": ev.get("date_start") or "",
                "source": "UCDP GED",
                "url": "",
                "actors": [a for a in (ev.get("side_a"), ev.get("side_b")) if a],
                "burned_houses": None,
                "reported_killed": ev.get("best"),
                "summary": ev.get("source_article") or "",
            })

        # User's own logged incidents
        manual_incidents = self.store.list_incidents()
        for inc in manual_incidents:
            if inc.get("lat") is not None and inc.get("lon") is not None:
                cat = inc.get("category") or "military_column"
                cat_cfg = MYANMAR_CATEGORIES.get(cat, MYANMAR_CATEGORIES["military_column"])
                map_events.append({
                    "id": f"manual-{inc['id']}",
                    "origin": "manual_log",
                    "title": inc["title"],
                    "category": cat,
                    "category_label": cat_cfg["label"],
                    "color": cat_cfg["color"],
                    "severity": 9 if cat in ("airstrike", "village_arson") else 7,
                    "lat": inc["lat"],
                    "lon": inc["lon"],
                    "location": inc.get("township") or inc.get("state") or "Myanmar",
                    "state": inc.get("state") or "",
                    "precision": "analyst_logged",
                    "date": inc.get("event_date") or "",
                    "source": "Personal Analyst Log",
                    "url": inc.get("source_url") or "",
                    "actors": inc.get("actors") or [],
                    "burned_houses": inc.get("burned_houses"),
                    "reported_killed": inc.get("casualties"),
                    "summary": inc.get("source_note") or "",
                    "verified": inc.get("verified", False),
                })

        # Filter regional military flights, internet outages, earthquakes, UNHCR to Myanmar
        flights_raw = flights_res.get("aircraft") or flights_res.get("flights") or []
        mmr_flights = [
            f for f in flights_raw
            if f.get("latitude") is not None and f.get("longitude") is not None
        ]

        outages_raw = outage_res.get("outages") or outage_res.get("annotations") or outage_res.get("events") or []
        mmr_outages = [
            o for o in outages_raw
            if "myanmar" in str(o).lower() or "'mm'" in str(o).lower() or '"mm"' in str(o).lower()
        ]

        quakes_raw = quake_res.get("earthquakes") or []
        mmr_quakes = [q for q in quakes_raw if is_in_myanmar_bbox(q.get("latitude"), q.get("longitude"))]

        mmr_unhcr = None
        for row in disp_res.get("by_origin") or []:
            if row.get("iso3") == "MMR" or "myanmar" in (row.get("country") or "").lower():
                mmr_unhcr = row
                break

        # Compute State/Region activity breakdown & KPI summary
        state_stats: dict[str, dict[str, int | float]] = {
            s: {
                "total": 0,
                "airstrike": 0,
                "village_arson": 0,
                "military_column": 0,
                "artillery_drone": 0,
                "burned_houses": 0,
                "reported_killed": 0,
                "firms_fires": 0,
            }
            for s in STATES_REGIONS
        }
        cat_counts: dict[str, int] = {c: 0 for c in MYANMAR_CATEGORIES}

        for item in feed_items:
            cat = item["category"]
            cat_counts[cat] = cat_counts.get(cat, 0) + 1
            st = (item.get("geo") or {}).get("state")
            if st and st in state_stats:
                state_stats[st]["total"] += 1
                if cat in state_stats[st]:
                    state_stats[st][cat] += 1
                state_stats[st]["burned_houses"] += int(item.get("burned_houses") or 0)
                state_stats[st]["reported_killed"] += int(item.get("reported_killed") or 0)

        # Add manual logs into state stats & category counts too
        for inc in manual_incidents:
            cat = inc.get("category") or "military_column"
            cat_counts[cat] = cat_counts.get(cat, 0) + 1
            st = inc.get("state")
            if st and st in state_stats:
                state_stats[st]["total"] += 1
                if cat in state_stats[st]:
                    state_stats[st][cat] += 1
                state_stats[st]["burned_houses"] += int(inc.get("burned_houses") or 0)
                state_stats[st]["reported_killed"] += int(inc.get("casualties") or 0)

        firms_fires = firms_res.get("fires") or []
        for fire in firms_fires:
            st = fire.get("state")
            if st and st in state_stats:
                state_stats[st]["firms_fires"] += 1

        for st, vals in state_stats.items():
            vals["escalation_score"] = round(
                min(
                    100.0,
                    vals["airstrike"] * 8.0
                    + vals["village_arson"] * 8.0
                    + vals["artillery_drone"] * 4.5
                    + vals["military_column"] * 3.0
                    + min(20.0, vals["firms_fires"] * 0.6),
                ),
                1,
            )

        ranked_states = sorted(
            [{"state": k, **v} for k, v in state_stats.items() if v["total"] > 0 or v["firms_fires"] > 0],
            key=lambda x: (x["airstrike"] + x["village_arson"], x["total"], x["firms_fires"]),
            reverse=True,
        )

        # AOI Watch Zones
        aoi_store = self.open_aoi_store()
        try:
            aois = aoi_store.list_all()
        finally:
            aoi_store.close()

        analytics = compute_snapshot_analytics(
            feed_items=feed_items,
            map_events=map_events,
            manual_incidents=manual_incidents,
            firms_fires=firms_fires,
            military_flights=mmr_flights,
            earthquakes=mmr_quakes,
            aois=aois,
        )
        entity_graph = build_entity_graph(feed_items, manual_incidents)
        neo4j_res = await _safe("neo4j_graph", self._sync_entity_graph(entity_graph), timeout=12.0)

        source_health = {
            "keys": get_env_key_status(),
            "rss_ok": rss_res.get("feeds_ok") or [],
            "rss_failed": rss_res.get("feeds_failed") or [],
            "gdelt_errors": (gdelt_res.get("errors") or []) + ([gdelt_res["error"]] if gdelt_res.get("error") else []),
            "gdelt_queries": gdelt_res.get("queries") or {},
            "x_osint_sources": X_OSINT_SOURCES,
            "neo4j": neo4j_res,
            "source_catalog": [
                {
                    "id": "acled",
                    "name": "ACLED Conflict Data",
                    "url": "https://acleddata.com/conflict-data",
                    "kind": "structured_api",
                    "status": source_runs.get("acled", {}).get("status"),
                },
                {
                    "id": "iiss",
                    "name": "IISS Myanmar Conflict Map",
                    "url": "https://myanmar.iiss.org/",
                    "kind": "analysis_feed",
                    "status": "ok" if "IISS Myanmar Conflict Map" in (rss_res.get("feeds_ok") or []) else "degraded",
                },
                {
                    "id": "regional_border_media",
                    "name": "Thailand–Myanmar regional media",
                    "url": "https://www.thaipbsworld.com/",
                    "kind": "rss_and_query_feeds",
                    "status": "ok" if any(
                        name in (rss_res.get("feeds_ok") or [])
                        for name in (
                            "Thai PBS World — Myanmar",
                            "Bangkok Post — Myanmar",
                            "Myanmar–Thailand Border News",
                        )
                    ) else "degraded",
                },
                {
                    "id": "ethnic_media",
                    "name": "Ethnic Myanmar media",
                    "url": "https://www.bnionline.net/en/",
                    "kind": "rss_and_query_feeds",
                    "status": "ok" if any(
                        name in (rss_res.get("feeds_ok") or [])
                        for name in (
                            "BNI Online",
                            "BNI Burmese",
                            "Karen News",
                            "Kachin News",
                            "Myanmar Ethnic Media — Karen/Shan/Kachin",
                        )
                    ) else "degraded",
                },
                {
                    "id": "scam_and_trafficking",
                    "name": "Scam-center and trafficking coverage",
                    "url": "https://news.google.com/",
                    "kind": "keyword_discovery_feeds",
                    "status": "ok" if any(
                        name in (rss_res.get("feeds_ok") or [])
                        for name in (
                            "Scam Centers — Myanmar",
                            "Scam Victims, Trafficking, Repatriation",
                        )
                    ) else "degraded",
                },
            ],
            "breaker_status": self.breaker.status(),
            "telemetry": source_runs,
            "stale_sources": stale_sources,
            "cycle_duration_ms": round((time.monotonic() - cycle_started) * 1000),
            "stale_serves": [
                {"source": x.source, "cache_key": x.cache_key, "age_seconds": round(x.age_seconds, 1)}
                for x in stale_serves
            ],
        }
        subject_alerts = build_subject_alerts(
            feed_items=feed_items,
            convergence_hotspots=analytics["convergence_hotspots"],
            aoi_sitreps=analytics["aoi_sitreps"],
            internet_outages=mmr_outages,
            source_telemetry=source_runs,
            now=datetime.now(timezone.utc),
        )

        return {
            "timestamp": now,
            "kpis": {
                "airstrikes": cat_counts.get("airstrike", 0),
                "village_arson": cat_counts.get("village_arson", 0),
                "military_columns": cat_counts.get("military_column", 0),
                "artillery_drone": cat_counts.get("artillery_drone", 0),
                "humanitarian": cat_counts.get("humanitarian", 0),
                "total_reports": len(feed_items),
                "geolocated_events": len(map_events),
                "firms_hotspots": firms_res.get("count", 0),
                "acled_events": len(acled_events),
                "regional_flights": len(mmr_flights),
                "manual_logs": len(manual_incidents),
                "bookmarks": len(self.store.list_bookmarks()),
                "convergence_zones": len(analytics["convergence_hotspots"]),
            },
            "state_breakdown": ranked_states,
            "feed_items": feed_items[:160],
            "map_events": map_events,
            "firms": firms_res,
            "acled": {
                "count": len(acled_events),
                "error": acled_res.get("error"),
                "reason": acled_res.get("reason"),
            },
            "ucdp": {
                "count": len(ucdp_mmr),
                "error": ucdp_res.get("error"),
                "reason": ucdp_res.get("reason"),
            },
            "military_flights": mmr_flights,
            "military_installations": MILITARY_INSTALLATIONS,
            "hdx": {
                "datasets": (hdx_res.get("datasets") or [])[:12],
                "count": hdx_res.get("count", 0),
            },
            "displacement": {
                "unhcr_summary": mmr_unhcr,
                "year": disp_res.get("year"),
                "corridors": (mig_res.get("corridors") or [])[:10],
                "error": disp_res.get("error") or mig_res.get("error"),
            },
            "internet_outages": mmr_outages,
            "earthquakes": mmr_quakes,
            "gdelt_hostility": gdelt_res.get("hostility_timeline"),
            "aois": aois,
            "entity_graph": entity_graph,
            **analytics,
            "bookmarks": self.store.list_bookmarks(),
            "manual_incidents": manual_incidents,
            "watchlist_keywords": keywords,
            "custom_feeds": self.store.list_custom_feeds(),
            "sources_health": source_health,
            "subject_alerts": subject_alerts,
        }

    def generate_markdown_brief(self, snapshot: dict[str, Any]) -> str:
        """Build a clean, cited Myanmar Situation Brief in Markdown."""
        kpis = snapshot.get("kpis") or {}
        impact = snapshot.get("impact_totals") or {}
        ts = snapshot.get("timestamp") or ""
        lines = [
            "# Myanmar Conflict & Atrocity Monitor — Situation Brief",
            f"_Generated: {ts}_",
            "",
            "## Executive Telemetry",
            f"- **Airstrike Reports:** {kpis.get('airstrikes', 0)}",
            f"- **Village Arson / Scorched-Earth Reports:** {kpis.get('village_arson', 0)}",
            f"- **Troop Column / Ground Clash Reports:** {kpis.get('military_columns', 0)}",
            f"- **Artillery / Shelling / Drone Reports:** {kpis.get('artillery_drone', 0)}",
            f"- **NASA FIRMS Thermal Hotspots (Myanmar 48h):** {kpis.get('firms_hotspots', 0)}",
            f"- **Estimated Houses Burned (OSINT + Analyst Logs):** {impact.get('burned_houses_total', 0)}",
            f"- **Reported Fatalities (OSINT + Analyst Logs):** {impact.get('killed_total', 0)}",
            f"- **Multi-Domain Convergence Hotspots:** {len(snapshot.get('convergence_hotspots') or [])}",
            f"- **Personal Analyst Logs:** {kpis.get('manual_logs', 0)}",
            "",
            "## Most Affected States & Regions",
        ]
        for st in (snapshot.get("state_breakdown") or [])[:8]:
            lines.append(
                f"- **{st['state']}**: {st['total']} reports "
                f"({st['airstrike']} airstrikes, {st['village_arson']} arson, {st['military_column']} troop/clash)"
            )

        conv = snapshot.get("convergence_hotspots") or []
        if conv:
            lines.extend(["", "## Multi-Domain Convergence Hotspots"])
            for c in conv[:6]:
                lines.append(
                    f"- **Near {c.get('nearest_township') or 'Myanmar'} ({c.get('state') or 'Unknown'})** "
                    f"— Score {c['convergence_score']} | {c['event_count']} signals ({', '.join(c['signal_types'])})"
                )

        sitreps = [z for z in (snapshot.get("aoi_sitreps") or []) if z.get("total_events", 0) > 0 or z.get("firms_fires", 0) > 0]
        if sitreps:
            lines.extend(["", "## Watch Zone Sitreps"])
            for z in sitreps[:8]:
                lines.append(
                    f"- **{z['name']}** [{z['risk_level'].upper()}]: {z['total_events']} events "
                    f"(Air {z['airstrikes']}, Arson {z['village_arson']}, FIRMS {z['firms_fires']})"
                )

        for cat_key, heading in (
            ("airstrike", "## Airstrikes & Aerial Bombardment"),
            ("village_arson", "## Village Arson & Scorched-Earth Incidents"),
            ("military_column", "## Troop Columns & Ground Clashes"),
        ):
            lines.extend(["", heading])
            matched = [x for x in (snapshot.get("feed_items") or []) if x.get("category") == cat_key][:10]
            if not matched:
                lines.append("- No items matched in the current feed window.")
            for item in matched:
                loc = (item.get("geo") or {}).get("location") or "Myanmar"
                pub = (item.get("published") or "")[:10]
                lines.append(f"- **[{loc}]** {item['title']} ({item['source_name']}, {pub}) — {item.get('url', '')}")

        manual = snapshot.get("manual_incidents") or []
        if manual:
            lines.extend(["", "## Personal Analyst Incident Log"])
            for inc in manual[:15]:
                lines.append(
                    f"- **[{inc.get('township') or inc.get('state') or 'Myanmar'} | {inc['category']}]** "
                    f"{inc['title']} ({inc['event_date']}) — Houses burned: {inc.get('burned_houses', 0)}, "
                    f"Casualties: {inc.get('casualties', 0)}. {inc.get('source_note', '')}"
                )

        return "\n".join(lines)



def build_subject_alerts(
    *,
    feed_items: list[dict[str, Any]],
    convergence_hotspots: list[dict[str, Any]],
    aoi_sitreps: list[dict[str, Any]],
    internet_outages: list[dict[str, Any]],
    source_telemetry: dict[str, dict[str, Any]],
    now: datetime,
) -> list[dict[str, Any]]:
    """Create conservative, freshness-aware alerts for the six dashboard subjects.

    Counts are limited to timestamped observations from the last 24 hours. An alert
    is suppressed when every source relevant to that subject is degraded or stale,
    preventing cached data from being presented as a real-time confirmation.
    """
    relevant = {
        "air_activity": ("mmr_rss", "mmr_gdelt"),
        "scorched_earth": ("mmr_rss", "mmr_gdelt"),
        "ground_movement": ("mmr_rss", "mmr_gdelt", "acled"),
        "indirect_fire": ("mmr_rss", "mmr_gdelt", "acled"),
        "convergence": ("mmr_rss", "mmr_gdelt", "acled", "firms", "military_flights"),
        "human_impact": ("outages", "displacement", "migration"),
    }
    category_map = {
        "air_activity": {"airstrike"},
        "scorched_earth": {"village_arson"},
        "ground_movement": {"military_column"},
        "indirect_fire": {"artillery_drone"},
    }
    thresholds = {"air_activity": 1, "scorched_earth": 1, "ground_movement": 2, "indirect_fire": 2, "convergence": 1, "human_impact": 1}

    def recent(item: dict[str, Any]) -> bool:
        raw = str(item.get("published") or "")
        try:
            stamp = datetime.fromisoformat(raw.replace("Z", "+00:00"))
            return 0 <= (now - stamp).total_seconds() <= 86400
        except (ValueError, TypeError):
            return False

    alerts: list[dict[str, Any]] = []
    for subject, sources in relevant.items():
        states = [source_telemetry.get(source, {}).get("status", "unknown") for source in sources]
        usable = [state for state in states if state in ("ok", "unknown")]
        stale = [source for source in sources if source_telemetry.get(source, {}).get("stale_cache")]
        if subject in category_map:
            count = sum(1 for item in feed_items if recent(item) and item.get("category") in category_map[subject])
        elif subject == "convergence":
            count = sum(1 for item in convergence_hotspots if float(item.get("convergence_score") or 0) >= 3)
        else:
            count = len(internet_outages) + sum(1 for zone in aoi_sitreps if zone.get("risk_level") in ("critical", "elevated"))
        suppressed = not usable
        triggered = bool(count >= thresholds[subject]) and not suppressed
        degraded_states = [state for state in states if state in ("degraded", "error", "stale")]
        confidence = "low" if suppressed else ("medium" if degraded_states or stale else ("medium" if "unknown" in states else "high"))
        alerts.append({
            "subject": subject,
            "triggered": triggered,
            "count_24h": count,
            "threshold": thresholds[subject],
            "confidence": confidence,
            "stale_sources": stale,
            "suppressed": suppressed,
            "reason": "No usable source response this cycle" if suppressed else ("Cached source involved" if stale else "Fresh enough for trigger evaluation"),
        })
    return alerts


def build_entity_graph(
    feed_items: list[dict[str, Any]],
    manual_incidents: list[dict[str, Any]] | None = None,
    *,
    limit: int = 90,
) -> dict[str, Any]:
    """Build a bounded, Neo4j-ready graph payload from current reports.

    This deliberately remains database-free: the browser can visualize it now,
    while the node/edge shape maps directly to Neo4j labels and relationship
    types when a durable graph backend is added later.
    """
    nodes: dict[str, dict[str, Any]] = {}
    edges: dict[str, dict[str, Any]] = {}

    def add_node(kind: str, label: str | None, *, weight: float = 1.0, meta: dict[str, Any] | None = None) -> str:
        clean = str(label or "").strip()
        if not clean:
            return ""
        node_id = f"{kind.lower()}:{hashlib.sha1(clean.lower().encode('utf-8')).hexdigest()[:12]}"
        if node_id not in nodes:
            nodes[node_id] = {"id": node_id, "type": kind, "label": clean[:100], "weight": 0.0, **(meta or {})}
        nodes[node_id]["weight"] = round(float(nodes[node_id].get("weight", 0)) + weight, 2)
        return node_id

    def add_edge(source: str, relation: str, target: str) -> None:
        if not source or not target or source == target:
            return
        edge_id = f"{source}|{relation}|{target}"
        edges.setdefault(edge_id, {"id": edge_id, "source": source, "target": target, "type": relation})

    reports = list(feed_items or []) + [
        {"id": f"manual-{inc.get('id')}", "title": inc.get("title"), "summary": inc.get("source_note"),
         "category": inc.get("category"), "source_name": inc.get("source_note") or "Analyst log",
         "geo": {"location": inc.get("township"), "state": inc.get("state")},
         "reported_killed": inc.get("casualties"), "burned_houses": inc.get("burned_houses"),
         "actors": [], "watchlist_hits": []}
        for inc in (manual_incidents or [])
    ]
    for item in reports[:160]:
        title = item.get("title") or "Conflict report"
        event_id = add_node("Event", title, weight=1, meta={"category": item.get("category"), "report_id": item.get("id")})
        source_id = add_node("Source", item.get("source_name") or "Unknown source")
        add_edge(event_id, "SOURCED_FROM", source_id)
        geo = item.get("geo") or {}
        place = geo.get("location") or geo.get("state")
        place_id = add_node("Place", place, meta={"state": geo.get("state"), "precision": geo.get("precision")})
        add_edge(event_id, "LOCATED_IN", place_id)
        for actor in (item.get("actors") or [])[:5]:
            actor_id = add_node("Organization", actor)
            add_edge(event_id, "INVOLVES_GROUP", actor_id)
        for keyword in (item.get("watchlist_hits") or [])[:8]:
            keyword_id = add_node("Keyword", keyword)
            add_edge(event_id, "MENTIONS", keyword_id)
        killed = int(item.get("reported_killed") or 0)
        if killed > 0:
            fatality_id = add_node("Fatality", f"{killed} reported fatalities", weight=min(killed, 10), meta={"count": killed})
            add_edge(event_id, "CAUSED_FATALITY", fatality_id)
        burned = int(item.get("burned_houses") or 0)
        if burned > 0:
            impact_id = add_node("HumanImpact", f"{burned} homes burned", weight=min(burned / 5, 10), meta={"burned_houses": burned})
            add_edge(event_id, "RELATED_TO", impact_id)

    ranked = sorted(nodes.values(), key=lambda node: (float(node.get("weight", 0)), node["type"]), reverse=True)[:limit]
    allowed = {node["id"] for node in ranked}
    kept_edges = [edge for edge in edges.values() if edge["source"] in allowed and edge["target"] in allowed]
    return {
        "schema_version": "1.0",
        "labels": ["Person", "Organization", "Place", "Event", "Fatality", "Source", "Keyword", "HumanImpact"],
        "relationship_types": ["REPORTED_IN", "LOCATED_IN", "INVOLVES_PERSON", "INVOLVES_GROUP", "CAUSED_FATALITY", "MENTIONS", "RELATED_TO", "SOURCED_FROM"],
        "nodes": ranked,
        "edges": kept_edges,
        "node_count": len(ranked),
        "edge_count": len(kept_edges),
    }


def compute_snapshot_analytics(
    *,
    feed_items: list[dict[str, Any]],
    map_events: list[dict[str, Any]],
    manual_incidents: list[dict[str, Any]],
    firms_fires: list[dict[str, Any]],
    military_flights: list[dict[str, Any]],
    earthquakes: list[dict[str, Any]],
    aois: list[dict[str, Any]],
    now: datetime | None = None,
) -> dict[str, Any]:
    """Compute convergence hotspots, focal townships, actor tally, AOI sitreps, and 14d timeline."""
    now_dt = now or datetime.now(timezone.utc)

    # 1. Multi-domain Geo-Convergence
    conv_inputs: list[dict[str, Any]] = []
    for ev in map_events:
        conv_inputs.append({
            "lat": ev.get("lat"),
            "lon": ev.get("lon"),
            "type": ev.get("category") or "conflict",
            "weight": 1.6 if ev.get("category") in ("airstrike", "village_arson") else 1.0,
        })
    for fire in firms_fires:
        conv_inputs.append({
            "lat": fire.get("latitude"),
            "lon": fire.get("longitude"),
            "type": "thermal_fire",
            "weight": 1.2,
        })
    for fl in military_flights:
        conv_inputs.append({
            "lat": fl.get("latitude"),
            "lon": fl.get("longitude"),
            "type": "mil_flight",
            "weight": 1.1,
        })
    for eq in earthquakes:
        conv_inputs.append({
            "lat": eq.get("latitude"),
            "lon": eq.get("longitude"),
            "type": "earthquake",
            "weight": 0.9,
        })

    raw_conv = detect_convergence(conv_inputs, resolution=0.65, min_types=2, min_total=3)[:12]
    convergence_hotspots: list[dict[str, Any]] = []
    for h in raw_conv:
        near = nearest_township(h["lat"], h["lon"])
        convergence_hotspots.append({
            **h,
            "nearest_township": near["name"] if near else None,
            "state": near["state"] if near else None,
            "distance_km": near["distance_km"] if near else None,
        })

    # 2. Focal Townships (72h convergence by township) + Top Actors
    focal_inputs: list[dict[str, Any]] = []
    actor_counts: dict[str, int] = defaultdict(int)
    for item in feed_items:
        for actor in item.get("actors") or []:
            actor_counts[actor] += 1
        geo = item.get("geo") or {}
        if geo.get("precision") == "township" and geo.get("location"):
            focal_inputs.append({
                "entity": geo["location"],
                "type": item.get("category") or "conflict",
                "country": geo.get("state") or "Myanmar",
                "timestamp": item.get("published") or "",
                "title": item.get("title") or "",
            })
    for inc in manual_incidents:
        for actor in inc.get("actors") or []:
            actor_counts[actor] += 1
        loc = inc.get("township") or inc.get("state")
        if loc:
            focal_inputs.append({
                "entity": loc,
                "type": inc.get("category") or "conflict",
                "country": inc.get("state") or "Myanmar",
                "timestamp": inc.get("event_date") or "",
                "title": inc.get("title") or "",
            })

    focal_points = detect_focal_points(focal_inputs, min_signals=2, max_age_hours=72.0)[:10]
    top_actors = [
        {"actor": k, "count": v}
        for k, v in sorted(actor_counts.items(), key=lambda kv: kv[1], reverse=True)[:10]
    ]

    # 3. Watch Zone (AOI) Live Sitreps
    aoi_sitreps: list[dict[str, Any]] = []
    for aoi in aois:
        cat_hits: dict[str, int] = defaultdict(int)
        burned = 0
        killed = 0
        recent_titles: list[str] = []
        total_ev = 0

        for ev in map_events:
            lat, lon = ev.get("lat"), ev.get("lon")
            if lat is None or lon is None:
                continue
            if aoi_contains(aoi, float(lat), float(lon)):
                total_ev += 1
                cat = ev.get("category") or "military_column"
                cat_hits[cat] += 1
                burned += int(ev.get("burned_houses") or 0)
                killed += int(ev.get("reported_killed") or 0)
                if len(recent_titles) < 3 and ev.get("title"):
                    recent_titles.append(ev["title"])

        fires_in = 0
        for f in firms_fires:
            lat, lon = f.get("latitude"), f.get("longitude")
            if lat is not None and lon is not None and aoi_contains(aoi, float(lat), float(lon)):
                fires_in += 1

        flights_in = 0
        for fl in military_flights:
            lat, lon = fl.get("latitude"), fl.get("longitude")
            if lat is not None and lon is not None and aoi_contains(aoi, float(lat), float(lon)):
                flights_in += 1

        severe = cat_hits["airstrike"] + cat_hits["village_arson"]
        if severe >= 3 or total_ev >= 6:
            risk = "critical"
        elif severe >= 1 or total_ev >= 2 or fires_in >= 5:
            risk = "elevated"
        else:
            risk = "watch"

        aoi_sitreps.append({
            "name": aoi["name"],
            "lat": aoi["lat"],
            "lon": aoi["lon"],
            "radius_km": aoi["radius_km"],
            "total_events": total_ev,
            "airstrikes": cat_hits["airstrike"],
            "village_arson": cat_hits["village_arson"],
            "military_column": cat_hits["military_column"],
            "artillery_drone": cat_hits["artillery_drone"],
            "firms_fires": fires_in,
            "flights": flights_in,
            "burned_houses": burned,
            "reported_killed": killed,
            "risk_level": risk,
            "recent_titles": recent_titles,
        })

    aoi_sitreps.sort(
        key=lambda z: (z["airstrikes"] + z["village_arson"], z["total_events"], z["firms_fires"]),
        reverse=True,
    )

    # 4. 14-Day Daily Activity & Impact Timeline
    day_keys = [(now_dt.date() - timedelta(days=offset)).isoformat() for offset in range(13, -1, -1)]
    timeline_map: dict[str, dict[str, Any]] = {
        d: {
            "date": d,
            "airstrike": 0,
            "village_arson": 0,
            "military_column": 0,
            "artillery_drone": 0,
            "humanitarian": 0,
            "politics_affairs": 0,
            "total": 0,
            "burned_houses": 0,
            "reported_killed": 0,
        }
        for d in day_keys
    }

    burned_osint = 0
    killed_osint = 0
    for item in feed_items:
        bh = int(item.get("burned_houses") or 0)
        rk = int(item.get("reported_killed") or 0)
        burned_osint += bh
        killed_osint += rk
        day = str(item.get("published") or "")[:10]
        if day in timeline_map:
            cat = item.get("category") or "politics_affairs"
            if cat in timeline_map[day]:
                timeline_map[day][cat] += 1
            timeline_map[day]["total"] += 1
            timeline_map[day]["burned_houses"] += bh
            timeline_map[day]["reported_killed"] += rk

    burned_manual = 0
    killed_manual = 0
    for inc in manual_incidents:
        bh = int(inc.get("burned_houses") or 0)
        rk = int(inc.get("casualties") or 0)
        burned_manual += bh
        killed_manual += rk
        day = str(inc.get("event_date") or "")[:10]
        if day in timeline_map:
            cat = inc.get("category") or "military_column"
            if cat in timeline_map[day]:
                timeline_map[day][cat] += 1
            timeline_map[day]["total"] += 1
            timeline_map[day]["burned_houses"] += bh
            timeline_map[day]["reported_killed"] += rk

    impact_totals = {
        "burned_houses_osint": burned_osint,
        "burned_houses_manual": burned_manual,
        "burned_houses_total": burned_osint + burned_manual,
        "killed_osint": killed_osint,
        "killed_manual": killed_manual,
        "killed_total": killed_osint + killed_manual,
        "active_watch_zones_alert": sum(1 for z in aoi_sitreps if z["risk_level"] in ("critical", "elevated")),
        "convergence_zones": len(convergence_hotspots),
    }

    return {
        "convergence_hotspots": convergence_hotspots,
        "focal_points": focal_points,
        "top_actors": top_actors,
        "aoi_sitreps": aoi_sitreps,
        "daily_timeline": [timeline_map[d] for d in day_keys],
        "impact_totals": impact_totals,
    }


def export_events_csv(events: list[dict[str, Any]]) -> str:
    """Serialize geolocated map/incident events to UTF-8 CSV."""
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "id", "origin", "date", "category", "severity", "location", "state",
        "lat", "lon", "burned_houses", "reported_killed", "actors", "source", "title", "url",
    ])
    for ev in events:
        writer.writerow([
            ev.get("id", ""),
            ev.get("origin", ""),
            ev.get("date", ""),
            ev.get("category", ""),
            ev.get("severity", ""),
            ev.get("location", ""),
            ev.get("state", ""),
            ev.get("lat", ""),
            ev.get("lon", ""),
            ev.get("burned_houses") or 0,
            ev.get("reported_killed") or 0,
            "; ".join(ev.get("actors") or []),
            ev.get("source", ""),
            ev.get("title", ""),
            ev.get("url", ""),
        ])
    return buf.getvalue()
