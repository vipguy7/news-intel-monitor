"""Myanmar conflict, airstrike, and village-arson event classifier.

Classifies English and Burmese OSINT headlines, ACLED/UCDP records, and
notes into operational monitoring categories with severity scoring, actor
extraction, and casualty / burned-structure count parsing.
"""

from __future__ import annotations

import re
from typing import Any

# Category definitions ordered by tactical priority for ties
MYANMAR_CATEGORIES: dict[str, dict[str, Any]] = {
    "airstrike": {
        "label": "Airstrike & Aerial Attack",
        "color": "#FF3B3B",
        "severity_base": 9,
        "weight": 3.0,
        "ascii_keywords": [
            "airstrike", "airstrikes", "air strike", "air-strike", "air raid",
            "aerial attack", "aerial bombardment", "fighter jet", "jet fighter",
            "bombed", "bombs", "bombing", "air force", "helicopter gunship", "mi-35",
            "yak-130", "k-8", "jf-17", "su-30", "mig-29", "y-12", "paramotor",
            "paraglider", "gyrocopter", "dropped bombs", "airstrikes hit",
        ],
        "unicode_keywords": [
            "လေကြောင်း", "ဗုံးကြဲ", "တိုက်လေယာဉ်", "ဂျက်လေယာဉ်",
            "ရဟတ်ယာဉ်", "ပါရာမိုတာ", "စက်တပ်လေထီး", "လေတပ်",
        ],
    },
    "village_arson": {
        "label": "Village Arson / Scorched Earth",
        "color": "#FF6B1A",
        "severity_base": 9,
        "weight": 3.0,
        "ascii_keywords": [
            "burned down", "burnt down", "torched", "arson", "razed",
            "set ablaze", "set fire", "houses burned", "homes burned",
            "village burned", "villages burned", "burned village", "burned homes",
            "burnt village", "homes torched", "villages torched", "scorched earth",
            "buildings burned", "monastery burned", "houses destroyed by fire",
        ],
        "unicode_keywords": [
            "မီးရှို့", "ရွာမီးရှို့", "နေအိမ်မီးရှို့", "မီးလောင်", "ပြာကျ", "မီးရှို့ဖျက်ဆီး",
        ],
    },
    "military_column": {
        "label": "Troop Column / Ground Clash",
        "color": "#F0B840",
        "severity_base": 7,
        "weight": 1.2,
        "ascii_keywords": [
            "troops", "military column", "junta column", "raid", "raided",
            "ambush", "clash", "clashes", "battle", "offensive", "fighting",
            "outpost", "base captured", "seized", "overran", "infantry",
            "battalion", "conscription", "pyusawhti", "militia", "reinforcement",
            "retreat", "surrender", "counteroffensive", "landmine",
        ],
        "unicode_keywords": [
            "စစ်ကြောင်း", "တိုက်ပွဲ", "စခန်းသိမ်း", "စီးနင်း", "စစ်ကောင်စီ",
            "တပ်စခန်း", "ချေမှုန်း", "မိုင်း", "မိုင်းဆွဲ", "ပျူစောထီး",
        ],
    },
    "artillery_drone": {
        "label": "Artillery / Shelling / Drone",
        "color": "#A78BFA",
        "severity_base": 7,
        "weight": 2.0,
        "ascii_keywords": [
            "artillery", "shelling", "shelled", "mortar", "howitzer",
            "heavy weapons", "heavy artillery", "rocket attack", "drone strike",
            "drone attack", "drone bomb", "kamikaze drone", "navy shelled",
            "naval shelling", "gunboat",
        ],
        "unicode_keywords": [
            "လက်နက်ကြီး", "ဒရုန်း", "အမြောက်", "ရှော့တိုက်ဒုံး", "စစ်သင်္ဘော", "ရေတပ်",
        ],
    },
    "humanitarian": {
        "label": "Displacement / Humanitarian / Blackout",
        "color": "#2DD4BF",
        "severity_base": 6,
        "weight": 1.2,
        "ascii_keywords": [
            "displaced", "idp", "idps", "refugee", "refugees", "flee",
            "fled", "civilian casualties", "civilians killed", "massacre",
            "internet shutdown", "telecom blackout", "blackout", "aid",
            "food shortage", "medical", "starvation", "shelter",
        ],
        "unicode_keywords": [
            "စစ်ဘေးရှောင်", "ဒုက္ခသည်", "အင်တာနက်ဖြတ်", "ဖုန်းလိုင်းဖြတ်",
        ],
    },
    "politics_affairs": {
        "label": "Current Affairs / Diplomacy / Policy",
        "color": "#4DA8FF",
        "severity_base": 4,
        "weight": 1.0,
        "ascii_keywords": [
            "election", "nug", "asean", "sanctions", "diplomat", "china",
            "thailand", "india", "un", "united nations", "kyat", "economy",
            "border trade", "min aung hlaing", "suu kyi", "law", "decree",
        ],
        "unicode_keywords": [
            "ရွေးကောက်ပွဲ", "အာဆီယံ", "ပိတ်ဆို့", "စစ်မှုထမ်း", "ပေါ်တာဆွဲ",
        ],
    },
}

