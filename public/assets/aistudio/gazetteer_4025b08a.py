"""Myanmar geospatial gazetteer, airbases, commands, and watch zones.

Provides English + Burmese place-name matching across all 15 Myanmar
states/regions and 95+ conflict-active townships, airbases, and border
crossings so OSINT reports can be plotted accurately on the tactical map.
"""

from __future__ import annotations

import math
import re
from typing import Any

# Myanmar bounding box: (min_lat, min_lon, max_lat, max_lon)
MYANMAR_BBOX = (9.5, 92.0, 28.6, 101.3)
MYANMAR_FIRMS_BBOX = "92.0,9.5,101.3,28.6"  # west,south,east,north for NASA FIRMS
MYANMAR_CENTER = (21.2, 96.1)

STATES_REGIONS: dict[str, dict[str, Any]] = {
    "Sagaing": {"lat": 22.80, "lon": 95.30, "aliases": ["sagaing", "စစ်ကိုင်း"]},
    "Magway": {"lat": 20.40, "lon": 94.75, "aliases": ["magway", "magwe", "မကွေး"]},
    "Mandalay": {"lat": 21.65, "lon": 96.05, "aliases": ["mandalay", "မန္တလေး"]},
    "Shan": {"lat": 22.00, "lon": 97.80, "aliases": ["shan state", "northern shan", "southern shan", "eastern shan", "ရှမ်း"]},
    "Rakhine": {"lat": 19.80, "lon": 93.60, "aliases": ["rakhine", "arakan", "ရခိုင်"]},
    "Kachin": {"lat": 25.50, "lon": 97.40, "aliases": ["kachin", "ကချင်"]},
    "Kayah": {"lat": 19.65, "lon": 97.25, "aliases": ["kayah", "karenni", "ကယား", "ကရင်နီ"]},
    "Kayin": {"lat": 16.90, "lon": 97.80, "aliases": ["kayin", "karen state", "ကရင်"]},
    "Chin": {"lat": 22.30, "lon": 93.60, "aliases": ["chin state", "chin hills", "ချင်း"]},
    "Mon": {"lat": 16.25, "lon": 97.65, "aliases": ["mon state", "မွန်"]},
    "Tanintharyi": {"lat": 12.60, "lon": 98.80, "aliases": ["tanintharyi", "tenasserim", "တနင်္သာရီ"]},
    "Bago": {"lat": 17.90, "lon": 96.30, "aliases": ["bago", "pegu", "ပဲခူး"]},
    "Ayeyarwady": {"lat": 16.80, "lon": 95.10, "aliases": ["ayeyarwady", "irrawaddy region", "ဧရာဝတီ"]},
    "Yangon": {"lat": 16.84, "lon": 96.17, "aliases": ["yangon", "rangoon", "ရန်ကုန်"]},
    "Naypyidaw": {"lat": 19.76, "lon": 96.07, "aliases": ["naypyidaw", "nay pyi taw", "နေပြည်တော်"]},
}

