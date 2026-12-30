"""Tests for Myanmar Conflict & OSINT Monitor."""

from __future__ import annotations

import sys
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import AsyncMock, patch

import httpx
import pytest

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from myanmar_intel.classifier import classify_myanmar_event, is_myanmar_relevant
from myanmar_intel.engine import X_OSINT_SOURCES, MYANMAR_RSS_FEEDS, build_entity_graph, compute_snapshot_analytics, export_events_csv
from myanmar_intel.gazetteer import geolocate_text, is_in_myanmar_bbox, nearest_township
import myanmar_intel.neo4j_store as neo4j_module
from myanmar_intel.neo4j_store import Neo4jGraphStore
import myanmar_intel.translator as translator_module
from myanmar_intel.store import MonitorStore
from myanmar_intel.translator import _parse_translation_rows, translate_items
import app as monitor_app


def test_gazetteer_english_and_burmese():
    g1 = geolocate_text("Junta jet bombed Depayin township in Sagaing")
    assert g1 is not None
    assert g1["location"] == "Depayin"
    assert g1["state"] == "Sagaing"
    assert g1["precision"] == "township"

    g2 = geolocate_text("စစ်ကောင်စီတပ်များ မြောက်ဦးမြို့နယ်ကို လေကြောင်းတိုက်ခိုက်")
    assert g2 is not None
    assert g2["location"] == "Mrauk-U"
    assert g2["state"] == "Rakhine"

    g3 = geolocate_text("Clashes reported across Kachin State")
    assert g3 is not None
    assert g3["state"] == "Kachin"
    assert g3["precision"] == "state"

    assert is_in_myanmar_bbox(21.93, 94.88) is True
    assert is_in_myanmar_bbox(50.45, 30.52) is False


def test_translation_json_parsing_filters_unknown_and_malformed_rows():
    rows = _parse_translation_rows(
        '[{"id":"a","title_my":"ခေါင်းစဉ်","summary_my":"အကျဉ်းချုပ်"},'
        '{"id":"unknown","title_my":"မသုံးရ","summary_my":""},'
        '{"id":"missing-title","summary_my":"မပြည့်စုံ"}]',
        {"a", "missing-title"},
    )
    assert rows == [{"id": "a", "title_my": "ခေါင်းစဉ်", "summary_my": "အကျဉ်းချုပ်"}]


@pytest.mark.asyncio
async def test_translation_missing_configuration_fails_closed(monkeypatch):
    monkeypatch.delenv("BUILT_IN_FORGE_API_URL", raising=False)
    monkeypatch.delenv("BUILT_IN_FORGE_API_KEY", raising=False)
    with pytest.raises(RuntimeError, match="not configured"):
        await translate_items([{"id": "x", "title": "English headline", "lang": "en"}])

    near = nearest_township(22.10, 95.15)
    assert near is not None
    assert near["name"] == "Monywa"

    g4 = geolocate_text("Clashes near Kalewa and Ramree reported")
    assert g4 is not None
    assert g4["location"] in ("Kalewa", "Ramree")

    g5 = geolocate_text("ပုသိမ်မြို့နယ်တွင် အရေးပေါ်အခြေအနေ")
    assert g5 is not None
    assert g5["location"] == "Pathein"
    assert g5["state"] == "Ayeyarwady"


def test_classifier_airstrike_arson_and_counts():
    c1 = classify_myanmar_event(
        "Junta fighter jet bombs Pale monastery, 4 civilians killed",
        "Witnesses say Yak-130 carried out airstrike",
    )
    assert c1["category"] == "airstrike"
    assert c1["severity"] >= 9
    assert c1["reported_killed"] == 4
    assert "Myanmar Air Force" in c1["actors"]

    c2 = classify_myanmar_event(
        "Troops torched village in Yinmabin, 45 houses burned down",
        "Pyusawhti militia raided the area",
    )
    assert c2["category"] == "village_arson"
    assert c2["burned_houses"] == 45
    assert "Pyusawhti Militia" in c2["actors"]

    c3 = classify_myanmar_event("စစ်ကောင်စီစစ်ကြောင်း ရွာမီးရှို့ဖျက်ဆီး")
    assert c3["category"] == "village_arson"

    c4 = classify_myanmar_event("စက်တပ်လေထီးဖြင့် ဗုံးကြဲတိုက်ခိုက်ရာ ပြည်သူ ၁၂ ဦး သေဆုံးပြီး နေအိမ် ၄၅ လုံး မီးရှို့ဖျက်ဆီးခံရ")
    assert c4["category"] == "airstrike"
    assert c4["burned_houses"] == 45
    assert c4["reported_killed"] == 12

    assert is_myanmar_relevant("Myanmar junta airstrikes in Sagaing") is True
    assert is_myanmar_relevant("S&P 500 closes higher on tech rally") is False


