# Public Telegram source candidates for Myanmar air-strike monitoring

The recommended starting allowlist is **Mizzima, DVB TV News, The Irrawaddy, Khit Thit Media, Development Media Group, Narinjara News, Kachin News Group, Shan Herald Agency for News, and Chindwin Yoma News**. These channels provide a mix of national reporting and regional coverage across Rakhine, Kachin/Northern Shan, Shan, and Sagaing. **RFA Burmese** is a strong secondary corroboration source. **Myanmar Civil War News** should remain outside the high-confidence allowlist and be used only as a low-trust lead if it is added at all.

Telegram public visibility confirms that a channel can be read through a public preview. It does not by itself provide an authorized recurring ingestion route. Implementation still requires one of the approved routes: an official Bot API bot added to an approved channel, a publisher-provided RSS/JSON bridge, or a user-operated relay. Personal-account scraping, MTProto, and TDLib are excluded from this design.

## Approval table

| Channel | Public URL | Language | Geographic coverage | Air-strike/displacement relevance | Source-confidence tier | Ingestion feasibility |
|---|---|---|---|---|---|---|
| Mizzima (`@mizzimatv`) | https://t.me/mizzimatv | Burmese | National | Broad conflict, civilian-impact, and displacement reporting | High-value national publisher; corroborate event claims | Public channel verified; recurring Bot API or relay access still required |
| DVB TV News (`@dvbtvnews`) | https://t.me/s/dvbtvnews | Burmese and English | National, with frequent ethnic-state reporting | Verified public-preview examples include Rakhine airstrikes, Gangaw conflict displacement, Kachin operations, Sagaing military movements, Karen/KNU reporting, and humanitarian effects | High-value national publisher; use provenance and corroboration fields | Public preview verified; recurring access route still required |
| The Irrawaddy (`@theirrawaddy`) | https://t.me/s/theirrawaddy | Burmese | National and border regions | Conflict, air-force/airstrike, KIA, Rakhine, Rohingya, border, and political reporting | High-value national publisher; editorial framing should remain visible | Public preview verified; recurring access route still required |
| Khit Thit Media (`@khitthitnews`) | https://t.me/s/khitthitnews | Burmese | National | High-volume conflict and civilian-impact reporting | High-value national publisher; apply duplication and source-bias labels | Public preview verified; recurring access route still required |
| Development Media Group (`@dmgarakannews`) | https://t.me/s/dmgarakannews | Burmese | Rakhine, including the Bangladesh border | Verified posts include airstrike reporting in Maungdaw Township, damage to a school and homes, civilian casualties, displacement, and IDP reporting | High-value regional publisher for Rakhine; corroborate operational claims | Public preview verified; publisher-linked site appears in channel posts; recurring access route still required |
| Narinjara News (`@narinjaranews`) | https://t.me/narinjaranews | Burmese | Rakhine/Arakan | Regional reporting relevant to Rakhine conflict, civilian safety, and displacement | High-value regional candidate; smaller channel and lower observed reach than national outlets | Public channel identity verified; message history and recurring access route need a bounded test |
| Kachin News Group (`@KachinNewsGroup`) | https://t.me/KachinNewsGroup | Burmese | Kachin and Northern Shan | Localized conflict, air activity, military operations, and displacement coverage | High-value regional publisher for Kachin/Northern Shan | Public channel identity and geographic scope verified; recurring access route still required |
| Shan Herald Agency for News (`@shannewsburmese`) | https://t.me/shannewsburmese | Burmese | Shan State and eastern Myanmar | Regional conflict, displacement, border, and civilian-impact reporting | High-value regional publisher; useful for eastern coverage | Public channel identity verified; recurring access route still required |
| Chindwinyoma News (`@chindwinyoma`) | https://t.me/chindwinyoma | Burmese | Sagaing Division | Localized reporting useful for airstrikes, ground operations, road closures, and displacement | Regional early-warning source; require corroboration for high-confidence alerts | Public channel identity and Sagaing focus verified; smaller source, so test freshness and duplication |
| RFA Burmese (`@rfaburmeseofficial`) | https://t.me/rfaburmeseofficial | Burmese | National | Independent reporting and corroboration across conflict and humanitarian issues | High-value secondary publisher; not a substitute for local first reports | Public channel identity verified; recurring access route still required |
| Myanmar Civil War News (`@MyanmarCivilWarNews`) | https://t.me/s/MyanmarCivilWarNews | English | National conflict, with Rakhine and Chin examples | Can surface early conflict leads and airstrike claims | Low-trust corroboration only; public preview contains partisan or derogatory language and graphic material | Public preview verified; exclude from automatic high-confidence alerts |

