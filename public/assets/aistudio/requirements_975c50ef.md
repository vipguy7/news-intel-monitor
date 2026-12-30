# Myanmar Conflict Monitor — Requirements

## Product goal

Turn the verified Myanmar Conflict Monitor into a permanent HTTPS website while preserving the telemetry-aware dashboard and its server-backed monitoring behavior.

## Functional requirements

1. Present six subject-level monitoring areas: air activity, scorched-earth incidents, ground movement, indirect fire, convergence hotspots, and humanitarian impact.
2. Evaluate freshness-aware alerts using a 24-hour trigger window, source health, stale/degraded coverage, confidence levels, and suppression when relevant sources are unavailable.
3. Display per-source telemetry including fetch status, duration, errors, stale-cache detection, response age, and cycle duration.
4. Provide the operational English/Burmese OSINT feed, search and filters, source links, and the interactive Myanmar Leaflet map with incident, flight, FIRMS, earthquake, infrastructure, and watch-zone layers.
5. Preserve state/region activity summaries, watch zones, sitreps, convergence indicators, incident logs, bookmarks, analyst notes, custom keywords, custom feeds, CSV exports, and Markdown situation briefs.
6. Serve REST APIs and a 90-second-refresh SSE stream, including `/api/health`, `/api/telemetry`, `/api/snapshot`, and `/api/stream`.
7. Run as a managed Webdev server-backed project on `0.0.0.0`, honoring the platform `PORT` variable and exposing an unauthenticated 2xx health route.
8. Keep optional provider credentials out of source control. The app may operate without those credentials, with UI settings available for user-provided keys.
9. Include official ACLED conflict data, IISS Myanmar Conflict Map analysis discovery, targeted GDELT Myanmar updates, Myanmar–Thailand border coverage, Thailand regional media, and ethnic Myanmar media. New feeds must carry source scope/origin metadata and participate in source freshness telemetry.
10. Offer automatic Burmese translation for non-Burmese feed cards through a bounded, batched `/api/translate` endpoint, while preserving the original source text and failing gracefully when the built-in translation runtime is unavailable.
11. Provide a live Entity Graph view for people/organizations, places, events, sources, keywords, and human-impact entities; clicking a node filters the feed, and analysts can export the current graph as an Obsidian `.canvas` file. The graph payload must remain Neo4j-ready without requiring Neo4j for the first deployment.
12. Provide an optional chat-panel AI assistant that answers analyst questions using the current dashboard snapshot and recent feed context through the server-side built-in `gemini-3.8-flash` model, while keeping provider credentials off the client and preserving a clear unavailable state when the runtime cannot answer.

## Deployment requirements

- Preview and production use the same foreground launcher and port contract.
- Production builds install pinned runtime requirements inside a container.
- Local SQLite files, `.env`, caches, and test artifacts are excluded from the published image.
- A route manifest is served at `/manus-routes.json` before development and publication.
- Validate the dashboard root, health, telemetry, route manifest, and SSE response before delivery.

## Non-goals

- No new authentication or multi-user permissions were requested.
- No redesign of the existing alert semantics beyond the already verified telemetry-aware implementation.
- No claim that ephemeral container SQLite is durable long-term storage; durable analyst data would require a later database migration.
- No silent elevation of aggregator or single-outlet reports to confirmed facts; all new coverage remains subject to existing classification, source-tier, freshness, and confidence rules.
