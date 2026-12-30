# Myanmar Conflict Monitor — Architecture and Design

## Product architecture

The application is a server-backed Starlette service with a single-page Leaflet dashboard. The Starlette process serves the dashboard, REST endpoints, and the long-lived SSE stream. `MyanmarIntelEngine` owns snapshot assembly, source polling, stale-cache tracking, subject-level trigger evaluation, convergence analysis, and watch-zone risk scoring. The local SQLite store retains analyst incidents, bookmarks, AOIs, keywords, feeds, and settings during a running instance; published container storage is treated as ephemeral, so production seed data must not be treated as the durable system of record.

The bundled `world-intel-mcp` package is vendored under `world-intel-mcp/` and exposed through `PYTHONPATH`. The launcher binds `0.0.0.0` and uses Webdev's `PORT` variable, defaulting to 3000. The health endpoint is `/api/health`; telemetry is `/api/telemetry`; the live stream is `/api/stream`; the route manifest is `/manus-routes.json`.

Source coverage is layered: the ACLED API remains the structured conflict-event source; GDELT adds targeted Myanmar conflict and Myanmar–Thailand/ethnic-state discovery queries; IISS analysis is discovered through a site-scoped feed; direct Karen News and Kachin News feeds are combined with BNI, Burmese outlets, Thai PBS World, Bangkok Post, and a targeted ethnic-media query. Feed items retain `coverage` and `source_url`, while `sources_health.source_catalog` exposes official source references and group-level health. New discovery feeds do not bypass existing relevance filtering, source tiers, stale-cache detection, or alert confidence gates.

The snapshot also emits a bounded `entity_graph` payload with Neo4j-ready labels and relationship types. The public dashboard renders it with native SVG rather than adding a graph-database dependency, and `/api/export/entity-graph.canvas` produces an Obsidian Canvas-compatible analyst export. This is an intentionally reversible first phase: durable Neo4j storage and cross-source entity resolution can be added later without changing the browser graph contract.

Translation is deliberately outside snapshot assembly. After the feed renders, the browser batches visible non-Burmese cards into requests of at most eight items to `/api/translate`. The Starlette handler calls the hosted Forge runtime with low-cost `gemini-3.5-flash-lite` first, then tries `gemini-3.8-flash` and `gpt-6-luna` when a model is unsupported, empty, or malformed; `TRANSLATION_MODELS` can override that ordered chain. Account-level quota exhaustion is detected without repeatedly retrying every model. Returned IDs and Burmese fields are validated, and successful translations are kept in a process-local cache keyed by source language and original text. Translation latency or failure cannot make a source appear healthy or delay snapshot telemetry; the card falls back to the original source content.

The AI assistant is an on-demand chat drawer backed by `/api/assistant`. The server sends a bounded conversation history plus a compact, current snapshot context to the built-in `gemini-3.8-flash` model; the browser never receives Forge credentials. The system prompt requires uncertainty-aware OSINT answers, prohibits invented sources or operational details, and reminds users that the dashboard is not an emergency warning service. Invalid or unavailable model responses become a visible temporary-unavailable state without affecting monitoring refreshes.

## Design movement

**Operational editorial console** — a dark, high-signal intelligence workspace influenced by air-traffic-control displays, newsroom live desks, and field-operations consoles.

## Core principles

- Put the six monitoring subjects in a persistent, scannable rail before secondary tools.
- Make freshness, confidence, and source degradation visible beside every alert rather than hiding uncertainty.
- Use restrained tactical color: cyan for system truth, amber for attention, red for confirmed danger, and muted slate for context.
- Favor dense but calm information hierarchy over decorative dashboard chrome.

## Color philosophy

A near-black blue-gray canvas preserves night-shift readability and lets evidence colors carry meaning. Cyan marks live telemetry and verified system state; amber signals caution, stale coverage, and investigation; red is reserved for active high-severity conflict signals. Burmese and English text share the same contrast rules.

## Layout paradigm

A subject-first monitoring rail sits above a split tactical workspace: map and operational feed form the central field, while source telemetry, watch zones, and analyst actions occupy supporting panels. Mobile layouts become horizontal rails and stacked evidence cards rather than shrinking desktop columns.

## Signature elements

- A persistent telemetry strip with source health, cycle duration, stale-source count, and active alerts.
- Subject cards with severity accents, confidence labels, and source freshness cues.
- Thin cyan/amber signal lines and compact uppercase labels echoing live operations boards.

## Interaction philosophy

Interactions should reveal evidence, not obscure it. Filters update the map and feed together. Subject cards jump analysts to the relevant view. Alert confidence and stale-source caveats remain visible in modals and detail cards. Destructive analyst actions require an explicit button action and clear outcome copy.

## Animation

Use short 120–220ms opacity and translate transitions for cards, filters, and modal entry. Avoid continuous decorative motion; reserve pulse effects for live telemetry and active alert states. SSE updates should update values in place without shifting the entire workspace.

## Typography system

Use the existing system sans stack for reliable Burmese rendering, with condensed uppercase metadata labels, bold numeric telemetry, and generous line-height for Burmese feed headlines. Hierarchy comes from size, weight, spacing, and color before borders.

## Brand essence

**Myanmar Conflict Monitor is a confidence-aware OSINT desk for analysts who need to see what changed, how fresh it is, and where uncertainty remains.** Personality: alert, grounded, transparent.

## Brand voice

Headlines are direct and operational. Microcopy names state and evidence plainly.

- “SOURCE HEALTH · 8/11 AVAILABLE · 2 STALE”
- “No alert is stronger than its freshest supporting source.”

## Wordmark and logo

Use the existing tactical map marker as the compact project mark. The product wordmark is a text lockup: `MYANMAR / CONFLICT MONITOR`, with the slash acting as a signal divider.

## Signature brand color

Signal cyan `#38d5e8` is the ownable brand color: it communicates live telemetry without competing with the red/amber severity semantics.