def test_requested_source_registry_is_present():
    by_name = {feed["name"]: feed for feed in MYANMAR_RSS_FEEDS}
    assert by_name["Karen News"]["url"] == "https://karennews.org/feed/"
    assert by_name["Kachin News"]["tier"] == "ethnic_media"
    assert by_name["Karen Information Center"]["coverage"].startswith("Karen State")
    assert by_name["Shan Herald — Burmese"]["lang"] == "my"
    assert by_name["Benar News — Burmese"]["tier"] == "regional_media"
    assert by_name["Prachatai — Thai"]["lang"] == "th"
    assert by_name["Myanmar–China Trade"]["relevance_filter"] is True
    assert by_name["Scam Centers — Myanmar"]["coverage"].startswith("Scam compounds")
    assert by_name["Thai PBS World — Myanmar"]["relevance_filter"] is True
    assert by_name["Bangkok Post — Myanmar"]["relevance_filter"] is True
    assert by_name["Myanmar–Thailand Border News"]["coverage"].startswith("Mae Sot")
    assert "myanmar.iiss.org" in by_name["IISS Myanmar Conflict Map"]["url"]


def test_approved_x_osint_registry_and_dashboard_contract():
    expected_handles = {
        "@MyanmarWitness",
        "@ACLEDINFO",
        "@IspMyanmar",
        "@IrrawaddyNews",
        "@bnionline1",
        "@TheChindwin",
        "@YeMyoHein5",
        "@Cen4infoRes",
    }
    assert {source["handle"] for source in X_OSINT_SOURCES} == expected_handles
    assert all(source["status"] == "approved_catalog" for source in X_OSINT_SOURCES)
    assert all(source["url"].startswith("https://x.com/") for source in X_OSINT_SOURCES)

    dashboard = (ROOT / "static" / "index.html").read_text(encoding="utf-8")
    assert 'data-tab="xosint"' in dashboard
    assert "snapshot?.sources_health?.x_osint_sources" in dashboard
    assert "Catalog only" in dashboard


def test_entity_graph_schema_and_dashboard_contract():
    graph = build_entity_graph([{
        "id": "report-1",
        "title": "Airstrike near Depayin",
        "category": "airstrike",
        "source_name": "Myanmar Witness",
        "geo": {"location": "Depayin", "state": "Sagaing", "precision": "township"},
        "actors": ["Myanmar Air Force"],
        "reported_killed": 4,
        "watchlist_hits": ["Depayin"],
    }])
    assert graph["schema_version"] == "1.0"
    assert {node["type"] for node in graph["nodes"]} >= {"Event", "Place", "Organization", "Source", "Fatality", "Keyword"}
    assert {edge["type"] for edge in graph["edges"]} >= {"LOCATED_IN", "INVOLVES_GROUP", "SOURCED_FROM", "CAUSED_FATALITY", "MENTIONS"}

    dashboard = (ROOT / "static" / "index.html").read_text(encoding="utf-8")
    assert 'data-tab="entity_graph"' in dashboard
    assert "renderEntityGraphTab" in dashboard
    assert "/api/export/entity-graph.canvas" in dashboard


def test_neo4j_runtime_configuration_is_optional_and_complete(monkeypatch):
    for key in ("NEO4J_URI", "NEO4J_USERNAME", "NEO4J_PASSWORD", "NEO4J_DATABASE"):
        monkeypatch.delenv(key, raising=False)
    assert Neo4jGraphStore.from_env() is None

    monkeypatch.setenv("NEO4J_URI", "bolt://localhost:7687")
    monkeypatch.setenv("NEO4J_USERNAME", "neo4j")
    monkeypatch.setenv("NEO4J_PASSWORD", "test-password")
    monkeypatch.setenv("NEO4J_DATABASE", "conflict")
    store = Neo4jGraphStore.from_env()
    assert store is not None
    assert store.uri == "bolt://localhost:7687"
    assert store.username == "neo4j"
    assert store.database == "conflict"


