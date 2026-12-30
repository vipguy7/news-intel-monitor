# X and OSINT candidates for Myanmar airstrike and conflict-event monitoring

The best X-based source for automated or analyst-reviewed airstrike evidence is **Myanmar Witness (`@MyanmarWitness`)**. The strongest structured-analysis sources are **ACLED (`@ACLEDINFO`)**, **ISP–Myanmar (`@IspMyanmar`)**, and the **IISS Myanmar Conflict Map**. For faster local leads, add **The Irrawaddy English (`@IrrawaddyNews`)**, **Burma News International (`@bnionline1`)**, and **Chindwin News Agency (`@TheChindwin`)**. These sources serve different roles and should not receive the same alert weight.

X posts are useful as leads and provenance records. They are not a substitute for a verified event-ingestion feed. Recurring ingestion still needs an authorized X API or approved public-feed bridge. The current monitor should not use personal-account scraping or private access methods.

## Recommended X account table

| Account | X URL | Account type | Current relevance | Best use in the monitor | Confidence tier |
|---|---|---|---|---|---|
| Myanmar Witness (`@MyanmarWitness`) | https://x.com/MyanmarWitness | Open-source investigation project of the Centre for Information Resilience | The profile states that it collects evidence of human-rights incidents in Myanmar. Recent posts report preserved airstrike incidents and user-generated content, including Rakhine airstrike monitoring. | Highest-value OSINT corroboration, evidence links, geolocation and incident verification. Use as a delayed verified-event layer rather than an unverified tactical warning. | Tier A — verification and corroboration |
| ACLED (`@ACLEDINFO`) | https://x.com/ACLEDINFO | International conflict-event data organization | ACLED describes itself as an independent conflict and protest data organization. Its Myanmar profile provides subnational event, fatality, and civilian-exposure analysis. | Structured event backfill, trend scoring, township-level heatmaps, and corroboration of recurring violence patterns. | Tier A — structured event data |
| ISP–Myanmar (`@IspMyanmar`) | https://x.com/IspMyanmar | Myanmar policy and conflict-analysis think tank | ISP identifies itself as an independent, non-partisan think tank. Its Conflict & Security Tracker publishes Myanmar airstrike counts and geographic risk analysis. | Monthly or periodic risk baselines, regional escalation indicators, and analytical context. | Tier A — analytical baseline |
| The Irrawaddy English (`@IrrawaddyNews`) | https://x.com/IrrawaddyNews | Publisher-owned national media account | Recent posts cover regime offensives backed by airstrikes in Sagaing, continuing bombing in resistance-held areas, and Rakhine conflict developments. | Fast national lead detection and source-linked event cards. Require corroboration before high-confidence scoring. | Tier A/B — national reporting |
| Burma News International (`@bnionline1`) | https://x.com/bnionline1 | Ethnic-media network account | BNI states that it covers ethnic regions nationwide. Recent posts include Rakhine, Chin, and other regional conflict and civilian-impact reporting. | Regional publisher discovery, multi-source corroboration, and ethnic-state coverage that may be missed by national outlets. | Tier A/B — network aggregation |
| Chindwin News Agency (`@TheChindwin`) | https://x.com/TheChindwin | Publisher-owned Myanmar news account | Recent posts cover Kachin, northern Shan, Chin, and resistance conflict developments. The account has an active stream of local conflict reporting. | Faster local leads, especially for Sagaing and northern conflict areas. Require a second source for casualty, strike, and exact-location claims. | Tier B — local lead source |
| Ye Myo Hein (`@YeMyoHein5`) | https://x.com/YeMyoHein5 | Individual Myanmar analyst and researcher | The profile identifies him as an independent analyst. Recent posts summarize multi-location airstrike events across Magway, Kachin, Karenni, and Rakhine. | Analyst signal and event-cluster discovery. Store as commentary or secondary corroboration, not as a standalone incident source. | Tier B — analyst corroboration |
| Centre for Information Resilience (`@Cen4infoRes`) | https://x.com/Cen4infoRes | Parent OSINT and human-rights investigation organization | CIR identifies itself as a non-profit that documents human-rights abuses, war crimes, disinformation, and online harms. Myanmar Witness is its Myanmar program. | Methodology and major investigation alerts. Avoid double-counting CIR and Myanmar Witness as independent sources for the same evidence. | Tier A — parent organization, not independent corroboration |

## OSINT and structured conflict-event resources