# Townships, cities, key border hubs, and tactical towns
TOWNSHIPS: list[dict[str, Any]] = [
    # Sagaing Region (heavy village burning & airstrikes)
    {"name": "Pale", "state": "Sagaing", "lat": 21.93, "lon": 94.88, "aliases": ["pale", "ပုလဲ"]},
    {"name": "Yinmabin", "state": "Sagaing", "lat": 22.08, "lon": 94.90, "aliases": ["yinmabin", "ယင်းမာပင်"]},
    {"name": "Kani", "state": "Sagaing", "lat": 22.43, "lon": 94.85, "aliases": ["kani", "ကနီ"]},
    {"name": "Salingyi", "state": "Sagaing", "lat": 21.97, "lon": 95.08, "aliases": ["salingyi", "ဆားလင်းကြီး"]},
    {"name": "Monywa", "state": "Sagaing", "lat": 22.11, "lon": 95.14, "aliases": ["monywa", "မုံရွာ"]},
    {"name": "Chaung-U", "state": "Sagaing", "lat": 21.96, "lon": 95.28, "aliases": ["chaung-u", "chaung u", "ချောင်းဦး"]},
    {"name": "Ayadaw", "state": "Sagaing", "lat": 22.29, "lon": 95.44, "aliases": ["ayadaw", "အရာတော်"]},
    {"name": "Budalin", "state": "Sagaing", "lat": 22.39, "lon": 95.14, "aliases": ["budalin", "ဘုတလင်"]},
    {"name": "Depayin", "state": "Sagaing", "lat": 22.69, "lon": 95.32, "aliases": ["depayin", "tabayin", "ဒီပဲယင်း"]},
    {"name": "Ye-U", "state": "Sagaing", "lat": 22.77, "lon": 95.43, "aliases": ["ye-u", "ye u", "ရေဦး"]},
    {"name": "Khin-U", "state": "Sagaing", "lat": 22.77, "lon": 95.62, "aliases": ["khin-u", "khin u", "ခင်ဦး"]},
    {"name": "Shwebo", "state": "Sagaing", "lat": 22.57, "lon": 95.70, "aliases": ["shwebo", "ရွှေဘို"]},
    {"name": "Wetlet", "state": "Sagaing", "lat": 22.37, "lon": 95.79, "aliases": ["wetlet", "ဝက်လက်"]},
    {"name": "Kanbalu", "state": "Sagaing", "lat": 23.20, "lon": 95.52, "aliases": ["kanbalu", "kantbalu", "ကန့်ဘလူ"]},
    {"name": "Kyunhla", "state": "Sagaing", "lat": 23.33, "lon": 95.33, "aliases": ["kyunhla", "ကျွန်းလှ"]},
    {"name": "Taze", "state": "Sagaing", "lat": 22.94, "lon": 95.37, "aliases": ["taze", "တန့်ဆည်"]},
    {"name": "Kawlin", "state": "Sagaing", "lat": 23.79, "lon": 95.68, "aliases": ["kawlin", "ကောလင်း"]},
    {"name": "Wuntho", "state": "Sagaing", "lat": 23.90, "lon": 95.68, "aliases": ["wuntho", "ဝန်းသို"]},
    {"name": "Pinlebu", "state": "Sagaing", "lat": 24.08, "lon": 95.37, "aliases": ["pinlebu", "ပင်လည်ဘူး"]},
    {"name": "Tigyaing", "state": "Sagaing", "lat": 23.76, "lon": 96.15, "aliases": ["tigyaing", "htigyaing", "ထီးချိုင့်"]},
    {"name": "Katha", "state": "Sagaing", "lat": 24.18, "lon": 96.33, "aliases": ["katha", "ကသာ"]},
    {"name": "Indaw", "state": "Sagaing", "lat": 24.22, "lon": 96.14, "aliases": ["indaw", "အင်းတော်"]},
    {"name": "Banmauk", "state": "Sagaing", "lat": 24.40, "lon": 95.85, "aliases": ["banmauk", "ဗန်းမောက်"]},
    {"name": "Kale", "state": "Sagaing", "lat": 23.19, "lon": 94.05, "aliases": ["kalay", "kale", "kalemyo", "ကလေး"]},
    {"name": "Tamu", "state": "Sagaing", "lat": 24.22, "lon": 94.31, "aliases": ["tamu", "တမူး"]},
    {"name": "Mingin", "state": "Sagaing", "lat": 22.88, "lon": 94.49, "aliases": ["mingin", "မင်းကင်း"]},
    {"name": "Sagaing City", "state": "Sagaing", "lat": 21.88, "lon": 95.98, "aliases": ["sagaing township", "စစ်ကိုင်းမြို့"]},
    {"name": "Myinmu", "state": "Sagaing", "lat": 21.93, "lon": 95.58, "aliases": ["myinmu", "မြင်းမူ"]},
    {"name": "Myaung", "state": "Sagaing", "lat": 21.84, "lon": 95.42, "aliases": ["myaung", "မြောင်"]},
    {"name": "Kalewa", "state": "Sagaing", "lat": 23.20, "lon": 94.30, "aliases": ["kalewa", "ကလေးဝ"]},
    {"name": "Mawlaik", "state": "Sagaing", "lat": 23.64, "lon": 94.41, "aliases": ["mawlaik", "မော်လိုက်"]},
    {"name": "Homalin", "state": "Sagaing", "lat": 24.87, "lon": 94.91, "aliases": ["homalin", "ဟုမ္မလင်း"]},
    {"name": "Phaungbyin", "state": "Sagaing", "lat": 24.26, "lon": 94.82, "aliases": ["phaungbyin", "paungbyin", "ဖောင်းပြင်"]},

    # Magway Region
    {"name": "Gangaw", "state": "Magway", "lat": 22.16, "lon": 94.13, "aliases": ["gangaw", "ဂန့်ဂေါ"]},
    {"name": "Tilin", "state": "Magway", "lat": 21.69, "lon": 94.10, "aliases": ["tilin", "htilin", "ထီးလင်း"]},
    {"name": "Saw", "state": "Magway", "lat": 21.15, "lon": 94.16, "aliases": ["saw township", "ဆော"]},
    {"name": "Pauk", "state": "Magway", "lat": 21.45, "lon": 94.47, "aliases": ["pauk", "ပေါက်"]},
    {"name": "Myaing", "state": "Magway", "lat": 21.61, "lon": 94.85, "aliases": ["myaing", "မြိုင်"]},
    {"name": "Yesagyo", "state": "Magway", "lat": 21.63, "lon": 95.24, "aliases": ["yesagyo", "ရေစကြို"]},
    {"name": "Pakokku", "state": "Magway", "lat": 21.33, "lon": 95.08, "aliases": ["pakokku", "ပခုက္ကူ"]},
    {"name": "Seikphyu", "state": "Magway", "lat": 20.90, "lon": 94.77, "aliases": ["seikphyu", "ဆိပ်ဖြူ"]},
    {"name": "Mindon", "state": "Magway", "lat": 19.35, "lon": 94.80, "aliases": ["mindon", "မင်းတုန်း"]},
    {"name": "Natmauk", "state": "Magway", "lat": 20.35, "lon": 95.40, "aliases": ["natmauk", "နတ်မောက်"]},
    {"name": "Minbu", "state": "Magway", "lat": 20.18, "lon": 94.88, "aliases": ["minbu", "မင်းဘူး"]},
    {"name": "Salin", "state": "Magway", "lat": 20.58, "lon": 94.65, "aliases": ["salin", "စလင်း"]},
    {"name": "Pwintbyu", "state": "Magway", "lat": 20.37, "lon": 94.67, "aliases": ["pwintbyu", "ပွင့်ဖြူ"]},
    {"name": "Thayet", "state": "Magway", "lat": 19.32, "lon": 95.18, "aliases": ["thayet", "thayetmyo", "သရက်"]},
    {"name": "Ngape", "state": "Magway", "lat": 20.08, "lon": 94.45, "aliases": ["ngape", "ငဖဲ"]},

    # Mandalay Region
    {"name": "Mogok", "state": "Mandalay", "lat": 22.92, "lon": 96.51, "aliases": ["mogok", "မိုးကုတ်"]},
    {"name": "Singu", "state": "Mandalay", "lat": 22.55, "lon": 95.99, "aliases": ["singu", "စဉ့်ကူး"]},
    {"name": "Madaya", "state": "Mandalay", "lat": 22.21, "lon": 96.11, "aliases": ["madaya", "မတ္တရာ"]},
    {"name": "Pyin Oo Lwin", "state": "Mandalay", "lat": 22.03, "lon": 96.46, "aliases": ["pyin oo lwin", "maymyo", "ပြင်ဦးလွင်"]},
    {"name": "Thabeikkyin", "state": "Mandalay", "lat": 22.88, "lon": 95.98, "aliases": ["thabeikkyin", "သပိတ်ကျင်း"]},
    {"name": "Myingyan", "state": "Mandalay", "lat": 21.46, "lon": 95.39, "aliases": ["myingyan", "မြင်းခြံ"]},
    {"name": "Natogyi", "state": "Mandalay", "lat": 21.42, "lon": 95.65, "aliases": ["natogyi", "နွားထိုးကြီး"]},
    {"name": "Taungtha", "state": "Mandalay", "lat": 21.28, "lon": 95.44, "aliases": ["taungtha", "တောင်သာ"]},
    {"name": "Meiktila", "state": "Mandalay", "lat": 20.88, "lon": 95.86, "aliases": ["meiktila", "မိတ္ထီလာ"]},
    {"name": "Kyaukse", "state": "Mandalay", "lat": 21.61, "lon": 96.13, "aliases": ["kyaukse", "ကျောက်ဆည်"]},
    {"name": "Nyaung-U", "state": "Mandalay", "lat": 21.20, "lon": 94.91, "aliases": ["nyaung-u", "nyaung u", "bagan", "ညောင်ဦး"]},
    {"name": "Pyawbwe", "state": "Mandalay", "lat": 20.59, "lon": 96.05, "aliases": ["pyawbwe", "ပျော်ဘွယ်"]},
    {"name": "Yamethin", "state": "Mandalay", "lat": 20.43, "lon": 96.14, "aliases": ["yamethin", "ရမည်းသင်း"]},
    {"name": "Kyaukpadaung", "state": "Mandalay", "lat": 20.84, "lon": 95.13, "aliases": ["kyaukpadaung", "ကျောက်ပန်းတောင်း"]},

    # Shan State
    {"name": "Lashio", "state": "Shan", "lat": 22.94, "lon": 97.75, "aliases": ["lashio", "လားရှိုး"]},
    {"name": "Muse", "state": "Shan", "lat": 23.99, "lon": 97.90, "aliases": ["muse", "မူဆယ်"]},
    {"name": "Kutkai", "state": "Shan", "lat": 23.45, "lon": 97.94, "aliases": ["kutkai", "ကွတ်ခိုင်"]},
    {"name": "Hsenwi", "state": "Shan", "lat": 23.30, "lon": 97.97, "aliases": ["hsenwi", "theinni", "သိန္နီ"]},
    {"name": "Kyaukme", "state": "Shan", "lat": 22.54, "lon": 97.03, "aliases": ["kyaukme", "ကျောက်မဲ"]},
    {"name": "Hsipaw", "state": "Shan", "lat": 22.62, "lon": 97.30, "aliases": ["hsipaw", "သီပေါ"]},
    {"name": "Nawnghkio", "state": "Shan", "lat": 22.33, "lon": 96.80, "aliases": ["nawnghkio", "naungcho", "နောင်ချို"]},
    {"name": "Laukkai", "state": "Shan", "lat": 23.69, "lon": 98.76, "aliases": ["laukkai", "laukkaing", "kokang", "လောက်ကိုင်"]},
    {"name": "Namhkam", "state": "Shan", "lat": 23.83, "lon": 97.68, "aliases": ["namhkam", "နမ့်ခမ်း"]},
    {"name": "Manton", "state": "Shan", "lat": 23.24, "lon": 97.12, "aliases": ["manton", "မန်တုံ"]},
    {"name": "Namtu", "state": "Shan", "lat": 23.09, "lon": 97.40, "aliases": ["namtu", "နမ္မတူ"]},
    {"name": "Taunggyi", "state": "Shan", "lat": 20.78, "lon": 97.04, "aliases": ["taunggyi", "တောင်ကြီး"]},
    {"name": "Hsihseng", "state": "Shan", "lat": 20.15, "lon": 97.25, "aliases": ["hsihseng", "hsiseng", "ဆီဆိုင်"]},
    {"name": "Pekon", "state": "Shan", "lat": 19.87, "lon": 97.00, "aliases": ["pekon", "ဖယ်ခုံ"]},
    {"name": "Pinlaung", "state": "Shan", "lat": 20.12, "lon": 96.79, "aliases": ["pinlaung", "ပင်လောင်း"]},
    {"name": "Mongmit", "state": "Shan", "lat": 23.12, "lon": 96.68, "aliases": ["mongmit", "momeik", "မိုးမိတ်"]},
    {"name": "Tachileik", "state": "Shan", "lat": 20.45, "lon": 99.88, "aliases": ["tachileik", "တာချီလိတ်"]},
    {"name": "Namhsan", "state": "Shan", "lat": 22.97, "lon": 97.17, "aliases": ["namhsan", "နမ့်ဆန်"]},
    {"name": "Tangyan", "state": "Shan", "lat": 22.49, "lon": 98.40, "aliases": ["tangyan", "တန့်ယန်း"]},
    {"name": "Kengtung", "state": "Shan", "lat": 21.29, "lon": 99.61, "aliases": ["kengtung", "kyaingtong", "ကျိုင်းတုံ"]},
    {"name": "Loilem", "state": "Shan", "lat": 20.92, "lon": 97.56, "aliases": ["loilem", "လွိုင်လင်"]},

    # Rakhine State
    {"name": "Sittwe", "state": "Rakhine", "lat": 20.15, "lon": 92.90, "aliases": ["sittwe", "akyab", "စစ်တွေ"]},
    {"name": "Maungdaw", "state": "Rakhine", "lat": 20.82, "lon": 92.37, "aliases": ["maungdaw", "မောင်တော"]},
    {"name": "Buthidaung", "state": "Rakhine", "lat": 20.87, "lon": 92.53, "aliases": ["buthidaung", "ဘူးသီးတောင်"]},
    {"name": "Rathedaung", "state": "Rakhine", "lat": 20.49, "lon": 92.75, "aliases": ["rathedaung", "ရသေ့တောင်"]},
    {"name": "Ponnagyun", "state": "Rakhine", "lat": 20.34, "lon": 93.01, "aliases": ["ponnagyun", "ပုဏ္ဏားကျွန်း"]},
    {"name": "Kyauktaw", "state": "Rakhine", "lat": 20.84, "lon": 92.97, "aliases": ["kyauktaw", "ကျောက်တော်"]},
    {"name": "Mrauk-U", "state": "Rakhine", "lat": 20.60, "lon": 93.19, "aliases": ["mrauk-u", "mrauk u", "မြောက်ဦး"]},
    {"name": "Minbya", "state": "Rakhine", "lat": 20.36, "lon": 93.27, "aliases": ["minbya", "မင်းပြား"]},
    {"name": "Myebon", "state": "Rakhine", "lat": 20.05, "lon": 93.37, "aliases": ["myebon", "မြေပုံ"]},
    {"name": "Ann", "state": "Rakhine", "lat": 19.78, "lon": 94.03, "aliases": ["ann township", "အမ်း"]},
    {"name": "Kyaukphyu", "state": "Rakhine", "lat": 19.43, "lon": 93.55, "aliases": ["kyaukphyu", "kyaukpyu", "ကျောက်ဖြူ"]},
    {"name": "Thandwe", "state": "Rakhine", "lat": 18.47, "lon": 94.37, "aliases": ["thandwe", "ngapali", "သံတွဲ"]},
    {"name": "Gwa", "state": "Rakhine", "lat": 17.59, "lon": 94.58, "aliases": ["gwa township", "ဂွ"]},
    {"name": "Taungup", "state": "Rakhine", "lat": 18.85, "lon": 94.24, "aliases": ["taungup", "toungup", "တောင်ကုတ်"]},
    {"name": "Ramree", "state": "Rakhine", "lat": 19.09, "lon": 93.87, "aliases": ["ramree", "yanbye", "ရမ်းဗြဲ"]},
    {"name": "Pauktaw", "state": "Rakhine", "lat": 20.19, "lon": 93.19, "aliases": ["pauktaw", "ပေါက်တော"]},
    {"name": "Manaung", "state": "Rakhine", "lat": 18.85, "lon": 93.72, "aliases": ["manaung", "မာန်အောင်"]},

    # Kachin State
    {"name": "Myitkyina", "state": "Kachin", "lat": 25.38, "lon": 97.40, "aliases": ["myitkyina", "မြစ်ကြီးနား"]},
    {"name": "Bhamo", "state": "Kachin", "lat": 24.25, "lon": 97.23, "aliases": ["bhamo", "banmaw", "ဗန်းမော်"]},
    {"name": "Mansi", "state": "Kachin", "lat": 24.13, "lon": 97.31, "aliases": ["mansi", "မန်စီ"]},
    {"name": "Momauk", "state": "Kachin", "lat": 24.27, "lon": 97.43, "aliases": ["momauk", "မိုးမောက်"]},
    {"name": "Laiza", "state": "Kachin", "lat": 24.76, "lon": 97.56, "aliases": ["laiza", "လိုင်ဇာ"]},
    {"name": "Hpakant", "state": "Kachin", "lat": 25.61, "lon": 96.31, "aliases": ["hpakant", "phakant", "ဖားကန့်"]},
    {"name": "Waingmaw", "state": "Kachin", "lat": 25.35, "lon": 97.43, "aliases": ["waingmaw", "ဝိုင်းမော်"]},
    {"name": "Shwegu", "state": "Kachin", "lat": 24.22, "lon": 96.80, "aliases": ["shwegu", "ရွှေကူ"]},
    {"name": "Sumprabum", "state": "Kachin", "lat": 26.55, "lon": 97.57, "aliases": ["sumprabum", "ဆွမ်ပရာဘွမ်"]},
    {"name": "Chipwi", "state": "Kachin", "lat": 25.88, "lon": 98.13, "aliases": ["chipwi", "chibwe", "ချီဖွေ"]},
    {"name": "Kanpiketi", "state": "Kachin", "lat": 25.43, "lon": 98.13, "aliases": ["kanpiketi", "pangwa", "ပန်ဝါ"]},
    {"name": "Tanai", "state": "Kachin", "lat": 26.35, "lon": 96.71, "aliases": ["tanai", "danaing", "တနိုင်း"]},
    {"name": "Mohnyin", "state": "Kachin", "lat": 24.78, "lon": 96.37, "aliases": ["mohnyin", "မိုးညှင်း"]},
    {"name": "Mogaung", "state": "Kachin", "lat": 25.30, "lon": 96.94, "aliases": ["mogaung", "မိုးကောင်း"]},
    {"name": "Putao", "state": "Kachin", "lat": 27.33, "lon": 97.43, "aliases": ["putao", "ပူတာအို"]},

    # Kayah (Karenni) State
    {"name": "Loikaw", "state": "Kayah", "lat": 19.67, "lon": 97.21, "aliases": ["loikaw", "လွိုင်ကော်"]},
    {"name": "Demoso", "state": "Kayah", "lat": 19.54, "lon": 97.16, "aliases": ["demoso", "ဒီးမော့ဆို"]},
    {"name": "Hpruso", "state": "Kayah", "lat": 19.41, "lon": 97.13, "aliases": ["hpruso", "phruso", "ဖရူဆို"]},
    {"name": "Bawlakhe", "state": "Kayah", "lat": 19.17, "lon": 97.34, "aliases": ["bawlakhe", "ဘောလခဲ"]},
    {"name": "Mese", "state": "Kayah", "lat": 18.67, "lon": 97.62, "aliases": ["mese", "မယ်စဲ့"]},
    {"name": "Shadaw", "state": "Kayah", "lat": 19.64, "lon": 97.52, "aliases": ["shadaw", "ရှားတော"]},

    # Kayin (Karen) State
    {"name": "Myawaddy", "state": "Kayin", "lat": 16.69, "lon": 98.51, "aliases": ["myawaddy", "မြဝတီ"]},
    {"name": "Kawkareik", "state": "Kayin", "lat": 16.56, "lon": 98.24, "aliases": ["kawkareik", "ကော့ကရိတ်"]},
    {"name": "Kyainseikgyi", "state": "Kayin", "lat": 16.05, "lon": 98.13, "aliases": ["kyainseikgyi", "ကြာအင်းဆိပ်ကြီး"]},
    {"name": "Papun", "state": "Kayin", "lat": 18.06, "lon": 97.45, "aliases": ["papun", "mutraw", "hpa-pun", "ဖာပွန်"]},
    {"name": "Hpa-An", "state": "Kayin", "lat": 16.89, "lon": 97.63, "aliases": ["hpa-an", "pa-an", "ဘားအံ"]},
    {"name": "Lay Kay Kaw", "state": "Kayin", "lat": 16.58, "lon": 98.50, "aliases": ["lay kay kaw", "လေးကေ့ကော်"]},
    {"name": "Hlaingbwe", "state": "Kayin", "lat": 17.13, "lon": 97.82, "aliases": ["hlaingbwe", "လှိုင်းဘွဲ့"]},
    {"name": "Thandaunggyi", "state": "Kayin", "lat": 19.07, "lon": 96.67, "aliases": ["thandaunggyi", "သံတောင်ကြီး"]},

    # Chin State
    {"name": "Mindat", "state": "Chin", "lat": 21.37, "lon": 93.98, "aliases": ["mindat", "မင်းတပ်"]},
    {"name": "Kanpetlet", "state": "Chin", "lat": 21.20, "lon": 94.04, "aliases": ["kanpetlet", "ကန်ပက်လက်"]},
    {"name": "Matupi", "state": "Chin", "lat": 21.60, "lon": 93.44, "aliases": ["matupi", "မတူပီ"]},
    {"name": "Hakha", "state": "Chin", "lat": 22.64, "lon": 93.61, "aliases": ["hakha", "ဟားခါး"]},
    {"name": "Falam", "state": "Chin", "lat": 22.91, "lon": 93.68, "aliases": ["falam", "ဖလမ်း"]},
    {"name": "Tedim", "state": "Chin", "lat": 23.37, "lon": 93.66, "aliases": ["tedim", "tiddim", "တီးတိန်"]},
    {"name": "Paletwa", "state": "Chin", "lat": 21.30, "lon": 92.85, "aliases": ["paletwa", "ပလက်ဝ"]},
    {"name": "Thantlang", "state": "Chin", "lat": 22.70, "lon": 93.43, "aliases": ["thantlang", "ထန်တလန်"]},

    # Mon, Bago, Tanintharyi, Ayeyarwady, Yangon, Naypyidaw
    {"name": "Kyaikmaraw", "state": "Mon", "lat": 16.37, "lon": 97.73, "aliases": ["kyaikmaraw", "ကျိုက်မရော"]},
    {"name": "Ye", "state": "Mon", "lat": 15.25, "lon": 97.86, "aliases": ["ye township", "ရေးမြို့"]},
    {"name": "Thaton", "state": "Mon", "lat": 16.92, "lon": 97.37, "aliases": ["thaton", "သထုံ"]},
    {"name": "Mawlamyine", "state": "Mon", "lat": 16.49, "lon": 97.63, "aliases": ["mawlamyine", "moulmein", "မော်လမြိုင်"]},
    {"name": "Kyaikto", "state": "Mon", "lat": 17.31, "lon": 97.01, "aliases": ["kyaikto", "ကျိုက်ထို"]},
    {"name": "Bilin", "state": "Mon", "lat": 17.22, "lon": 97.23, "aliases": ["bilin", "ဘီးလင်း"]},
    {"name": "Thanbyuzayat", "state": "Mon", "lat": 15.97, "lon": 97.73, "aliases": ["thanbyuzayat", "သံဖြူဇရပ်"]},
    {"name": "Kyaukkyi", "state": "Bago", "lat": 18.33, "lon": 96.76, "aliases": ["kyaukkyi", "ကျောက်ကြီး"]},
    {"name": "Nyaunglebin", "state": "Bago", "lat": 17.95, "lon": 96.72, "aliases": ["nyaunglebin", "ညောင်လေးပင်"]},
    {"name": "Shwegyin", "state": "Bago", "lat": 17.92, "lon": 96.88, "aliases": ["shwegyin", "ရွှေကျင်"]},
    {"name": "Taungoo", "state": "Bago", "lat": 18.94, "lon": 96.43, "aliases": ["taungoo", "toungoo", "တောင်ငူ"]},
    {"name": "Pyay", "state": "Bago", "lat": 18.82, "lon": 95.22, "aliases": ["pyay", "prome", "ပြည်"]},
    {"name": "Phyu", "state": "Bago", "lat": 18.48, "lon": 96.44, "aliases": ["phyu", "ဖြူး"]},
    {"name": "Kyauktaga", "state": "Bago", "lat": 18.16, "lon": 96.61, "aliases": ["kyauktaga", "ကျောက်တံခါး"]},
    {"name": "Dawei", "state": "Tanintharyi", "lat": 14.08, "lon": 98.19, "aliases": ["dawei", "tavoy", "ထားဝယ်"]},
    {"name": "Myeik", "state": "Tanintharyi", "lat": 12.44, "lon": 98.60, "aliases": ["myeik", "mergui", "မြိတ်"]},
    {"name": "Thayetchaung", "state": "Tanintharyi", "lat": 13.86, "lon": 98.25, "aliases": ["thayetchaung", "သရက်ချောင်း"]},
    {"name": "Palaw", "state": "Tanintharyi", "lat": 12.97, "lon": 98.64, "aliases": ["palaw", "ပုလော"]},
    {"name": "Tanintharyi Town", "state": "Tanintharyi", "lat": 12.09, "lon": 99.01, "aliases": ["tanintharyi township"]},
    {"name": "Kawthaung", "state": "Tanintharyi", "lat": 9.98, "lon": 98.55, "aliases": ["kawthaung", "ကော့သောင်း"]},
    {"name": "Yebyu", "state": "Tanintharyi", "lat": 14.23, "lon": 98.20, "aliases": ["yebyu", "ရေဖြူ"]},
    {"name": "Pathein", "state": "Ayeyarwady", "lat": 16.78, "lon": 94.73, "aliases": ["pathein", "bassein", "ပုသိမ်"]},
    {"name": "Yangon", "state": "Yangon", "lat": 16.84, "lon": 96.17, "aliases": ["yangon", "rangoon", "mingaladon", "ရန်ကုန်"]},
    {"name": "Naypyidaw", "state": "Naypyidaw", "lat": 19.76, "lon": 96.07, "aliases": ["naypyidaw", "nay pyi taw", "pyinmana", "နေပြည်တော်"]},
]