def test_neo4j_sync_uses_constraint_and_parameterized_upserts(monkeypatch):
    class FakeDriver:
        def __init__(self):
            self.calls = []

        def verify_connectivity(self):
            return None

        def execute_query(self, query, **kwargs):
            self.calls.append((query, kwargs))
            return object()

        def close(self):
            return None

    fake_driver = FakeDriver()
    monkeypatch.setattr(neo4j_module, "GraphDatabase", type("FakeGraphDatabase", (), {"driver": staticmethod(lambda *args, **kwargs: fake_driver)}))
    store = Neo4jGraphStore("bolt://localhost:7687", "neo4j", "password")
    result = store.sync_graph({
        "nodes": [{"id": "event:1", "type": "Event", "label": "Airstrike", "weight": 1}],
        "edges": [{"source": "event:1", "target": "source:1", "type": "SOURCED_FROM"}],
    })
    assert result["status"] == "ok"
    assert result["node_count"] == 1
    assert result["edge_count"] == 1
    assert "CREATE CONSTRAINT entity_uid" in fake_driver.calls[0][0]
    assert any("MERGE (n:Entity" in query and "rows" in kwargs for query, kwargs in fake_driver.calls)
    assert any("SOURCED_FROM" in query and kwargs["rows"][0]["type"] == "SOURCED_FROM" for query, kwargs in fake_driver.calls)


def test_monitor_store_crud(tmp_path: Path):
    store = MonitorStore(tmp_path / "test.db")
    assert len(store.list_keywords()) >= 5

    inc = store.add_incident({
        "title": "Airstrike near Kani",
        "category": "airstrike",
        "state": "Sagaing",
        "township": "Kani",
        "lat": 22.43,
        "lon": 94.85,
        "burned_houses": 12,
        "casualties": 3,
    })
    assert inc["id"] > 0
    assert inc["verified"] is False
    toggled = store.toggle_incident_verified(inc["id"])
    assert toggled is not None and toggled["verified"] is True
    updated = store.update_incident(inc["id"], {"burned_houses": 30, "title": "Updated airstrike near Kani"})
    assert updated is not None and updated["burned_houses"] == 30 and updated["title"] == "Updated airstrike near Kani"
    assert len(store.list_incidents()) == 1
    assert store.delete_incident(inc["id"]) is True

    bm = store.upsert_bookmark({
        "item_id": "rss-abc",
        "title": "Report on Mrauk-U",
        "category": "Airstrike",
        "analyst_note": "Cross-checked",
    })
    assert bm["analyst_note"] == "Cross-checked"
    assert len(store.list_bookmarks()) == 1
    assert store.delete_bookmark("rss-abc") is True

    kw = store.add_keyword("Paramotor", "airstrike")
    assert kw["keyword"] == "Paramotor"
    kw_off = store.toggle_keyword(kw["id"])
    assert kw_off is not None and kw_off["enabled"] is False
    assert store.delete_keyword(kw["id"]) is True

    cf = store.add_custom_feed("Local OSINT", "https://example.com/feed.xml", "my")
    assert cf["enabled"] is True
    cf_off = store.toggle_custom_feed(cf["id"])
    assert cf_off is not None and cf_off["enabled"] is False
    assert store.delete_custom_feed(cf["id"]) is True


