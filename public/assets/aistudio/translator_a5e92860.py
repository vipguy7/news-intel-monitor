"""Runtime translation of OSINT headlines and summaries into Burmese.

Translation is intentionally on-demand from the dashboard rather than part of
snapshot assembly: a source refresh must remain fast and source telemetry must
not be hidden behind model latency. The helper batches a small number of feed
items, caches successful translations for the process lifetime, and fails
closed so the original source text remains visible.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
import re
from typing import Any

import httpx

TRANSLATION_MODEL = "gemini-3.5-flash-lite"
TRANSLATION_FALLBACK_MODEL = "gemini-3.8-flash"
TRANSLATION_LAST_RESORT_MODEL = "gpt-6-luna"
MAX_TRANSLATION_ITEMS = 8
MAX_TEXT_CHARS = 900
MAX_BATCH_SOURCE_CHARS = 1800
DEFAULT_MAX_OUTPUT_TOKENS = 1536
_CACHE: dict[str, dict[str, str]] = {}
_CACHE_LOCK = asyncio.Lock()


def _translation_models() -> list[str]:
    configured = os.environ.get("TRANSLATION_MODELS", "")
    models = [part.strip() for part in configured.split(",") if part.strip()]
    if not models:
        models = [TRANSLATION_MODEL, TRANSLATION_FALLBACK_MODEL, TRANSLATION_LAST_RESORT_MODEL]
    return list(dict.fromkeys(models))


def _model_payload(model: str, messages: list[dict[str, str]]) -> dict[str, Any]:
    try:
        max_output_tokens = min(
            2048,
            max(768, int(os.environ.get("TRANSLATION_MAX_OUTPUT_TOKENS", DEFAULT_MAX_OUTPUT_TOKENS))),
        )
    except ValueError:
        max_output_tokens = DEFAULT_MAX_OUTPUT_TOKENS
    payload: dict[str, Any] = {
        "model": model,
        "messages": messages,
        "temperature": 0.1,
    }
    if model.startswith("gemini-"):
        payload["max_tokens"] = max_output_tokens
        payload["reasoning"] = {"effort": "low"}
    else:
        payload["max_completion_tokens"] = max_output_tokens
        # Translation does not benefit from hidden reasoning tokens; use the
        # catalog-supported no-reasoning mode for the lower-cost fallback.
        payload["reasoning"] = {"effort": "none"}
    return payload


def _cache_key(item: dict[str, Any]) -> str:
    raw = "\n".join(
        [
            str(item.get("lang") or "en"),
            str(item.get("title") or ""),
            str(item.get("summary") or ""),
        ]
    )
    return hashlib.sha256(raw.encode("utf-8", errors="ignore")).hexdigest()


def _clean_model_text(content: Any) -> str:
    if isinstance(content, str):
        text = content.strip()
    elif isinstance(content, list):
        text = "".join(
            part.get("text", "") for part in content if isinstance(part, dict)
        ).strip()
    else:
        text = ""
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.IGNORECASE)
        text = re.sub(r"\s*```$", "", text)
    return text.strip()


def _parse_translation_rows(content: Any, allowed_ids: set[str]) -> list[dict[str, str]]:
    text = _clean_model_text(content)
    if not text:
        return []
    parsed = json.loads(text)
    rows = parsed.get("translations") if isinstance(parsed, dict) else parsed
    if not isinstance(rows, list):
        return []
    clean: list[dict[str, str]] = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        item_id = str(row.get("id") or "")
        if item_id not in allowed_ids:
            continue
        title_my = str(row.get("title_my") or "").strip()
        summary_my = str(row.get("summary_my") or "").strip()
        if not title_my:
            continue
        clean.append({"id": item_id, "title_my": title_my, "summary_my": summary_my})
    return clean


def _translation_batches(items: list[dict[str, Any]]) -> list[list[dict[str, Any]]]:
    """Split requests before JSON output can be truncated mid-object."""
    batches: list[list[dict[str, Any]]] = []
    current: list[dict[str, Any]] = []
    current_chars = 0
    for item in items:
        item_chars = len(json.dumps(item, ensure_ascii=False))
        if current and current_chars + item_chars > MAX_BATCH_SOURCE_CHARS:
            batches.append(current)
            current = []
            current_chars = 0
        current.append(item)
        current_chars += item_chars
    if current:
        batches.append(current)
    return batches


async def _translate_batch(
    client: httpx.AsyncClient,
    base_url: str,
    api_key: str,
    batch: list[dict[str, Any]],
) -> tuple[list[dict[str, str]], str]:
    allowed_ids = {str(item["id"]) for item in batch}
    messages = [
        {
            "role": "system",
            "content": (
                "You are a precise Myanmar-language news translator. "
                "Translate each title and summary into natural Burmese Unicode. "
                "Do not add facts, soften claims, or omit uncertainty. Preserve "
                "names, places, organizations, numbers, dates, and military terms. "
                "Return JSON only as an array of objects with exactly: id, title_my, summary_my. "
                "Return exactly one object for every input id."
            ),
        },
        {"role": "user", "content": json.dumps(batch, ensure_ascii=False)},
    ]
    model_errors: list[str] = []
    for model in _translation_models():
        try:
            response = await client.post(
                base_url.rstrip("/") + "/v1/chat/completions",
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json=_model_payload(model, messages),
            )
            if response.status_code == 412:
                try:
                    detail = str((response.json() or {}).get("message") or "").lower()
                except (TypeError, ValueError):
                    detail = ""
                if "usage exhausted" in detail or "quota" in detail:
                    raise RuntimeError("translation runtime usage exhausted")
            response.raise_for_status()
            body = response.json()
            choices = body.get("choices") if isinstance(body, dict) else None
            message = choices[0].get("message", {}) if isinstance(choices, list) and choices else {}
            rows = _parse_translation_rows(message.get("content"), allowed_ids)
            if {row["id"] for row in rows} == allowed_ids:
                return rows, model
            model_errors.append(f"{model}: incomplete or invalid JSON translation")
        except (httpx.HTTPError, RuntimeError, ValueError, KeyError, IndexError, json.JSONDecodeError) as exc:
            model_errors.append(f"{model}: {type(exc).__name__}: {exc}")
            if "usage exhausted" in str(exc).lower():
                break
    detail = "; ".join(model_errors[-3:])
    raise RuntimeError(f"Translation models returned no complete Burmese translations ({detail})")


async def translate_items(items: list[dict[str, Any]]) -> dict[str, Any]:
    """Translate up to eight non-Burmese feed items into Burmese."""
    if len(items) > MAX_TRANSLATION_ITEMS:
        raise ValueError(f"Maximum {MAX_TRANSLATION_ITEMS} items per translation request")

    normalized = []
    for raw in items:
        item_id = str(raw.get("id") or "").strip()
        title = str(raw.get("title") or "").strip()[:MAX_TEXT_CHARS]
        summary = str(raw.get("summary") or "").strip()[:MAX_TEXT_CHARS]
        lang = str(raw.get("lang") or "en").strip().lower()
        if item_id and title and lang != "my":
            normalized.append({"id": item_id, "title": title, "summary": summary, "lang": lang})

    selected_models: list[str] = []
    if not normalized:
        return {"translations": [], "cached": 0, "translated": 0, "model": TRANSLATION_MODEL}

    async with _CACHE_LOCK:
        pending: list[dict[str, Any]] = []
        results: list[dict[str, Any]] = []
        cached_count = 0
        for item in normalized:
            cached = _CACHE.get(_cache_key(item))
            if cached:
                results.append({"id": item["id"], **cached, "cached": True})
                cached_count += 1
            else:
                pending.append(item)

        if pending:
            base_url = os.environ.get("BUILT_IN_FORGE_API_URL")
            api_key = os.environ.get("BUILT_IN_FORGE_API_KEY")
            if not base_url or not api_key:
                raise RuntimeError("Built-in translation service is not configured")

            async with httpx.AsyncClient(timeout=httpx.Timeout(40.0)) as client:
                for batch in _translation_batches(pending):
                    rows, model = await _translate_batch(client, base_url, api_key, batch)
                    selected_models.append(model)
                    by_id = {row["id"]: row for row in rows}
                    for item in batch:
                        row = by_id[item["id"]]
                        cached_value = {
                            "title_my": row["title_my"],
                            "summary_my": row["summary_my"],
                        }
                        _CACHE[_cache_key(item)] = cached_value
                        results.append({"id": item["id"], **cached_value, "cached": False})

    return {
        "translations": results,
        "cached": cached_count,
        "translated": max(0, len(results) - cached_count),
        "model": ",".join(dict.fromkeys(selected_models)) if pending else TRANSLATION_MODEL,
    }