| Resource | URL | Coverage and value | Recommended role |
|---|---|---|---|
| Myanmar Witness air-attack maps and reports | https://www.info-res.org/myanmar-witness/ | Myanmar Witness provides incident investigations, airstrike reports, maps, aircraft guides, airbase maps, and a stated collection/verification/archive workflow. | High-confidence evidence layer and post-event verification. |
| ACLED Myanmar country profile and Explorer | https://acleddata.com/country/myanmar | ACLED provides subnational trends for events, fatalities, and civilians exposed to violence. Its aggregated Asia-Pacific data is updated weekly. | Event normalization, historical comparison, and trend scoring. |
| IISS Myanmar Conflict Map | https://myanmar.iiss.org/ | The dashboard visualizes violent events since the 2021 coup and includes charting, event-map, areas-of-operation, and humanitarian views. | Conflict-event context, map comparison, and historical baselines. |
| ISP–Myanmar Conflict & Security Tracker | https://ispmyanmar.com/2026cst-01/ | ISP’s tracker reports nationwide airstrike counts, regional concentration, and risk implications. The cited tracker covers 31 March–31 August 2026. | Periodic risk model and regional prioritization. |
| NGA Tearline air-campaign report | https://www.tearline.mil/public_page/wings-of-violence-locating-the-source-and-method-of-aerial-attacks-on-civilians-and-civil-infrastructure-in-north-central-myanmar | The report uses ACLED event data, geospatial precision, airbase and aircraft information, and imagery-based analysis for north-central Myanmar. | Attribution research, aircraft/airbase context, and methodology for later analytical features. |
| International Crisis Group CrisisWatch | https://www.crisisgroup.org/crisiswatch | CrisisWatch is a global early-warning tracker that monitors conflict trends monthly and identifies escalation risks. Its Myanmar entries cover Rakhine, southeastern border spillover, airstrikes, and displacement. | Strategic early-warning context. It is not a real-time strike alert feed. |

## How to separate early warning from event confirmation

**Early-warning signals** should come from activity clusters, escalation analysis, repeated local reports, and known operational patterns. X accounts can help detect a developing cluster, but an early-warning signal should be labeled as a risk indicator rather than a confirmed strike.

**Confirmed or high-confidence events** should use Myanmar Witness investigations, multiple independent publisher reports, ACLED or IISS event records, or an analyst-reviewed combination of source posts and geospatial evidence.

**Publisher leads** should retain the original X post URL, author, post timestamp, quoted wording, media links, and any linked article. A post that repeats another outlet should be marked as derivative rather than counted as an independent confirmation.

**Analyst commentary** should be stored separately from incident records. Ye Myo Hein and other analysts may identify important patterns, but their posts should not increase confidence as much as a first-hand report or an independently verified investigation.

**Parent and child sources** must not be double-counted. Myanmar Witness and CIR may publish related work, and BNI may republish or link to member media. The event model should retain all provenance while counting independent corroboration groups rather than raw post volume.

## Proposed X allowlist for approval

The conservative initial allowlist is:

- Myanmar Witness (`@MyanmarWitness`)
- ACLED (`@ACLEDINFO`)
- ISP–Myanmar (`@IspMyanmar`)
- The Irrawaddy English (`@IrrawaddyNews`)
- Burma News International (`@bnionline1`)
- Chindwin News Agency (`@TheChindwin`)

Add Ye Myo Hein as an analyst-only source. Add the parent CIR account for investigation announcements, while linking it to Myanmar Witness to prevent duplicate confidence scoring. Use IISS, Tearline, and CrisisWatch as non-X analytical resources rather than real-time alert sources.

## Safety and privacy rules for the monitor

Do not publish exact coordinates for IDP camps, shelters, civilian-protection sites, medical sites, or evacuation points. Round those locations to township or area level and apply the previously approved 30-minute delay.

Exact reported locations may be shown without delay only for public conflict incidents that are already openly reported and do not expose protected civilian sites. Keep the original report URL and a privacy-transformed display location in the event record.

Do not issue a high-confidence alert from one unverified X post. Use source diversity, post age, location resolution, media provenance, conflict-language classification, and independent corroboration in the confidence score.

## References

[1]: https://x.com/MyanmarWitness "Myanmar Witness X profile"
[2]: https://www.info-res.org/myanmar-witness/ "Myanmar Witness project page, reports, maps, and methodology"
[3]: https://x.com/ACLEDINFO "ACLED X profile"
[4]: https://acleddata.com/country/myanmar "ACLED Myanmar country profile"
[5]: https://x.com/IspMyanmar "Institute for Strategy and Policy–Myanmar X profile"
[6]: https://ispmyanmar.com/2026cst-01/ "ISP–Myanmar Conflict & Security Tracker airstrike report"
[7]: https://x.com/IrrawaddyNews "The Irrawaddy English X profile"
[8]: https://x.com/bnionline1 "Burma News International X profile"
[9]: https://x.com/TheChindwin "Chindwin News Agency X profile"
[10]: https://x.com/YeMyoHein5 "Ye Myo Hein X profile"
[11]: https://x.com/Cen4infoRes "Centre for Information Resilience X profile"
[12]: https://myanmar.iiss.org/ "IISS Myanmar Conflict Map"
[13]: https://www.tearline.mil/public_page/wings-of-violence-locating-the-source-and-method-of-aerial-attacks-on-civilians-and-civil-infrastructure-in-north-central-myanmar "NGA Tearline report on Myanmar air attacks"
[14]: https://www.crisisgroup.org/crisiswatch "International Crisis Group CrisisWatch"
