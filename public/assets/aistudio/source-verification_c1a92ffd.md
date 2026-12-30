# Source verification record

Verified 2026-12-16 for the Myanmar Conflict Monitor source expansion.

## Structured and analytical sources

- ACLED Conflict Data: https://acleddata.com/conflict-data — official conflict-data landing page. The existing ACLED API adapter uses `https://acleddata.com/api/acled/read` and requires `ACLED_EMAIL` plus `ACLED_PASSWORD`; without credentials telemetry reports `acled_unconfigured` rather than treating the source as zero events.
- IISS Myanmar Conflict Map: https://myanmar.iiss.org/ — official dashboard and analysis landing page. The site-scoped Google News RSS discovery query is `https://news.google.com/rss/search?q=site%3Amyanmar.iiss.org%2Fanalysis+Myanmar&hl=en-US&gl=US&ceid=US%3Aen`.
- GDELT Doc 2.0: https://api.gdeltproject.org/api/v2/doc/doc — no-key article and timeline source. The monitor now uses one consolidated Myanmar conflict query, one Myanmar–Thailand/ethnic-state query, and the 14-day volume timeline. The GDELT article calls are serialized through the existing lock and the source guard is 55 seconds to account for upstream rate limits.

## Direct and regional feeds

- Karen News: https://karennews.org/ — direct RSS endpoint verified: https://karennews.org/feed/ (HTTP 200, RSS).
- Kachin News: https://kachinnews.com/ — direct RSS endpoint verified: https://kachinnews.com/feed/ (HTTP 200, RSS).
- BNI ethnic media: https://www.bnionline.net/en/ — existing English and Burmese RSS feeds remain active.
- Thai PBS World: https://www.thaipbsworld.com/ — Myanmar discovery query is site-scoped through Google News RSS.
- Bangkok Post: https://www.bangkokpost.com/ — Myanmar discovery query is site-scoped through Google News RSS. Direct Bangkok Post RSS endpoints were also reachable during verification, but the site-scoped query keeps the dashboard focused on Myanmar coverage.
- Myanmar–Thailand Border News: Google News RSS query covering Thailand/Myanmar, Thai-Myanmar, Myanmar border, Myawaddy, Mae Sot, and Tak.
- Myanmar Ethnic Media — Karen/Shan/Kachin: Google News RSS query scoped to karennews.org, english.shannews.org, bnionline.net, and kachinnews.com.

The runtime records feed status, stale-cache state, source tier, coverage scope, origin links, and group-level `source_catalog` entries in `/api/telemetry`. Targeted query feeds are relevance-filtered before entering the operational feed; they do not bypass alert confidence or freshness rules.

## Burmese translation behavior

The dashboard's optional Burmese translation layer does not alter source verification or source freshness. It calls `/api/translate` only for visible non-Burmese cards, in batches of up to eight. Successful results are cached in process memory and shown above the preserved original text. Missing built-in translation credentials, model errors, malformed model JSON, and upstream timeouts are reported as temporary translation failures; the original source remains available and snapshot/source telemetry continues independently.

## Attached RSS monitoring list

The attached `RSS Monitoring List: Myanmar Border, Trade, Ethnic and Scam-Center Coverage` was incorporated on 2026-12-16. It supplied the following additional direct feeds: Karen Information Center (`https://kicnews.org/feed/`), Independent Mon News Agency (`https://monnews.org/feed/`), Shan Herald English (`https://english.shannews.org/feed`), Shan Herald Burmese (`https://shannews.org/feed`), Kachin News Group (`https://www.kachinnews.com/feed`), Benar News Burmese (`https://www.benarnews.org/arc/outboundfeeds/burmese/rss/`), The Diplomat (`https://thediplomat.com/feed/`), Nikkei Asia (`https://asia.nikkei.com/rss/feed/nar`), South China Morning Post (`https://www.scmp.com/rss/4/feed`), Prachatai English (`https://prachataienglish.com/rss.xml`), Prachatai Thai (`https://feeds.feedburner.com/prachatai`), Khaosod Thai (`https://www.khaosod.co.th/feed`), Thairath (`https://www.thairath.co.th/rss/news`), Matichon (`https://www.matichon.co.th/feed`), Chiang Rai Times (`https://www.chiangraitimes.com/feed/`), and Channel NewsAsia Asia (`https://www.channelnewsasia.com/api/v1/rss-outbound-feed?_format=xml&category=6511`).

It also supplied site-scoped discovery for The Nation Thailand, Khaosod English, Frontier Myanmar, BNI, and Narinjara, plus keyword discovery for scam centers in Myanmar, scam victims/trafficking/repatriation, Myanmar–Thailand border, Myanmar–China trade, Tachileik/Mae Sai, Myawaddy/Mae Sot, and Shan State. These are represented as individual Google News RSS entries so their status and item counts remain visible in telemetry.

The PDF's editorial caveats remain part of the source policy: Shan English may expose only one item, Kachin News Group publishes irregularly, Burmese SHAN is the deeper feed, Narinjara is available through English discovery only, and keyword coverage is useful for discovery but is not treated as a primary confirmation source. The runtime keeps aggregator and single-outlet items subject to the existing relevance, classification, freshness, and confidence rules.