# Key Junta Airbases & Regional Military Commands (for tactical overlay)
MILITARY_INSTALLATIONS: list[dict[str, Any]] = [
    {"name": "Tada-U Air Base", "type": "airbase", "state": "Mandalay", "lat": 21.74, "lon": 95.98, "notes": "Primary MiG-29 / Yak-130 / K-8 strike hub for Upper Myanmar & Sagaing"},
    {"name": "Meiktila Air Base (Shante)", "type": "airbase", "state": "Mandalay", "lat": 20.94, "lon": 95.91, "notes": "Air Force Training & Helicopter / Attack Wing"},
    {"name": "Magway Air Base", "type": "airbase", "state": "Magway", "lat": 20.16, "lon": 94.94, "notes": "JF-17 / K-8 / attack wing covering Magway, Chin, Rakhine"},
    {"name": "Naypyidaw Air Base (Ela)", "type": "airbase", "state": "Naypyidaw", "lat": 19.62, "lon": 96.20, "notes": "Capital Air Defense & Transport Wing"},
    {"name": "Taungoo Air Base", "type": "airbase", "state": "Bago", "lat": 19.03, "lon": 96.40, "notes": "Attack wing covering Karenni, Kayin, and Eastern Bago"},
    {"name": "Namsang Air Base", "type": "airbase", "state": "Shan", "lat": 20.89, "lon": 97.74, "notes": "Central/Southern Shan & Karenni air operations"},
    {"name": "Myitkyina Air Base (Nampong)", "type": "airbase", "state": "Kachin", "lat": 25.32, "lon": 97.30, "notes": "Northern Kachin air & helicopter operations"},
    {"name": "Mingaladon Air Base", "type": "airbase", "state": "Yangon", "lat": 16.91, "lon": 96.13, "notes": "Y-8 / Y-12 transport & air logistics hub"},
    {"name": "Pathein Air Base", "type": "airbase", "state": "Ayeyarwady", "lat": 16.82, "lon": 94.78, "notes": "Southwestern / Rakhine coastal support base"},
    {"name": "Hmawbi Air Base", "type": "airbase", "state": "Yangon", "lat": 17.12, "lon": 96.07, "notes": "Helicopter & forward attack base"},
    {"name": "North Western Command (NWC)", "type": "command_hq", "state": "Sagaing", "lat": 22.13, "lon": 95.16, "notes": "Monywa HQ overseeing Sagaing, Magway north, Chin"},
    {"name": "Central Command", "type": "command_hq", "state": "Mandalay", "lat": 21.99, "lon": 96.09, "notes": "Mandalay Palace HQ"},
    {"name": "Eastern Command", "type": "command_hq", "state": "Shan", "lat": 20.78, "lon": 97.05, "notes": "Taunggyi HQ overseeing Southern Shan & Kayah"},
    {"name": "Southeastern Command", "type": "command_hq", "state": "Mon", "lat": 16.47, "lon": 97.65, "notes": "Mawlamyine HQ overseeing Mon & Kayin"},
    {"name": "Northern Command", "type": "command_hq", "state": "Kachin", "lat": 25.39, "lon": 97.39, "notes": "Myitkyina HQ overseeing Kachin State"},
    {"name": "Western Command (Ann)", "type": "command_hq", "state": "Rakhine", "lat": 19.79, "lon": 94.03, "notes": "Ann HQ overseeing Rakhine & Chin south"},
    {"name": "Northeastern Command (Lashio)", "type": "command_hq", "state": "Shan", "lat": 22.95, "lon": 97.76, "notes": "Northern Shan regional military command"},
    {"name": "Southern Command (Taungoo)", "type": "command_hq", "state": "Bago", "lat": 18.95, "lon": 96.44, "notes": "Bago & Karenni southern corridor command"},
    {"name": "Coastal Region Command (Myeik)", "type": "command_hq", "state": "Tanintharyi", "lat": 12.44, "lon": 98.61, "notes": "Tanintharyi coastal & Andaman naval support"},
    {"name": "Myeik Air Base", "type": "airbase", "state": "Tanintharyi", "lat": 12.44, "lon": 98.62, "notes": "Southern maritime & Tanintharyi air support"},
    {"name": "Mawlamyine Air Base", "type": "airbase", "state": "Mon", "lat": 16.44, "lon": 97.66, "notes": "Mon & Kayin tactical helicopter/strike staging"},
]

