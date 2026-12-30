# Myanmar Conflict & OSINT Monitor

A telemetry-aware Myanmar conflict and OSINT monitoring dashboard for personal situational awareness. It combines a Leaflet tactical map, English and Burmese operational feeds, six subject-level alert categories, source freshness telemetry, watch zones, and analyst workbench tools.

## Monitoring subjects

- Air activity
- Scorched-earth incidents
- Ground movement
- Indirect fire
- Convergence hotspots
- Humanitarian impact

Alerts use timestamped 24-hour trigger windows, source-health-aware confidence, stale-cache disclosure, and suppression when all relevant sources are unavailable. The telemetry strip exposes source status, cycle duration, stale-source count, and active alerts.

## Expanded source coverage

The monitor includes the official ACLED Conflict Data API with the [ACLED Conflict Data](https://acleddata.com/conflict-data) reference link, bounded targeted GDELT searches for Myanmar conflict plus Myanmar–Thailand border and ethnic-state reporting, the [IISS Myanmar Conflict Map](https://myanmar.iiss.org/) analysis stream, and the PDF-backed expansion of direct ethnic, border, trade, and Thailand regional feeds. This includes Karen News, Kachin News, Karen Information Center, Mon News, Shan Herald in English and Burmese, Benar Burmese, The Diplomat, Nikkei Asia, SCMP, Prachatai, Khaosod, Thairath, Matichon, Chiang Rai Times, Channel NewsAsia, Thai PBS World, Bangkok Post, The Nation, Khaosod English, Frontier Myanmar, BNI, and Narinjara discovery. Dedicated keyword feeds cover scam centers, trafficking/repatriation, Myanmar–China trade, Tachileik/Mae Sai, Myawaddy/Mae Sot, and Shan State. Each feed is reported individually in source telemetry and retains its coverage scope and origin link in feed items; low-frequency or aggregator feeds remain corroboration sources under the existing confidence rules.

Non-Burmese feed cards can be translated on demand into Burmese from the dashboard. The `မြန်မာ: ON/OFF` control defaults to ON, translates visible English/Thai/other-language cards in batches of up to eight, keeps the original title and summary visible beneath the Burmese rendering, and caches successful translations for the running process. The server-side `/api/translate` endpoint tries the hosted low-cost model chain `gemini-3.5-flash-lite`, `gemini-3.8-flash`, then `gpt-6-luna` when `BUILT_IN_FORGE_API_URL` and `BUILT_IN_FORGE_API_KEY` are available; the order can be overridden with `TRANSLATION_MODELS`. Unsupported, empty, or malformed responses move to the next model, while account-level usage exhaustion stops repeated retries. If translation is unavailable, the UI preserves the original source text and reports the temporary failure rather than blocking source refresh or telemetry.

## Local run

```bash
./run.sh
```

The launcher binds `0.0.0.0` and uses `PORT` when present, defaulting to `3000`. Optional local provider keys can be copied from `.env.example` into `.env`.

## Managed deployment

The project is structured as a server-backed Webdev project. `Dockerfile` installs `requirements-runtime.txt`, the published container starts with `./run.sh`, and the health route is `/api/health`. The app serves the route manifest at `/manus-routes.json`, the telemetry endpoint at `/api/telemetry`, and the live SSE stream at `/api/stream`.

The production image excludes `.env`, local SQLite databases, caches, and test artifacts. The current analyst store remains instance-local; use a managed database in a future migration if analyst records must survive container replacement.

## Optional free API keys

RSS feeds, targeted GDELT, IISS analysis discovery, UNHCR displacement, HDX Myanmar datasets, USGS earthquakes, and regional ADS-B military flights work with no API keys. GDELT telemetry discloses upstream rate limits or slow TLS responses as degraded; it is never represented as a healthy zero-result source after a failed request. NASA FIRMS, ACLED, and UCDP enrich the dashboard when their optional credentials are supplied through the Settings & Sources UI.