## Why the regional additions matter

The Burma News International site identifies a network of 15 independent media and news organizations. Its current pages link to Development Media Group, Mizzima, Kantarawaddy Times, Narinjara, Shan Herald Agency for News, Karen Information Center, Independent Mon News Agency, Chin World, and other member outlets. The same site currently carries airstrike, drone, IDP, refugee, and fact-checking material. It is a useful publisher-discovery and cross-checking directory, but it is not itself a verified Telegram ingestion channel in this review. [1]

Development Media Group is the strongest newly verified addition for Rakhine. Its public Telegram preview links to the publisher site and includes a specific Maungdaw Township airstrike report describing damage to a school and homes, civilian-impact terms, and the Bangladesh-border context. [2]

Narinjara is a Rakhine-focused channel with a smaller public audience. Its channel description identifies the publication and its Arakan context, while BNI independently lists Narinjara as an ethnic-media member. [3] [1]

Shan Herald Agency for News identifies itself as a regional media organization covering eastern Myanmar and Shan State, with more than 20 years of publishing history. [4]

RFA Burmese identifies itself as an independent Burmese-language service and publishes a public Telegram channel. Its national reach makes it more useful for corroboration than for township-level first alerts. [5]

## Proposed source policy after approval

Use publisher-owned national and regional channels for extraction. Store the original channel handle, post URL, publication timestamp, language, quoted text, and any linked publisher URL with each event. Do not merge repeated posts into a new event without retaining every supporting source.

Require either two independent reports or one source plus human verification before an alert is labeled high confidence. A single-source report may appear as a clearly labeled preliminary alert with lower confidence.

Use exact reported locations without delay only for public conflict incidents that are already publicly reported. Round IDP camps, civilian-protection sites, shelters, and other sensitive humanitarian locations to township or area level. Delay those sensitive alerts by 30 minutes.

Do not expose exact coordinates for an IDP camp or civilian-protection site even when a channel post contains them. Resolve place names through the existing Myanmar gazetteer, retain the original place wording for provenance, and show the privacy transformation in the event record.

## Approval requested

Approve or reject the proposed initial allowlist. The most conservative starting set is:

- Mizzima
- DVB TV News
- The Irrawaddy
- Khit Thit Media
- Development Media Group
- Narinjara News
- Kachin News Group
- Shan Herald Agency for News
- Chindwinyoma News

RFA Burmese can be added as a secondary corroboration source. Myanmar Civil War News should remain excluded from automatic alert scoring unless you explicitly want a low-trust early-warning stream.

## References

[1]: https://bnionline.net/en "Burma News International home page and member-media coverage"
[2]: https://t.me/s/dmgarakannews "Development Media Group public Telegram preview"
[3]: https://t.me/narinjaranews "Narinjara News public Telegram channel"
[4]: https://t.me/shannewsburmese "Shan Herald Agency for News public Telegram channel"
[5]: https://t.me/rfaburmeseofficial "RFA Burmese public Telegram channel"
[6]: https://t.me/mizzimatv "Mizzima public Telegram channel"
[7]: https://t.me/s/dvbtvnews "DVB TV News public Telegram preview"
[8]: https://t.me/s/theirrawaddy "The Irrawaddy public Telegram preview"
[9]: https://t.me/s/khitthitnews "Khit Thit Media public Telegram preview"
[10]: https://t.me/KachinNewsGroup "Kachin News Group public Telegram channel"
[11]: https://t.me/chindwinyoma "Chindwinyoma News public Telegram channel"
[12]: https://t.me/s/MyanmarCivilWarNews "Myanmar Civil War News public Telegram preview"