# Predefined high-priority Watch Zones (can be seeded into world_intel_mcp AOIStore)
DEFAULT_WATCH_ZONES: list[dict[str, Any]] = [
    {"name": "mmr-sagaing-dry-zone", "label": "Sagaing Dry Zone (Pale-Monywa-Depayin)", "lat": 22.35, "lon": 95.20, "radius_km": 95.0},
    {"name": "mmr-rakhine-corridor", "label": "Northern & Central Rakhine", "lat": 20.35, "lon": 93.05, "radius_km": 110.0},
    {"name": "mmr-northern-shan", "label": "Northern Shan (Lashio-Kyaukme-Muse)", "lat": 23.15, "lon": 97.55, "radius_km": 110.0},
    {"name": "mmr-karenni-kayah", "label": "Karenni / Loikaw-Demoso", "lat": 19.55, "lon": 97.20, "radius_km": 75.0},
    {"name": "mmr-myawaddy-kawkareik", "label": "Myawaddy-Kawkareik Asia Hwy", "lat": 16.62, "lon": 98.35, "radius_km": 60.0},
    {"name": "mmr-chin-mindat-hakha", "label": "Chin Hills (Mindat-Hakha)", "lat": 22.00, "lon": 93.75, "radius_km": 90.0},
]

# Precompile ASCII word-boundary patterns for fast, accurate geolocation
_COMPILED_TOWNSHIPS: list[tuple[dict[str, Any], list[re.Pattern[str] | str]]] = []
for _t in TOWNSHIPS:
    patterns: list[re.Pattern[str] | str] = []
    for _alias in _t["aliases"]:
        if _alias.isascii():
            patterns.append(re.compile(rf"\b{re.escape(_alias)}\b", re.IGNORECASE))
        else:
            patterns.append(_alias)
    _COMPILED_TOWNSHIPS.append((_t, patterns))