_MYANMAR_RELEVANCE_TERMS = [
    "myanmar", "burma", "burmese", "tatmadaw", "junta", "naypyidaw",
    "yangon", "mandalay", "sagaing", "rakhine", "kachin", "karenni",
    "kayah", "kayin", "chin state", "shan state", "tanintharyi", "magway",
    "arakan army", "pdf", "nug", "tnla", "mndaa", "knla", "knu", "kndf",
    "kia", "min aung hlaing", "rohingya",
    "မြန်မာ", "စစ်ကောင်စီ", "စစ်ကိုင်း", "ရခိုင်", "ကချင်", "ရှမ်း",
]

_ACTORS: list[tuple[str, re.Pattern[str]]] = [
    ("Junta / SAC", re.compile(r"\b(junta|sac|tatmadaw|military council|regime troops|junta forces|min aung hlaing)\b", re.I)),
    ("Myanmar Air Force", re.compile(r"\b(air force|fighter jet|jet fighter|yak-130|k-8|mi-35|mig-29|jf-17|su-30)\b", re.I)),
    ("PDF", re.compile(r"\b(pdf|people'?s defense force|people'?s defence force)\b", re.I)),
    ("AA (Arakan Army)", re.compile(r"\b(arakan army|ula/aa|\baa\b)\b", re.I)),
    ("TNLA", re.compile(r"\b(tnla|ta'?ang national liberation army)\b", re.I)),
    ("MNDAA", re.compile(r"\b(mndaa|kokang)\b", re.I)),
    ("KIA", re.compile(r"\b(kia|kachin independence army)\b", re.I)),
    ("KNU / KNLA", re.compile(r"\b(knu|knla|karen national)\b", re.I)),
    ("KNDF", re.compile(r"\b(kndf|karenni nationalities)\b", re.I)),
    ("Chin Resistance (CNA/CDF)", re.compile(r"\b(cna|cnf|cdf|chinland|chin defense|chin defence)\b", re.I)),
    ("BPLA", re.compile(r"\b(bpla|bamar people'?s liberation)\b", re.I)),
    ("Pyusawhti Militia", re.compile(r"\b(pyusawhti|pyu saw htee)\b", re.I)),
    ("NUG", re.compile(r"\b(nug|national unity government)\b", re.I)),
]

_MYANMAR_DIGITS = str.maketrans("၀၁၂၃၄၅၆၇၈၉", "0123456789")

