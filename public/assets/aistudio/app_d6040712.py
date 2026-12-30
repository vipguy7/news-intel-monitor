"""Myanmar Conflict & Atrocity Monitor — Starlette web server.

Serves the interactive tactical dashboard UI and exposes REST + SSE endpoints
powered by world-intel-mcp and the Myanmar OSINT engine.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import httpx
from dotenv import load_dotenv
from starlette.applications import Starlette
from starlette.responses import HTMLResponse, JSONResponse, PlainTextResponse, StreamingResponse
from starlette.routing import Mount, Route
from starlette.staticfiles import StaticFiles

from world_intel_mcp.analysis.aoi import define_aoi, fetch_aoi_brief

from myanmar_intel.classifier import MYANMAR_CATEGORIES
from myanmar_intel.engine import MyanmarIntelEngine, export_events_csv
from myanmar_intel.gazetteer import (
    DEFAULT_WATCH_ZONES,
    MILITARY_INSTALLATIONS,
    STATES_REGIONS,
    TOWNSHIPS,
)
from myanmar_intel.store import get_env_key_status, save_env_keys
from myanmar_intel.translator import MAX_TRANSLATION_ITEMS, translate_items

BASE_DIR = Path(__file__).resolve().parent
ENV_FILE = BASE_DIR / ".env"
load_dotenv(ENV_FILE, override=False)

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("myanmar-monitor.app")

DATA_DIR = BASE_DIR / "data"
STATIC_DIR = BASE_DIR / "static"

_engine: MyanmarIntelEngine | None = None
_snapshot_cache: dict[str, Any] | None = None
_snapshot_cache_ts: float = 0.0
_snapshot_lock = asyncio.Lock()
_SNAPSHOT_MEM_TTL = 45.0


def get_engine() -> MyanmarIntelEngine:
    global _engine
    if _engine is None:
        _engine = MyanmarIntelEngine(DATA_DIR)
        _engine.seed_default_aois()
    return _engine


async def _get_snapshot(force: bool = False) -> dict[str, Any]:
    global _snapshot_cache, _snapshot_cache_ts
    now = time.monotonic()
    if not force and _snapshot_cache is not None and (now - _snapshot_cache_ts) < _SNAPSHOT_MEM_TTL:
        return _snapshot_cache

    async with _snapshot_lock:
        now2 = time.monotonic()
        if not force and _snapshot_cache is not None and (now2 - _snapshot_cache_ts) < _SNAPSHOT_MEM_TTL:
            return _snapshot_cache
        engine = get_engine()
        data = await engine.get_snapshot()
        _snapshot_cache = data
        _snapshot_cache_ts = time.monotonic()
        return data


def _invalidate_snapshot_cache() -> None:
    global _snapshot_cache_ts
    _snapshot_cache_ts = 0.0


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------


async def index(request):
    html_path = STATIC_DIR / "index.html"
    html = html_path.read_text(encoding="utf-8")
    google_key = os.environ.get("GOOGLE_MAPS_API_KEY", "").strip()
    if google_key:
        loader = (
            '<script>window.__GOOGLE_MAPS_API_KEY__ = '
            + json.dumps(google_key)
            + '; window.gm_authFailure = function(){ window.__GOOGLE_MAPS_AUTH_FAILED__ = true; };'
            '</script>'
            '<script src="https://maps.googleapis.com/maps/api/js?v=weekly&key='
            + google_key
            + '"></script>'
        )
    else:
        loader = '<script>window.__GOOGLE_MAPS_AUTH_FAILED__ = true;</script>'
    return HTMLResponse(html.replace("<!-- GOOGLE_MAPS_LOADER -->", loader))


async def manus_routes(request):
    return JSONResponse({"routes": [{"path": "/", "title": "Myanmar Conflict Monitor"}]})


async def api_health(request):
    engine = get_engine()
    return JSONResponse({
        "status": "ok",
        "keys": get_env_key_status(),
        "cache_db": str(engine.cache.db_path),
    })


async def api_telemetry(request):
    """Return the latest freshness, stale-cache, and subject-trigger telemetry."""
    snapshot = await _get_snapshot(force=False)
    return JSONResponse({
        "timestamp": snapshot.get("timestamp"),
        "sources_health": snapshot.get("sources_health") or {},
        "subject_alerts": snapshot.get("subject_alerts") or [],
    })


async def api_gazetteer(request):
    return JSONResponse({
        "states": STATES_REGIONS,
        "townships": TOWNSHIPS,
        "military_installations": MILITARY_INSTALLATIONS,
        "categories": MYANMAR_CATEGORIES,
        "default_watch_zones": DEFAULT_WATCH_ZONES,
    })


async def api_snapshot(request):
    force = request.query_params.get("force") in ("1", "true", "yes")
    data = await _get_snapshot(force=force)
    return JSONResponse(data)


async def api_translate(request):
    """Translate a small batch of non-Burmese feed cards into Burmese."""
    try:
        body = await request.json()
    except Exception:
        return JSONResponse({"error": "Invalid JSON"}, status_code=400)
    items = body.get("items") if isinstance(body, dict) else None
    if not isinstance(items, list) or not items:
        return JSONResponse({"error": "items must be a non-empty array"}, status_code=400)
    if len(items) > MAX_TRANSLATION_ITEMS:
        return JSONResponse(
            {"error": f"Maximum {MAX_TRANSLATION_ITEMS} items per translation request"},
            status_code=400,
        )
    try:
        result = await translate_items(items)
    except ValueError as exc:
        return JSONResponse({"error": str(exc)}, status_code=400)
    except (RuntimeError, httpx.HTTPError) as exc:
        logger.warning("Burmese translation unavailable: %s", exc)
        return JSONResponse(
            {"error": "Burmese translation is temporarily unavailable", "detail": str(exc)},
            status_code=503,
        )
    except Exception as exc:
        logger.exception("Unexpected Burmese translation failure")
        return JSONResponse(
            {"error": "Burmese translation failed", "detail": str(exc)},
            status_code=502,
        )
    return JSONResponse(result)


async def api_assistant(request):
    """Answer analyst questions with bounded current-dashboard context."""
    try:
        body = await request.json()
    except Exception:
        return JSONResponse({"error": "Invalid JSON"}, status_code=400)

    question = str(body.get("message") or "").strip()
    if not question:
        return JSONResponse({"error": "message is required"}, status_code=400)
    if len(question) > 2000:
        return JSONResponse({"error": "message must be 2000 characters or fewer"}, status_code=400)

    history = body.get("history") or []
    if not isinstance(history, list):
        return JSONResponse({"error": "history must be an array"}, status_code=400)

    safe_history: list[dict[str, str]] = []
    for row in history[-10:]:
        if not isinstance(row, dict) or row.get("role") not in {"user", "assistant"}:
            continue
        content = str(row.get("content") or "").strip()[:2000]
        if content:
            safe_history.append({"role": row["role"], "content": content})

    try:
        snapshot = await _get_snapshot(force=False)
    except Exception as exc:
        logger.warning("Assistant context unavailable: %s", exc)
        snapshot = {}

    feed_context = []
    for item in (snapshot.get("feed_items") or [])[:12]:
        feed_context.append({
            "title": str(item.get("title") or "")[:300],
            "source": str(item.get("source_name") or "")[:100],
            "category": str(item.get("category") or "")[:60],
            "published": str(item.get("published") or "")[:40],
        })
    context = json.dumps({
        "timestamp": snapshot.get("timestamp"),
        "kpis": snapshot.get("kpis") or {},
        "active_alerts": (snapshot.get("subject_alerts") or [])[:8],
        "recent_feed": feed_context,
    }, ensure_ascii=False)
    messages = [
        {
            "role": "system",
            "content": (
                "You are the Myanmar Conflict Monitor AI assistant for analysts. "
                "Answer using the current dashboard context when relevant, distinguish "
                "reported information from verified fact, preserve uncertainty, and never "
                "invent sources, locations, casualties, or operational details. Be concise, "
                "practical, and safe. If the context does not answer the question, say so. "
                "The dashboard is an OSINT aid, not an emergency warning service.\n\n"
                f"CURRENT DASHBOARD CONTEXT:\n{context}"
            ),
        },
        *safe_history,
        {"role": "user", "content": question},
    ]

    base_url = os.environ.get("BUILT_IN_FORGE_API_URL")
    api_key = os.environ.get("BUILT_IN_FORGE_API_KEY")
    if not base_url or not api_key:
        return JSONResponse({"error": "AI assistant is not configured"}, status_code=503)

    payload = {
        "model": "gemini-3.8-flash",
        "messages": messages,
        "max_tokens": 1400,
        "temperature": 0.2,
    }
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(45.0)) as client:
            response = await client.post(
                base_url.rstrip("/") + "/v1/chat/completions",
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json=payload,
            )
            response.raise_for_status()
            result = response.json()
        choices = result.get("choices") if isinstance(result, dict) else None
        message = choices[0].get("message", {}) if isinstance(choices, list) and choices else {}
        answer = message.get("content")
        if isinstance(answer, list):
            answer = "".join(part.get("text", "") for part in answer if isinstance(part, dict))
        answer = str(answer or "").strip()
        if not answer:
            raise RuntimeError("Gemini returned an empty answer")
        return JSONResponse({
            "answer": answer,
            "model": "gemini-3.8-flash",
            "context_timestamp": snapshot.get("timestamp"),
        })
    except httpx.HTTPError as exc:
        logger.warning("AI assistant unavailable: %s", exc)
        return JSONResponse({"error": "AI assistant is temporarily unavailable"}, status_code=503)
    except (RuntimeError, ValueError, KeyError, IndexError) as exc:
        logger.warning("AI assistant returned an invalid response: %s", exc)
        return JSONResponse({"error": "AI assistant returned no usable answer"}, status_code=502)


async def api_stream(request):
    async def event_generator():
        first = True
        while True:
            try:
                payload = await _get_snapshot(force=False if first else True)
                first = False
                yield f"data: {json.dumps(payload, default=str)}\n\n"
            except asyncio.CancelledError:
                return
            except Exception as exc:
                logger.exception("SSE tick failed")
                yield f"data: {json.dumps({'error': str(exc)})}\n\n"
            await asyncio.sleep(90)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


async def api_brief(request):
    engine = get_engine()
    snapshot = await _get_snapshot(force=False)
    md = engine.generate_markdown_brief(snapshot)
    if request.query_params.get("format") == "json":
        return JSONResponse({"markdown": md, "timestamp": snapshot.get("timestamp")})
    return PlainTextResponse(
        md,
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": 'inline; filename="myanmar-situation-brief.md"'},
    )


# --- Personal Analyst Incident Logs ---


async def api_incidents_list(request):
    return JSONResponse({"incidents": get_engine().store.list_incidents()})


async def api_incidents_add(request):
    try:
        body = await request.json()
    except Exception:
        return JSONResponse({"error": "Invalid JSON"}, status_code=400)
    if not body.get("title"):
        return JSONResponse({"error": "title is required"}, status_code=400)
    created = get_engine().store.add_incident(body)
    _invalidate_snapshot_cache()
    return JSONResponse({"incident": created}, status_code=201)


async def api_incidents_verify(request):
    try:
        inc_id = int(request.path_params["inc_id"])
    except ValueError:
        return JSONResponse({"error": "Invalid id"}, status_code=400)
    updated = get_engine().store.toggle_incident_verified(inc_id)
    if not updated:
        return JSONResponse({"error": "Incident not found"}, status_code=404)
    _invalidate_snapshot_cache()
    return JSONResponse({"incident": updated})


async def api_incidents_update(request):
    try:
        inc_id = int(request.path_params["inc_id"])
    except ValueError:
        return JSONResponse({"error": "Invalid id"}, status_code=400)
    try:
        body = await request.json()
    except Exception:
        return JSONResponse({"error": "Invalid JSON"}, status_code=400)
    updated = get_engine().store.update_incident(inc_id, body)
    if not updated:
        return JSONResponse({"error": "Incident not found"}, status_code=404)
    _invalidate_snapshot_cache()
    return JSONResponse({"incident": updated})


async def api_incidents_delete(request):
    try:
        inc_id = int(request.path_params["inc_id"])
    except ValueError:
        return JSONResponse({"error": "Invalid id"}, status_code=400)
    ok = get_engine().store.delete_incident(inc_id)
    if not ok:
        return JSONResponse({"error": "Incident not found"}, status_code=404)
    _invalidate_snapshot_cache()
    return JSONResponse({"deleted": inc_id})


# --- Bookmarks & Notes ---


async def api_bookmarks_list(request):
    return JSONResponse({"bookmarks": get_engine().store.list_bookmarks()})


async def api_bookmarks_upsert(request):
    try:
        body = await request.json()
    except Exception:
        return JSONResponse({"error": "Invalid JSON"}, status_code=400)
    if not body.get("item_id") or not body.get("title"):
        return JSONResponse({"error": "item_id and title are required"}, status_code=400)
    saved = get_engine().store.upsert_bookmark(body)
    _invalidate_snapshot_cache()
    return JSONResponse({"bookmark": saved})


async def api_bookmarks_delete(request):
    item_id = request.path_params["item_id"]
    ok = get_engine().store.delete_bookmark(item_id)
    if not ok:
        return JSONResponse({"error": "Bookmark not found"}, status_code=404)
    _invalidate_snapshot_cache()
    return JSONResponse({"deleted": item_id})


# --- Watch Zones (world_intel_mcp AOIStore) ---


async def api_aois_list(request):
    aoi_store = get_engine().open_aoi_store()
    try:
        return JSONResponse({"aois": aoi_store.list_all()})
    finally:
        aoi_store.close()


async def api_aois_create(request):
    try:
        body = await request.json()
    except Exception:
        return JSONResponse({"error": "Invalid JSON"}, status_code=400)
    aoi_store = get_engine().open_aoi_store()
    try:
        res = define_aoi(
            aoi_store,
            body.get("name"),
            body.get("lat"),
            body.get("lon"),
            body.get("radius_km", 60),
        )
        if res.get("error"):
            return JSONResponse(res, status_code=400)
        _invalidate_snapshot_cache()
        return JSONResponse(res, status_code=201)
    finally:
        aoi_store.close()


async def api_aois_seed(request):
    aois = get_engine().seed_default_aois()
    _invalidate_snapshot_cache()
    return JSONResponse({"aois": aois})


async def api_aois_delete(request):
    name = request.path_params["name"]
    aoi_store = get_engine().open_aoi_store()
    try:
        deleted = aoi_store.delete(name)
        if not deleted:
            return JSONResponse({"error": "AOI not found"}, status_code=404)
        _invalidate_snapshot_cache()
        return JSONResponse({"deleted": name})
    finally:
        aoi_store.close()


async def api_aois_brief(request):
    name = request.path_params["name"]
    engine = get_engine()
    aoi_store = engine.open_aoi_store()
    try:
        brief = await fetch_aoi_brief(engine.fetcher, aoi_store, name)
        return JSONResponse(brief)
    finally:
        aoi_store.close()


# --- Keywords & Custom RSS Feeds ---


async def api_keywords_list(request):
    return JSONResponse({"keywords": get_engine().store.list_keywords()})


async def api_keywords_add(request):
    try:
        body = await request.json()
    except Exception:
        return JSONResponse({"error": "Invalid JSON"}, status_code=400)
    kw = (body.get("keyword") or "").strip()
    if not kw:
        return JSONResponse({"error": "keyword is required"}, status_code=400)
    row = get_engine().store.add_keyword(kw, body.get("category", "custom"))
    _invalidate_snapshot_cache()
    return JSONResponse({"keyword": row}, status_code=201)


async def api_keywords_delete(request):
    try:
        kw_id = int(request.path_params["kw_id"])
    except ValueError:
        return JSONResponse({"error": "Invalid id"}, status_code=400)
    ok = get_engine().store.delete_keyword(kw_id)
    if not ok:
        return JSONResponse({"error": "Keyword not found"}, status_code=404)
    _invalidate_snapshot_cache()
    return JSONResponse({"deleted": kw_id})


async def api_keywords_toggle(request):
    try:
        kw_id = int(request.path_params["kw_id"])
    except ValueError:
        return JSONResponse({"error": "Invalid id"}, status_code=400)
    updated = get_engine().store.toggle_keyword(kw_id)
    if not updated:
        return JSONResponse({"error": "Keyword not found"}, status_code=404)
    _invalidate_snapshot_cache()
    return JSONResponse({"keyword": updated})


async def api_feeds_list(request):
    return JSONResponse({"feeds": get_engine().store.list_custom_feeds()})


async def api_feeds_add(request):
    try:
        body = await request.json()
    except Exception:
        return JSONResponse({"error": "Invalid JSON"}, status_code=400)
    name = (body.get("name") or "").strip()
    url = (body.get("url") or "").strip()
    if not name or not url or not url.startswith(("http://", "https://")):
        return JSONResponse({"error": "Valid name and http(s) url are required"}, status_code=400)
    row = get_engine().store.add_custom_feed(name, url, body.get("lang", "en"))
    _invalidate_snapshot_cache()
    return JSONResponse({"feed": row}, status_code=201)


async def api_feeds_delete(request):
    try:
        feed_id = int(request.path_params["feed_id"])
    except ValueError:
        return JSONResponse({"error": "Invalid id"}, status_code=400)
    ok = get_engine().store.delete_custom_feed(feed_id)
    if not ok:
        return JSONResponse({"error": "Feed not found"}, status_code=404)
    _invalidate_snapshot_cache()
    return JSONResponse({"deleted": feed_id})


async def api_feeds_toggle(request):
    try:
        feed_id = int(request.path_params["feed_id"])
    except ValueError:
        return JSONResponse({"error": "Invalid id"}, status_code=400)
    updated = get_engine().store.toggle_custom_feed(feed_id)
    if not updated:
        return JSONResponse({"error": "Feed not found"}, status_code=404)
    _invalidate_snapshot_cache()
    return JSONResponse({"feed": updated})


async def api_export_events(request):
    snapshot = await _get_snapshot(force=False)
    events = list(snapshot.get("map_events") or [])
    cat = request.query_params.get("category")
    state = request.query_params.get("state")
    origin = request.query_params.get("origin")
    if cat and cat != "all":
        events = [e for e in events if e.get("category") == cat]
    if state and state != "all":
        events = [e for e in events if e.get("state") == state]
    if origin and origin != "all":
        events = [e for e in events if e.get("origin") == origin]

    fmt = request.query_params.get("format", "csv").lower()
    if fmt == "json":
        return JSONResponse({"count": len(events), "events": events, "timestamp": snapshot.get("timestamp")})
    csv_body = export_events_csv(events)
    return PlainTextResponse(
        csv_body,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="myanmar-events.csv"'},
    )


async def api_export_canvas(request):
    """Export the current graph as an Obsidian Canvas-compatible JSON file."""
    snapshot = await _get_snapshot(force=False)
    graph = snapshot.get("entity_graph") or {"nodes": [], "edges": []}
    canvas_nodes = []
    for index, node in enumerate(graph.get("nodes") or []):
        canvas_nodes.append({
            "id": node["id"].replace(":", "-"),
            "type": "text",
            "text": f"{node.get('type', 'Entity')}\n{node.get('label', '')}\nWeight: {node.get('weight', 1)}",
            "x": (index % 5) * 260,
            "y": (index // 5) * 150,
            "width": 220,
            "height": 110,
            "color": {"Event": "1", "Place": "4", "Organization": "3", "Source": "5", "Fatality": "6"}.get(node.get("type"), "2"),
        })
    canvas_edges = [
        {"id": edge["id"].replace(":", "-").replace("|", "-"), "fromNode": edge["source"].replace(":", "-"), "toNode": edge["target"].replace(":", "-"), "label": edge.get("type", "RELATED_TO")}
        for edge in graph.get("edges") or []
    ]
    return JSONResponse(
        {"nodes": canvas_nodes, "edges": canvas_edges},
        headers={"Content-Disposition": 'attachment; filename="myanmar-entity-graph.canvas"'},
    )


# --- Optional API Keys Settings ---


async def api_keys_get(request):
    return JSONResponse({"keys": get_env_key_status()})


async def api_keys_save(request):
    try:
        body = await request.json()
    except Exception:
        return JSONResponse({"error": "Invalid JSON"}, status_code=400)
    status = save_env_keys(ENV_FILE, body)
    _invalidate_snapshot_cache()
    return JSONResponse({"keys": status})


@asynccontextmanager
async def lifespan(app):
    get_engine()
    yield


app = Starlette(
    routes=[
        Route("/", index),
        Route("/manus-routes.json", manus_routes),
        Route("/api/health", api_health),
        Route("/api/telemetry", api_telemetry),
        Route("/api/gazetteer", api_gazetteer),
        Route("/api/snapshot", api_snapshot),
        Route("/api/translate", api_translate, methods=["POST"]),
        Route("/api/assistant", api_assistant, methods=["POST"]),
        Route("/api/stream", api_stream),
        Route("/api/brief", api_brief),
        Route("/api/export/events", api_export_events, methods=["GET"]),
        Route("/api/export/entity-graph.canvas", api_export_canvas, methods=["GET"]),
        Route("/api/incidents", api_incidents_list, methods=["GET"]),
        Route("/api/incidents", api_incidents_add, methods=["POST"]),
        Route("/api/incidents/{inc_id}", api_incidents_update, methods=["PATCH"]),
        Route("/api/incidents/{inc_id}/verify", api_incidents_verify, methods=["POST"]),
        Route("/api/incidents/{inc_id}", api_incidents_delete, methods=["DELETE"]),
        Route("/api/bookmarks", api_bookmarks_list, methods=["GET"]),
        Route("/api/bookmarks", api_bookmarks_upsert, methods=["POST"]),
        Route("/api/bookmarks/{item_id}", api_bookmarks_delete, methods=["DELETE"]),
        Route("/api/aois", api_aois_list, methods=["GET"]),
        Route("/api/aois", api_aois_create, methods=["POST"]),
        Route("/api/aois/seed", api_aois_seed, methods=["POST"]),
        Route("/api/aois/{name}", api_aois_delete, methods=["DELETE"]),
        Route("/api/aois/{name}/brief", api_aois_brief, methods=["GET"]),
        Route("/api/keywords", api_keywords_list, methods=["GET"]),
        Route("/api/keywords", api_keywords_add, methods=["POST"]),
        Route("/api/keywords/{kw_id}/toggle", api_keywords_toggle, methods=["POST"]),
        Route("/api/keywords/{kw_id}", api_keywords_delete, methods=["DELETE"]),
        Route("/api/feeds", api_feeds_list, methods=["GET"]),
        Route("/api/feeds", api_feeds_add, methods=["POST"]),
        Route("/api/feeds/{feed_id}/toggle", api_feeds_toggle, methods=["POST"]),
        Route("/api/feeds/{feed_id}", api_feeds_delete, methods=["DELETE"]),
        Route("/api/settings/keys", api_keys_get, methods=["GET"]),
        Route("/api/settings/keys", api_keys_save, methods=["POST"]),
        Mount("/static", app=StaticFiles(directory=str(STATIC_DIR)), name="static"),
    ],
    lifespan=lifespan,
)


def main() -> None:
    import uvicorn

    host = os.environ.get("MYANMAR_MONITOR_HOST", "127.0.0.1")
    port = int(os.environ.get("MYANMAR_MONITOR_PORT", os.environ.get("PORT", "3000")))
    logger.info("Starting Myanmar Conflict & Affairs Monitor at http://%s:%d", host, port)
    uvicorn.run(app, host=host, port=port, log_level="info")


if __name__ == "__main__":
    main()