def test_analytics_and_csv_export():
    now = datetime(2026, 12, 15, 10, 0, 0, tzinfo=timezone.utc)
    feed_items = [
        {
            "id": "rss-1",
            "title": "Airstrike hits Depayin",
            "category": "airstrike",
            "published": "2026-12-15T08:00:00Z",
            "burned_houses": 0,
            "reported_killed": 5,
            "actors": ["Myanmar Air Force"],
            "geo": {"location": "Depayin", "state": "Sagaing", "lat": 22.69, "lon": 95.32, "precision": "township"},
        },
        {
            "id": "rss-2",
            "title": "Village torched in Depayin",
            "category": "village_arson",
            "published": "2026-12-15T07:00:00Z",
            "burned_houses": 40,
            "reported_killed": 2,
            "actors": ["Junta / SAC"],
            "geo": {"location": "Depayin", "state": "Sagaing", "lat": 22.70, "lon": 95.33, "precision": "township"},
        },
    ]
    map_events = [
        {
            "id": "rss-1", "origin": "osint_report", "title": "Airstrike hits Depayin",
            "category": "airstrike", "severity": 9, "lat": 22.69, "lon": 95.32,
            "location": "Depayin", "state": "Sagaing", "date": "2026-12-15T08:00:00Z",
            "source": "Myanmar Now", "actors": ["Myanmar Air Force"], "burned_houses": 0, "reported_killed": 5, "url": "",
        },
        {
            "id": "rss-2", "origin": "osint_report", "title": "Village torched in Depayin",
            "category": "village_arson", "severity": 9, "lat": 22.70, "lon": 95.33,
            "location": "Depayin", "state": "Sagaing", "date": "2026-12-15T07:00:00Z",
            "source": "The Irrawaddy", "actors": ["Junta / SAC"], "burned_houses": 40, "reported_killed": 2, "url": "",
        },
    ]
    firms = [{"latitude": 22.68, "longitude": 95.31}]
    aois = [{"name": "mmr-sagaing-dry-zone", "lat": 22.35, "lon": 95.20, "radius_km": 95.0, "kind": "circle"}]

    res = compute_snapshot_analytics(
        feed_items=feed_items,
        map_events=map_events,
        manual_incidents=[],
        firms_fires=firms,
        military_flights=[],
        earthquakes=[],
        aois=aois,
        now=now,
    )
    assert len(res["convergence_hotspots"]) >= 1
    assert res["convergence_hotspots"][0]["state"] == "Sagaing"
    assert res["impact_totals"]["burned_houses_total"] == 40
    assert res["impact_totals"]["killed_total"] == 7
    assert res["aoi_sitreps"][0]["airstrikes"] == 1
    assert res["aoi_sitreps"][0]["firms_fires"] == 1
    assert len(res["daily_timeline"]) == 14

    csv_text = export_events_csv(map_events)
    assert "Airstrike hits Depayin" in csv_text
    assert "Myanmar Air Force" in csv_text


