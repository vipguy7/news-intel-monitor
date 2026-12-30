"""Local SQLite persistence for personal Myanmar OSINT monitoring.

Stores user-logged incidents (e.g., Telegram/local reports of airstrikes
and village burnings), bookmarked intelligence items with analyst notes,
and custom watchlist keywords / RSS feeds.
"""

from __future__ import annotations

import contextlib
import json
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class MonitorStore:
    """Thread-safe per-operation SQLite store for personal analyst workflows."""

    def __init__(self, db_path: str | Path) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    @contextlib.contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(str(self.db_path), timeout=10.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA busy_timeout=5000")
        try:
            with conn:
                yield conn
        finally:
            conn.close()

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS manual_incidents (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title TEXT NOT NULL,
                    category TEXT NOT NULL,
                    state TEXT DEFAULT '',
                    township TEXT DEFAULT '',
                    lat REAL,
                    lon REAL,
                    event_date TEXT NOT NULL,
                    burned_houses INTEGER DEFAULT 0,
                    casualties INTEGER DEFAULT 0,
                    actors TEXT DEFAULT '[]',
                    source_note TEXT DEFAULT '',
                    source_url TEXT DEFAULT '',
                    verified INTEGER DEFAULT 0,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS bookmarks (
                    item_id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    category TEXT NOT NULL,
                    source TEXT DEFAULT '',
                    url TEXT DEFAULT '',
                    published TEXT DEFAULT '',
                    location TEXT DEFAULT '',
                    analyst_note TEXT DEFAULT '',
                    payload_json TEXT DEFAULT '{}',
                    saved_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS watchlist_keywords (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    keyword TEXT NOT NULL UNIQUE,
                    category TEXT DEFAULT 'custom',
                    enabled INTEGER DEFAULT 1,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS custom_feeds (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    url TEXT NOT NULL UNIQUE,
                    lang TEXT DEFAULT 'en',
                    enabled INTEGER DEFAULT 1,
                    created_at TEXT NOT NULL
                );
                """
            )
            # Seed default high-priority watchlist keywords if empty
            count = conn.execute("SELECT COUNT(*) FROM watchlist_keywords").fetchone()[0]
            if count == 0:
                now = _utc_now_iso()
                defaults = [
                    ("airstrike", "airstrike"),
                    ("village burned", "village_arson"),
                    ("torched", "village_arson"),
                    ("military column", "military_column"),
                    ("paramotor", "airstrike"),
                    ("လေကြောင်း", "airstrike"),
                    ("မီးရှို့", "village_arson"),
                    ("စစ်ကြောင်း", "military_column"),
                ]
                conn.executemany(
                    "INSERT OR IGNORE INTO watchlist_keywords (keyword, category, enabled, created_at) VALUES (?, ?, 1, ?)",
                    [(kw, cat, now) for kw, cat in defaults],
                )

    @staticmethod
    def _hydrate_incident(row: sqlite3.Row) -> dict[str, Any]:
        res = dict(row)
        try:
            res["actors"] = json.loads(res.get("actors") or "[]")
        except json.JSONDecodeError:
            res["actors"] = []
        res["verified"] = bool(res.get("verified"))
        return res

    # --- Manual Incidents ---

    def list_incidents(self, limit: int = 200) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM manual_incidents ORDER BY event_date DESC, id DESC LIMIT ?",
                (limit,),
            ).fetchall()
        return [self._hydrate_incident(r) for r in rows]

    def add_incident(self, data: dict[str, Any]) -> dict[str, Any]:
        now = _utc_now_iso()
        actors = json.dumps(data.get("actors") or [])
        with self._connect() as conn:
            cur = conn.execute(
                """
                INSERT INTO manual_incidents (
                    title, category, state, township, lat, lon, event_date,
                    burned_houses, casualties, actors, source_note, source_url,
                    verified, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    str(data["title"]).strip(),
                    str(data.get("category") or "military_column").strip(),
                    str(data.get("state") or "").strip(),
                    str(data.get("township") or "").strip(),
                    float(data["lat"]) if data.get("lat") is not None else None,
                    float(data["lon"]) if data.get("lon") is not None else None,
                    str(data.get("event_date") or now[:10]).strip(),
                    int(data.get("burned_houses") or 0),
                    int(data.get("casualties") or 0),
                    actors,
                    str(data.get("source_note") or "").strip(),
                    str(data.get("source_url") or "").strip(),
                    1 if data.get("verified") else 0,
                    now,
                ),
            )
            row_id = cur.lastrowid
            row = conn.execute("SELECT * FROM manual_incidents WHERE id = ?", (row_id,)).fetchone()
        return self._hydrate_incident(row)

    def update_incident(self, incident_id: int, data: dict[str, Any]) -> dict[str, Any] | None:
        with self._connect() as conn:
            existing = conn.execute("SELECT * FROM manual_incidents WHERE id = ?", (incident_id,)).fetchone()
            if not existing:
                return None
            cur_actors = existing["actors"]
            if "actors" in data:
                cur_actors = json.dumps(data.get("actors") or [])
            conn.execute(
                """
                UPDATE manual_incidents SET
                    title = ?, category = ?, state = ?, township = ?,
                    lat = ?, lon = ?, event_date = ?, burned_houses = ?,
                    casualties = ?, actors = ?, source_note = ?, source_url = ?,
                    verified = ?
                WHERE id = ?
                """,
                (
                    str(data.get("title", existing["title"])).strip() or existing["title"],
                    str(data.get("category", existing["category"])).strip() or existing["category"],
                    str(data.get("state", existing["state"]) or "").strip(),
                    str(data.get("township", existing["township"]) or "").strip(),
                    float(data["lat"]) if "lat" in data and data["lat"] is not None else (None if "lat" in data and data["lat"] is None else existing["lat"]),
                    float(data["lon"]) if "lon" in data and data["lon"] is not None else (None if "lon" in data and data["lon"] is None else existing["lon"]),
                    str(data.get("event_date", existing["event_date"])).strip() or existing["event_date"],
                    int(data.get("burned_houses", existing["burned_houses"]) or 0),
                    int(data.get("casualties", existing["casualties"]) or 0),
                    cur_actors,
                    str(data.get("source_note", existing["source_note"]) or "").strip(),
                    str(data.get("source_url", existing["source_url"]) or "").strip(),
                    1 if data.get("verified", existing["verified"]) else 0,
                    incident_id,
                ),
            )
            updated = conn.execute("SELECT * FROM manual_incidents WHERE id = ?", (incident_id,)).fetchone()
        return self._hydrate_incident(updated)

    def delete_incident(self, incident_id: int) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM manual_incidents WHERE id = ?", (incident_id,))
            return cur.rowcount > 0

    def toggle_incident_verified(self, incident_id: int) -> dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM manual_incidents WHERE id = ?", (incident_id,)).fetchone()
            if not row:
                return None
            new_val = 0 if row["verified"] else 1
            conn.execute("UPDATE manual_incidents SET verified = ? WHERE id = ?", (new_val, incident_id))
            updated = conn.execute("SELECT * FROM manual_incidents WHERE id = ?", (incident_id,)).fetchone()
        return self._hydrate_incident(updated)

    # --- Bookmarks ---

    def list_bookmarks(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute("SELECT * FROM bookmarks ORDER BY saved_at DESC").fetchall()
        out = []
        for r in rows:
            d = dict(r)
            try:
                d["payload"] = json.loads(d.pop("payload_json") or "{}")
            except json.JSONDecodeError:
                d["payload"] = {}
            out.append(d)
        return out

    def upsert_bookmark(self, data: dict[str, Any]) -> dict[str, Any]:
        now = _utc_now_iso()
        payload_json = json.dumps(data.get("payload") or {}, default=str)
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO bookmarks (
                    item_id, title, category, source, url, published, location,
                    analyst_note, payload_json, saved_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(item_id) DO UPDATE SET
                    analyst_note = excluded.analyst_note,
                    saved_at = excluded.saved_at
                """,
                (
                    str(data["item_id"]),
                    str(data["title"]),
                    str(data.get("category") or "general"),
                    str(data.get("source") or ""),
                    str(data.get("url") or ""),
                    str(data.get("published") or ""),
                    str(data.get("location") or ""),
                    str(data.get("analyst_note") or ""),
                    payload_json,
                    now,
                ),
            )
            row = conn.execute("SELECT * FROM bookmarks WHERE item_id = ?", (str(data["item_id"]),)).fetchone()
        d = dict(row)
        d["payload"] = json.loads(d.pop("payload_json") or "{}")
        return d

    def delete_bookmark(self, item_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM bookmarks WHERE item_id = ?", (item_id,))
            return cur.rowcount > 0

    # --- Watchlist Keywords & Custom Feeds ---

    def list_keywords(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute("SELECT * FROM watchlist_keywords ORDER BY id ASC").fetchall()
        return [{**dict(r), "enabled": bool(r["enabled"])} for r in rows]

    def add_keyword(self, keyword: str, category: str = "custom") -> dict[str, Any]:
        now = _utc_now_iso()
        kw = keyword.strip()
        with self._connect() as conn:
            conn.execute(
                "INSERT OR IGNORE INTO watchlist_keywords (keyword, category, enabled, created_at) VALUES (?, ?, 1, ?)",
                (kw, category.strip() or "custom", now),
            )
            row = conn.execute("SELECT * FROM watchlist_keywords WHERE keyword = ?", (kw,)).fetchone()
        return {**dict(row), "enabled": bool(row["enabled"])}

    def delete_keyword(self, kw_id: int) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM watchlist_keywords WHERE id = ?", (kw_id,))
            return cur.rowcount > 0

    def toggle_keyword(self, kw_id: int) -> dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM watchlist_keywords WHERE id = ?", (kw_id,)).fetchone()
            if not row:
                return None
            new_val = 0 if row["enabled"] else 1
            conn.execute("UPDATE watchlist_keywords SET enabled = ? WHERE id = ?", (new_val, kw_id))
            updated = conn.execute("SELECT * FROM watchlist_keywords WHERE id = ?", (kw_id,)).fetchone()
        return {**dict(updated), "enabled": bool(updated["enabled"])}

    def list_custom_feeds(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute("SELECT * FROM custom_feeds ORDER BY id ASC").fetchall()
        return [{**dict(r), "enabled": bool(r["enabled"])} for r in rows]

    def add_custom_feed(self, name: str, url: str, lang: str = "en") -> dict[str, Any]:
        now = _utc_now_iso()
        with self._connect() as conn:
            conn.execute(
                "INSERT OR IGNORE INTO custom_feeds (name, url, lang, enabled, created_at) VALUES (?, ?, ?, 1, ?)",
                (name.strip(), url.strip(), lang.strip() or "en", now),
            )
            row = conn.execute("SELECT * FROM custom_feeds WHERE url = ?", (url.strip(),)).fetchone()
        return {**dict(row), "enabled": bool(row["enabled"])}

    def delete_custom_feed(self, feed_id: int) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM custom_feeds WHERE id = ?", (feed_id,))
            return cur.rowcount > 0

    def toggle_custom_feed(self, feed_id: int) -> dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM custom_feeds WHERE id = ?", (feed_id,)).fetchone()
            if not row:
                return None
            new_val = 0 if row["enabled"] else 1
            conn.execute("UPDATE custom_feeds SET enabled = ? WHERE id = ?", (new_val, feed_id))
            updated = conn.execute("SELECT * FROM custom_feeds WHERE id = ?", (feed_id,)).fetchone()
        return {**dict(updated), "enabled": bool(updated["enabled"])}


# ---------------------------------------------------------------------------
# Optional API Key Status & Local .env Helpers
# ---------------------------------------------------------------------------

_TRACKED_KEYS = (
    "NASA_FIRMS_API_KEY",
    "ACLED_EMAIL",
    "ACLED_PASSWORD",
    "UCDP_ACCESS_TOKEN",
    "CLOUDFLARE_RADAR_TOKEN",
)


def get_env_key_status() -> dict[str, bool]:
    """Return boolean availability of optional intelligence API keys (never values)."""
    return {
        "nasa_firms": bool(os.environ.get("NASA_FIRMS_API_KEY")),
        "acled": bool(os.environ.get("ACLED_EMAIL") and os.environ.get("ACLED_PASSWORD")),
        "ucdp": bool(os.environ.get("UCDP_ACCESS_TOKEN")),
        "cloudflare_radar": bool(os.environ.get("CLOUDFLARE_RADAR_TOKEN")),
        "neo4j": bool(os.environ.get("NEO4J_URI") and os.environ.get("NEO4J_USERNAME") and os.environ.get("NEO4J_PASSWORD")),
    }


def save_env_keys(env_file: Path, updates: dict[str, str]) -> dict[str, bool]:
    """Persist provided non-empty keys into local .env and os.environ."""
    existing: dict[str, str] = {}
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            stripped = line.strip()
            if not stripped or stripped.startswith("#") or "=" not in stripped:
                continue
            k, v = stripped.split("=", 1)
            existing[k.strip()] = v.strip()

    for key in _TRACKED_KEYS:
        if key in updates:
            val = (updates[key] or "").strip()
            if val:
                existing[key] = val
                os.environ[key] = val
            elif updates[key] == "":
                existing.pop(key, None)
                os.environ.pop(key, None)

    lines = [
        "# Myanmar Conflict & Affairs Monitor — Local Optional API Keys",
        "# Keep this file private; never commit secrets.",
    ]
    for k, v in existing.items():
        lines.append(f"{k}={v}")
    env_file.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return get_env_key_status()