_COMPILED_STATES: list[tuple[str, dict[str, Any], list[re.Pattern[str] | str]]] = []
for _sname, _sinfo in STATES_REGIONS.items():
    patterns = []
    for _alias in _sinfo["aliases"]:
        if _alias.isascii():
            patterns.append(re.compile(rf"\b{re.escape(_alias)}\b", re.IGNORECASE))
        else:
            patterns.append(_alias)
    _COMPILED_STATES.append((_sname, _sinfo, patterns))


def is_in_myanmar_bbox(lat: float | None, lon: float | None) -> bool:
    """Return True if coordinates fall within Myanmar's geographic bounding box."""
    if lat is None or lon is None:
        return False
    try:
        lat_f = float(lat)
        lon_f = float(lon)
    except (TypeError, ValueError):
        return False
    return MYANMAR_BBOX[0] <= lat_f <= MYANMAR_BBOX[2] and MYANMAR_BBOX[1] <= lon_f <= MYANMAR_BBOX[3]


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle distance between two points in km."""
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(dlon / 2) ** 2
    )
    return 6371.0 * 2 * math.asin(math.sqrt(min(1.0, a)))


def nearest_township(lat: float, lon: float) -> dict[str, Any] | None:
    """Return the nearest known Myanmar township and distance in km."""
    best = None
    best_dist = 1e9
    for t in TOWNSHIPS:
        d = haversine_km(lat, lon, t["lat"], t["lon"])
        if d < best_dist:
            best_dist = d
            best = {**t, "distance_km": round(d, 1)}
    return best


def geolocate_text(text: str) -> dict[str, Any] | None:
    """Extract Myanmar township or state/region coordinates from English or Burmese text.

    Prefers specific township matches over broad state/region centroids.
    """
    if not text:
        return None

    for township, patterns in _COMPILED_TOWNSHIPS:
        for pat in patterns:
            matched = pat.search(text) if isinstance(pat, re.Pattern) else (pat in text)
            if matched:
                return {
                    "location": township["name"],
                    "state": township["state"],
                    "lat": township["lat"],
                    "lon": township["lon"],
                    "precision": "township",
                }

    for state_name, state_info, patterns in _COMPILED_STATES:
        for pat in patterns:
            matched = pat.search(text) if isinstance(pat, re.Pattern) else (pat in text)
            if matched:
                return {
                    "location": f"{state_name} Region/State",
                    "state": state_name,
                    "lat": state_info["lat"],
                    "lon": state_info["lon"],
                    "precision": "state",
                }

    return None