_HOUSE_COUNT_RE = re.compile(
    r"\b(\d{1,5})\s+(?:houses?|homes?|buildings?|structures?)\s+(?:were\s+)?(?:burned|burnt|torched|razed|destroyed)",
    re.I,
)
_MM_HOUSE_COUNT_RE = re.compile(
    r"(?:နေအိမ်|အိမ်ခြေ|အိမ်)\s*(\d{1,5})\s*(?:လုံး|အိမ်)?[^။\n]{0,30}?(?:မီးရှို့|မီးလောင်|ပြာကျ)"
)
_CASUALTY_COUNT_RE = re.compile(
    r"\b(\d{1,4})\s+(?:civilians?|people|villagers?|residents?|soldiers?|troops?|fighters?)\s+(?:were\s+)?(?:killed|dead|slain)",
    re.I,
)
_MM_CASUALTY_COUNT_RE = re.compile(
    r"(?:ပြည်သူ|ရွာသား|ဒေသခံ|ကလေး|လူ|စစ်သား|တပ်ဖွဲ့ဝင်)\s*(\d{1,4})\s*(?:ဦး|ယောက်)?[^။\n]{0,24}?(?:သေဆုံး|ကျဆုံး|သတ်ဖြတ်)"
)


def _normalize_digits(text: str) -> str:
    return text.translate(_MYANMAR_DIGITS)

# Precompile ASCII patterns per category
_COMPILED_CATS: dict[str, dict[str, Any]] = {}
for _cat_id, _cfg in MYANMAR_CATEGORIES.items():
    _COMPILED_CATS[_cat_id] = {
        "ascii": [
            re.compile(rf"\b{re.escape(kw)}\b", re.IGNORECASE)
            for kw in _cfg["ascii_keywords"]
        ],
        "unicode": list(_cfg["unicode_keywords"]),
    }


def is_myanmar_relevant(text: str) -> bool:
    """Return True if text clearly relates to Myanmar/Burma."""
    if not text:
        return False
    lower = text.lower()
    return any(term in lower for term in _MYANMAR_RELEVANCE_TERMS)


def classify_myanmar_event(title: str, summary: str = "") -> dict[str, Any]:
    """Classify a Myanmar conflict or affairs text into operational categories.

    Returns primary category, all matched categories, severity (1-10),
    matched keywords, detected actors, and extracted burned_houses /
    reported_killed counts if present.
    """
    combined = f"{title or ''} {summary or ''}".strip()
    scores: dict[str, int] = {}
    matched_kw: list[str] = []

    for cat_id, patterns in _COMPILED_CATS.items():
        hits = 0
        for pat in patterns["ascii"]:
            m = pat.search(combined)
            if m:
                hits += 1
                matched_kw.append(m.group(0).lower())
        for ukw in patterns["unicode"]:
            if ukw in combined:
                hits += 1
                matched_kw.append(ukw)
        if hits > 0:
            scores[cat_id] = hits

    # Determine primary category using tactical specificity weighting
    if scores:
        priority = list(MYANMAR_CATEGORIES.keys())
        primary = max(
            scores.keys(),
            key=lambda c: (scores[c] * MYANMAR_CATEGORIES[c].get("weight", 1.0), -priority.index(c)),
        )
    else:
        primary = "politics_affairs"

    cfg = MYANMAR_CATEGORIES[primary]
    severity = cfg["severity_base"]
    if len(scores) >= 2:
        severity = min(10, severity + 1)
    if any(w in combined.lower() for w in ("massacre", "school", "hospital", "clinic", "monastery", "idp camp", "children")):
        severity = min(10, severity + 1)

    actors = [name for name, pat in _ACTORS if pat.search(combined)]

    norm_combined = _normalize_digits(combined)

    burned_houses = None
    hm = _HOUSE_COUNT_RE.search(norm_combined) or _MM_HOUSE_COUNT_RE.search(norm_combined)
    if hm:
        try:
            burned_houses = int(hm.group(1))
        except ValueError:
            pass

    reported_killed = None
    km = _CASUALTY_COUNT_RE.search(norm_combined) or _MM_CASUALTY_COUNT_RE.search(norm_combined)
    if km:
        try:
            reported_killed = int(km.group(1))
        except ValueError:
            pass

    return {
        "category": primary,
        "category_label": cfg["label"],
        "color": cfg["color"],
        "matched_categories": list(scores.keys()) or [primary],
        "severity": severity,
        "matched_keywords": list(dict.fromkeys(matched_kw))[:8],
        "actors": actors,
        "burned_houses": burned_houses,
        "reported_killed": reported_killed,
    }