@pytest.mark.asyncio
async def test_api_routes(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(monitor_app, "DATA_DIR", tmp_path)
    monkeypatch.setattr(monitor_app, "_engine", None)
    monkeypatch.setattr(monitor_app, "_snapshot_cache", None)

    fake_snapshot = {
        "timestamp": "2026-12-02T08:00:00Z",
        "kpis": {
            "airstrikes": 2,
            "village_arson": 1,
            "military_columns": 3,
            "artillery_drone": 0,
            "humanitarian": 1,
            "total_reports": 7,
            "geolocated_events": 4,
            "firms_hotspots": 0,
            "acled_events": 0,
            "regional_flights": 0,
            "manual_logs": 0,
            "bookmarks": 0,
        },
        "state_breakdown": [{"state": "Sagaing", "total": 3, "airstrike": 2, "village_arson": 1, "military_column": 0, "artillery_drone": 0}],
        "feed_items": [],
        "map_events": [
            {
                "id": "ev-1",
                "origin": "osint_report",
                "title": "Test strike in Pale",
                "category": "airstrike",
                "severity": 9,
                "lat": 21.93,
                "lon": 94.88,
                "location": "Pale",
                "state": "Sagaing",
                "date": "2026-12-02T07:00:00Z",
                "source": "Myanmar Now",
                "actors": ["Myanmar Air Force"],
                "burned_houses": 0,
                "reported_killed": 2,
                "url": "",
            }
        ],
        "firms": {"configured": False, "fires": [], "count": 0},
        "acled": {"count": 0, "error": "unconfigured"},
        "ucdp": {"count": 0, "error": "unconfigured"},
        "military_flights": [],
        "military_installations": [],
        "hdx": {"datasets": [], "count": 0},
        "displacement": {"unhcr_summary": None, "corridors": []},
        "internet_outages": [],
        "earthquakes": [],
        "gdelt_hostility": None,
        "aois": [],
        "bookmarks": [],
        "manual_incidents": [],
        "watchlist_keywords": [],
        "custom_feeds": [],
        "sources_health": {"keys": {}, "rss_ok": [], "rss_failed": []},
    }

    with patch.object(monitor_app.MyanmarIntelEngine, "get_snapshot", new=AsyncMock(return_value=fake_snapshot)):
        transport = httpx.ASGITransport(app=monitor_app.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            r_home = await client.get("/")
            assert r_home.status_code == 200
            assert "MYANMAR CONFLICT" in r_home.text

            r_health = await client.get("/api/health")
            assert r_health.status_code == 200
            assert r_health.json()["status"] == "ok"

            r_gaz = await client.get("/api/gazetteer")
            assert r_gaz.status_code == 200
            assert "Sagaing" in r_gaz.json()["states"]

            r_snap = await client.get("/api/snapshot")
            assert r_snap.status_code == 200
            assert r_snap.json()["kpis"]["airstrikes"] == 2

            r_brief = await client.get("/api/brief?format=json")
            assert r_brief.status_code == 200
            assert "Sagaing" in r_brief.json()["markdown"]

            r_inc = await client.post("/api/incidents", json={
                "title": "Test village arson in Pale",
                "category": "village_arson",
                "state": "Sagaing",
                "township": "Pale",
                "lat": 21.93,
                "lon": 94.88,
                "burned_houses": 20,
            })
            assert r_inc.status_code == 201
            inc_id = r_inc.json()["incident"]["id"]
            assert (await client.post(f"/api/incidents/{inc_id}/verify")).status_code == 200
            r_patch = await client.patch(f"/api/incidents/{inc_id}", json={"burned_houses": 35})
            assert r_patch.status_code == 200
            assert r_patch.json()["incident"]["burned_houses"] == 35
            assert (await client.delete(f"/api/incidents/{inc_id}")).status_code == 200

            r_kw = await client.post("/api/keywords", json={"keyword": "Yak-130", "category": "airstrike"})
            assert r_kw.status_code == 201
            kw_id = r_kw.json()["keyword"]["id"]
            r_kw_tog = await client.post(f"/api/keywords/{kw_id}/toggle")
            assert r_kw_tog.status_code == 200 and r_kw_tog.json()["keyword"]["enabled"] is False
            assert (await client.delete(f"/api/keywords/{kw_id}")).status_code == 200

            r_feed = await client.post("/api/feeds", json={"name": "Test Feed", "url": "https://example.com/rss", "lang": "my"})
            assert r_feed.status_code == 201
            feed_id = r_feed.json()["feed"]["id"]
            r_feed_tog = await client.post(f"/api/feeds/{feed_id}/toggle")
            assert r_feed_tog.status_code == 200 and r_feed_tog.json()["feed"]["enabled"] is False
            assert (await client.delete(f"/api/feeds/{feed_id}")).status_code == 200

            r_csv = await client.get("/api/export/events?format=csv&state=Sagaing")
            assert r_csv.status_code == 200
            assert "Test strike in Pale" in r_csv.text

            r_canvas = await client.get("/api/export/entity-graph.canvas")
            assert r_canvas.status_code == 200
            assert r_canvas.headers["content-disposition"].endswith('"myanmar-entity-graph.canvas"')
            assert set(r_canvas.json()) == {"nodes", "edges"}

            r_json = await client.get("/api/export/events?format=json&category=airstrike")
            assert r_json.status_code == 200
            assert r_json.json()["count"] == 1

            r_aoi = await client.get("/api/aois")
            assert r_aoi.status_code == 200
            assert len(r_aoi.json()["aois"]) >= 6


@pytest.mark.asyncio
async def test_translation_endpoint_validation():
    transport = httpx.ASGITransport(app=monitor_app.app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        empty = await client.post("/api/translate", json={})
        assert empty.status_code == 400

        too_many = await client.post(
            "/api/translate",
            json={"items": [{"id": str(i), "title": "Headline", "lang": "en"} for i in range(9)]},
        )
        assert too_many.status_code == 400


@pytest.mark.asyncio
async def test_translation_falls_back_to_next_live_model(monkeypatch):
    class FakeResponse:
        def __init__(self, payload, status=200):
            self.payload = payload
            self.status_code = status

        def raise_for_status(self):
            if self.status_code >= 400:
                raise RuntimeError("unsupported model")

        def json(self):
            return self.payload

    class FakeClient:
        def __init__(self, *args, **kwargs):
            self.models = []

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return None

        async def post(self, _url, *, headers, json):
            self.models.append(json["model"])
            if json["model"] == "retired-model":
                return FakeResponse({"error": "unsupported"}, status=400)
            return FakeResponse({"choices": [{"message": {"content": '[{"id":"a","title_my":"ဒီပဲယင်းအနီး လေကြောင်းတိုက်ခိုက်မှု","summary_my":""}]'}}]})

    client = FakeClient()
    monkeypatch.setattr(translator_module.httpx, "AsyncClient", lambda *args, **kwargs: client)
    monkeypatch.setenv("TRANSLATION_MODELS", "retired-model,gpt-6-luna")
    translator_module._CACHE.clear()
    result = await translator_module.translate_items([{"id": "a", "title": "Airstrike near Depayin", "lang": "en"}])
    assert result["model"] == "gpt-6-luna"
    assert result["translated"] == 1
    assert result["translations"][0]["title_my"].startswith("ဒီပဲယင်း")


@pytest.mark.asyncio
async def test_translation_splits_long_json_batches_and_requires_complete_rows(monkeypatch):
    class FakeResponse:
        status_code = 200

        def __init__(self, payload):
            self.payload = payload

        def raise_for_status(self):
            return None

        def json(self):
            return self.payload

    class FakeClient:
        request_sizes = []
        payloads = []

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return None

        async def post(self, _url, *, headers, json):
            batch = translator_module.json.loads(json["messages"][1]["content"])
            self.request_sizes.append(len(json["messages"][1]["content"]))
            self.payloads.append(json)
            rows = [
                {"id": item["id"], "title_my": f"ဘာသာပြန် {item['id']}", "summary_my": ""}
                for item in batch
            ]
            return FakeResponse({"choices": [{"message": {"content": translator_module.json.dumps(rows, ensure_ascii=False)}}]})

    client = FakeClient()
    monkeypatch.setattr(translator_module.httpx, "AsyncClient", lambda *args, **kwargs: client)
    monkeypatch.setenv("TRANSLATION_MODELS", "gemini-3.8-flash")
    translator_module._CACHE.clear()
    items = [
        {"id": str(i), "title": "Long conflict headline " + ("x" * 850), "summary": "Summary", "lang": "en"}
        for i in range(4)
    ]

    result = await translator_module.translate_items(items)

    assert result["translated"] == 4
    assert len(result["translations"]) == 4
    assert len(client.request_sizes) > 1
    assert max(client.request_sizes) <= translator_module.MAX_BATCH_SOURCE_CHARS + 100
    assert all(payload["max_tokens"] == 1536 for payload in client.payloads)


def test_translation_payload_budget_is_bounded_for_gpt_fallback(monkeypatch):
    monkeypatch.delenv("TRANSLATION_MAX_OUTPUT_TOKENS", raising=False)
    payload = translator_module._model_payload("gpt-6-luna", [])
    assert payload["max_completion_tokens"] == 1536
    assert payload["reasoning"] == {"effort": "none"}


@pytest.mark.asyncio
async def test_assistant_endpoint_validates_and_uses_gemini_flash(monkeypatch):
    transport = httpx.ASGITransport(app=monitor_app.app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        empty = await client.post("/api/assistant", json={})
        assert empty.status_code == 400

        too_long = await client.post("/api/assistant", json={"message": "x" * 2001})
        assert too_long.status_code == 400

    class FakeResponse:
        status_code = 200

        def raise_for_status(self):
            return None

        def json(self):
            return {"choices": [{"message": {"content": "Use the latest feed and verify independently."}}]}

    class FakeClient:
        request_body = None

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return None

        async def post(self, _url, *, headers, json):
            self.request_body = json
            return FakeResponse()

    fake_client = FakeClient()
    async def fake_snapshot(force=False):
        return {"timestamp": "2026-12-19T00:00:00Z", "kpis": {}, "subject_alerts": [], "feed_items": []}

    asgi_client = httpx.AsyncClient(transport=httpx.ASGITransport(app=monitor_app.app), base_url="http://test")
    monkeypatch.setattr(monitor_app, "_get_snapshot", fake_snapshot)
    monkeypatch.setattr(monitor_app.httpx, "AsyncClient", lambda *args, **kwargs: fake_client)
    monkeypatch.setenv("BUILT_IN_FORGE_API_URL", "https://forge.example")
    monkeypatch.setenv("BUILT_IN_FORGE_API_KEY", "test-key")

    response = await asgi_client.post("/api/assistant", json={"message": "What changed?", "history": []})
    await asgi_client.aclose()
    assert response.status_code == 200
    assert response.json()["model"] == "gemini-3.8-flash"
    assert fake_client.request_body is not None
    assert fake_client.request_body["model"] == "gemini-3.8-flash"
