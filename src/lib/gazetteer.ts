import type { GeoLocation, MilitaryInstallation, WatchZone } from '../types.ts';

export const MYANMAR_BBOX = {
  minLat: 9.5,
  minLon: 92.0,
  maxLat: 28.6,
  maxLon: 101.3,
} as const;

export const MYANMAR_CENTER = { lat: 21.2, lng: 96.1 } as const;

export const STATES_REGIONS: Record<string, { lat: number; lon: number; aliases: string[] }> = {
  Sagaing: { lat: 22.8, lon: 95.3, aliases: ['sagaing', 'စစ်ကိုင်း'] },
  Magway: { lat: 20.4, lon: 94.75, aliases: ['magway', 'magwe', 'မကွေး'] },
  Mandalay: { lat: 21.65, lon: 96.05, aliases: ['mandalay', 'မန္တလေး'] },
  Shan: { lat: 22.0, lon: 97.8, aliases: ['shan state', 'northern shan', 'southern shan', 'eastern shan', 'ရှမ်း'] },
  Rakhine: { lat: 19.8, lon: 93.6, aliases: ['rakhine', 'arakan', 'ရခိုင်'] },
  Kachin: { lat: 25.5, lon: 97.4, aliases: ['kachin', 'ကချင်'] },
  Kayah: { lat: 19.65, lon: 97.25, aliases: ['kayah', 'karenni', 'ကယား', 'ကရင်နီ'] },
  Kayin: { lat: 16.9, lon: 97.8, aliases: ['kayin', 'karen state', 'ကရင်'] },
  Chin: { lat: 22.3, lon: 93.6, aliases: ['chin state', 'chin hills', 'ချင်း'] },
  Mon: { lat: 16.25, lon: 97.65, aliases: ['mon state', 'မွန်'] },
  Tanintharyi: { lat: 12.6, lon: 98.8, aliases: ['tanintharyi', 'tenasserim', 'တနင်္သာရီ'] },
  Bago: { lat: 17.9, lon: 96.3, aliases: ['bago', 'pegu', 'ပဲခူး'] },
  Ayeyarwady: { lat: 16.8, lon: 95.1, aliases: ['ayeyarwady', 'irrawaddy region', 'ဧရာဝတီ'] },
  Yangon: { lat: 16.84, lon: 96.17, aliases: ['yangon', 'rangoon', 'ရန်ကုန်'] },
  Naypyidaw: { lat: 19.76, lon: 96.07, aliases: ['naypyidaw', 'nay pyi taw', 'နေပြည်တော်'] },
};

export interface TownshipEntry {
  name: string;
  state: string;
  lat: number;
  lon: number;
  aliases: string[];
}

export const TOWNSHIPS: TownshipEntry[] = [
  // Sagaing
  { name: 'Pale', state: 'Sagaing', lat: 21.93, lon: 94.88, aliases: ['pale', 'ပုလဲ'] },
  { name: 'Yinmabin', state: 'Sagaing', lat: 22.08, lon: 94.9, aliases: ['yinmabin', 'ယင်းမာပင်'] },
  { name: 'Kani', state: 'Sagaing', lat: 22.43, lon: 94.85, aliases: ['kani', 'ကနီ'] },
  { name: 'Salingyi', state: 'Sagaing', lat: 21.97, lon: 95.08, aliases: ['salingyi', 'ဆားလင်းကြီး'] },
  { name: 'Monywa', state: 'Sagaing', lat: 22.11, lon: 95.14, aliases: ['monywa', 'မုံရွာ'] },
  { name: 'Chaung-U', state: 'Sagaing', lat: 21.96, lon: 95.28, aliases: ['chaung-u', 'chaung u', 'ချောင်းဦး'] },
  { name: 'Ayadaw', state: 'Sagaing', lat: 22.29, lon: 95.44, aliases: ['ayadaw', 'အရာတော်'] },
  { name: 'Budalin', state: 'Sagaing', lat: 22.39, lon: 95.14, aliases: ['budalin', 'ဘုတလင်'] },
  { name: 'Depayin', state: 'Sagaing', lat: 22.69, lon: 95.32, aliases: ['depayin', 'tabayin', 'ဒီပဲယင်း'] },
  { name: 'Ye-U', state: 'Sagaing', lat: 22.77, lon: 95.43, aliases: ['ye-u', 'ye u', 'ရေဦး'] },
  { name: 'Khin-U', state: 'Sagaing', lat: 22.77, lon: 95.62, aliases: ['khin-u', 'khin u', 'ခင်ဦး'] },
  { name: 'Shwebo', state: 'Sagaing', lat: 22.57, lon: 95.7, aliases: ['shwebo', 'ရွှေဘို'] },
  { name: 'Wetlet', state: 'Sagaing', lat: 22.37, lon: 95.79, aliases: ['wetlet', 'ဝက်လက်'] },
  { name: 'Kanbalu', state: 'Sagaing', lat: 23.2, lon: 95.52, aliases: ['kanbalu', 'kantbalu', 'ကန့်ဘလူ'] },
  { name: 'Kawlin', state: 'Sagaing', lat: 23.79, lon: 95.68, aliases: ['kawlin', 'ကောလင်း'] },
  { name: 'Tigyaing', state: 'Sagaing', lat: 23.76, lon: 96.15, aliases: ['tigyaing', 'htigyaing', 'ထီးချိုင့်'] },
  { name: 'Katha', state: 'Sagaing', lat: 24.18, lon: 96.33, aliases: ['katha', 'ကသာ'] },
  { name: 'Indaw', state: 'Sagaing', lat: 24.22, lon: 96.14, aliases: ['indaw', 'အင်းတော်'] },
  { name: 'Kale', state: 'Sagaing', lat: 23.19, lon: 94.05, aliases: ['kalay', 'kale', 'kalemyo', 'ကလေး'] },
  { name: 'Tamu', state: 'Sagaing', lat: 24.22, lon: 94.31, aliases: ['tamu', 'တမူး'] },
  { name: 'Myinmu', state: 'Sagaing', lat: 21.93, lon: 95.58, aliases: ['myinmu', 'မြင်းမူ'] },
  { name: 'Myaung', state: 'Sagaing', lat: 21.84, lon: 95.42, aliases: ['myaung', 'မြောင်'] },
  // Magway
  { name: 'Gangaw', state: 'Magway', lat: 22.16, lon: 94.13, aliases: ['gangaw', 'ဂန့်ဂေါ'] },
  { name: 'Pauk', state: 'Magway', lat: 21.45, lon: 94.47, aliases: ['pauk', 'ပေါက်'] },
  { name: 'Myaing', state: 'Magway', lat: 21.61, lon: 94.85, aliases: ['myaing', 'မြိုင်'] },
  { name: 'Yesagyo', state: 'Magway', lat: 21.63, lon: 95.24, aliases: ['yesagyo', 'ရေစကြို'] },
  { name: 'Pakokku', state: 'Magway', lat: 21.33, lon: 95.08, aliases: ['pakokku', 'ပခုက္ကူ'] },
  { name: 'Minbu', state: 'Magway', lat: 20.18, lon: 94.88, aliases: ['minbu', 'မင်းဘူး'] },
  { name: 'Salin', state: 'Magway', lat: 20.58, lon: 94.65, aliases: ['salin', 'စလင်း'] },
  { name: 'Ngape', state: 'Magway', lat: 20.08, lon: 94.45, aliases: ['ngape', 'ငဖဲ'] },
  // Mandalay
  { name: 'Mogok', state: 'Mandalay', lat: 22.92, lon: 96.51, aliases: ['mogok', 'မိုးကုတ်'] },
  { name: 'Singu', state: 'Mandalay', lat: 22.55, lon: 95.99, aliases: ['singu', 'စဉ့်ကူး'] },
  { name: 'Madaya', state: 'Mandalay', lat: 22.21, lon: 96.11, aliases: ['madaya', 'မတ္တရာ'] },
  { name: 'Pyin Oo Lwin', state: 'Mandalay', lat: 22.03, lon: 96.46, aliases: ['pyin oo lwin', 'maymyo', 'ပြင်ဦးလွင်'] },
  { name: 'Thabeikkyin', state: 'Mandalay', lat: 22.88, lon: 95.98, aliases: ['thabeikkyin', 'သပိတ်ကျင်း'] },
  { name: 'Myingyan', state: 'Mandalay', lat: 21.46, lon: 95.39, aliases: ['myingyan', 'မြင်းခြံ'] },
  { name: 'Natogyi', state: 'Mandalay', lat: 21.42, lon: 95.65, aliases: ['natogyi', 'နွားထိုးကြီး'] },
  { name: 'Meiktila', state: 'Mandalay', lat: 20.88, lon: 95.86, aliases: ['meiktila', 'မိတ္ထီလာ'] },
  // Shan
  { name: 'Lashio', state: 'Shan', lat: 22.94, lon: 97.75, aliases: ['lashio', 'လားရှိုး'] },
  { name: 'Muse', state: 'Shan', lat: 23.99, lon: 97.9, aliases: ['muse', 'မူဆယ်'] },
  { name: 'Kutkai', state: 'Shan', lat: 23.45, lon: 97.94, aliases: ['kutkai', 'ကွတ်ခိုင်'] },
  { name: 'Kyaukme', state: 'Shan', lat: 22.54, lon: 97.03, aliases: ['kyaukme', 'ကျောက်မဲ'] },
  { name: 'Hsipaw', state: 'Shan', lat: 22.62, lon: 97.3, aliases: ['hsipaw', 'သီပေါ'] },
  { name: 'Nawnghkio', state: 'Shan', lat: 22.33, lon: 96.8, aliases: ['nawnghkio', 'naungcho', 'နောင်ချို'] },
  { name: 'Laukkai', state: 'Shan', lat: 23.69, lon: 98.76, aliases: ['laukkai', 'laukkaing', 'kokang', 'လောက်ကိုင်'] },
  { name: 'Taunggyi', state: 'Shan', lat: 20.78, lon: 97.04, aliases: ['taunggyi', 'တောင်ကြီး'] },
  { name: 'Hsihseng', state: 'Shan', lat: 20.15, lon: 97.25, aliases: ['hsihseng', 'hsiseng', 'ဆီဆိုင်'] },
  { name: 'Pekon', state: 'Shan', lat: 19.87, lon: 97.0, aliases: ['pekon', 'ဖယ်ခုံ'] },
  { name: 'Tachileik', state: 'Shan', lat: 20.45, lon: 99.88, aliases: ['tachileik', 'mae sai', 'တာချီလိတ်'] },
  // Rakhine
  { name: 'Sittwe', state: 'Rakhine', lat: 20.15, lon: 92.9, aliases: ['sittwe', 'akyab', 'စစ်တွေ'] },
  { name: 'Maungdaw', state: 'Rakhine', lat: 20.82, lon: 92.37, aliases: ['maungdaw', 'မောင်တော'] },
  { name: 'Buthidaung', state: 'Rakhine', lat: 20.87, lon: 92.53, aliases: ['buthidaung', 'ဘူးသီးတောင်'] },
  { name: 'Rathedaung', state: 'Rakhine', lat: 20.49, lon: 92.75, aliases: ['rathedaung', 'ရသေ့တောင်'] },
  { name: 'Kyauktaw', state: 'Rakhine', lat: 20.84, lon: 92.97, aliases: ['kyauktaw', 'ကျောက်တော်'] },
  { name: 'Mrauk-U', state: 'Rakhine', lat: 20.6, lon: 93.19, aliases: ['mrauk-u', 'mrauk u', 'မြောက်ဦး'] },
  { name: 'Minbya', state: 'Rakhine', lat: 20.36, lon: 93.27, aliases: ['minbya', 'မင်းပြား'] },
  { name: 'Ann', state: 'Rakhine', lat: 19.78, lon: 94.03, aliases: ['ann township', 'အမ်း'] },
  { name: 'Kyaukphyu', state: 'Rakhine', lat: 19.43, lon: 93.55, aliases: ['kyaukphyu', 'kyaukpyu', 'ကျောက်ဖြူ'] },
  { name: 'Thandwe', state: 'Rakhine', lat: 18.47, lon: 94.37, aliases: ['thandwe', 'ngapali', 'သံတွဲ'] },
  { name: 'Gwa', state: 'Rakhine', lat: 17.59, lon: 94.58, aliases: ['gwa township', 'ဂွ'] },
  { name: 'Taungup', state: 'Rakhine', lat: 18.85, lon: 94.24, aliases: ['taungup', 'toungup', 'တောင်ကုတ်'] },
  // Kachin
  { name: 'Myitkyina', state: 'Kachin', lat: 25.38, lon: 97.4, aliases: ['myitkyina', 'မြစ်ကြီးနား'] },
  { name: 'Bhamo', state: 'Kachin', lat: 24.25, lon: 97.23, aliases: ['bhamo', 'banmaw', 'ဗန်းမော်'] },
  { name: 'Mansi', state: 'Kachin', lat: 24.13, lon: 97.31, aliases: ['mansi', 'မန်စီ'] },
  { name: 'Laiza', state: 'Kachin', lat: 24.76, lon: 97.56, aliases: ['laiza', 'လိုင်ဇာ'] },
  { name: 'Hpakant', state: 'Kachin', lat: 25.61, lon: 96.31, aliases: ['hpakant', 'phakant', 'ဖားကန့်'] },
  { name: 'Waingmaw', state: 'Kachin', lat: 25.35, lon: 97.43, aliases: ['waingmaw', 'ဝိုင်းမော်'] },
  { name: 'Chipwi', state: 'Kachin', lat: 25.88, lon: 98.13, aliases: ['chipwi', 'chibwe', 'ချီဖွေ'] },
  { name: 'Kanpiketi', state: 'Kachin', lat: 25.43, lon: 98.13, aliases: ['kanpiketi', 'pangwa', 'ပန်ဝါ'] },
  // Kayah / Kayin / Chin / Mon / Bago / Tanintharyi
  { name: 'Loikaw', state: 'Kayah', lat: 19.67, lon: 97.21, aliases: ['loikaw', 'လွိုင်ကော်'] },
  { name: 'Demoso', state: 'Kayah', lat: 19.54, lon: 97.16, aliases: ['demoso', 'ဒီးမော့ဆို'] },
  { name: 'Hpruso', state: 'Kayah', lat: 19.41, lon: 97.13, aliases: ['hpruso', 'phruso', 'ဖရူဆို'] },
  { name: 'Myawaddy', state: 'Kayin', lat: 16.69, lon: 98.51, aliases: ['myawaddy', 'mae sot', 'မြဝတီ'] },
  { name: 'Kawkareik', state: 'Kayin', lat: 16.56, lon: 98.24, aliases: ['kawkareik', 'ကော့ကရိတ်'] },
  { name: 'Papun', state: 'Kayin', lat: 18.06, lon: 97.45, aliases: ['papun', 'mutraw', 'hpa-pun', 'ဖာပွန်'] },
  { name: 'Hpa-An', state: 'Kayin', lat: 16.89, lon: 97.63, aliases: ['hpa-an', 'pa-an', 'ဘားအံ'] },
  { name: 'Mindat', state: 'Chin', lat: 21.37, lon: 93.98, aliases: ['mindat', 'မင်းတပ်'] },
  { name: 'Matupi', state: 'Chin', lat: 21.6, lon: 93.44, aliases: ['matupi', 'မတူပီ'] },
  { name: 'Hakha', state: 'Chin', lat: 22.64, lon: 93.61, aliases: ['hakha', 'ဟားခါး'] },
  { name: 'Falam', state: 'Chin', lat: 22.91, lon: 93.68, aliases: ['falam', 'ဖလမ်း'] },
  { name: 'Paletwa', state: 'Chin', lat: 21.3, lon: 92.85, aliases: ['paletwa', 'ပလက်ဝ'] },
  { name: 'Mawlamyine', state: 'Mon', lat: 16.49, lon: 97.63, aliases: ['mawlamyine', 'moulmein', 'မော်လမြိုင်'] },
  { name: 'Taungoo', state: 'Bago', lat: 18.94, lon: 96.43, aliases: ['taungoo', 'toungoo', 'တောင်ငူ'] },
  { name: 'Dawei', state: 'Tanintharyi', lat: 14.08, lon: 98.19, aliases: ['dawei', 'tavoy', 'ထားဝယ်'] },
  { name: 'Myeik', state: 'Tanintharyi', lat: 12.44, lon: 98.6, aliases: ['myeik', 'mergui', 'မြိတ်'] },
  { name: 'Yangon', state: 'Yangon', lat: 16.84, lon: 96.17, aliases: ['yangon', 'rangoon', 'mingaladon', 'ရန်ကုန်'] },
  { name: 'Naypyidaw', state: 'Naypyidaw', lat: 19.76, lon: 96.07, aliases: ['naypyidaw', 'nay pyi taw', 'pyinmana', 'နေပြည်တော်'] },
];

export const MILITARY_INSTALLATIONS: MilitaryInstallation[] = [
  { name: 'Tada-U Air Base', type: 'airbase', state: 'Mandalay', lat: 21.74, lon: 95.98, notes: 'Primary MiG-29 / Yak-130 / K-8 strike hub for Upper Myanmar & Sagaing' },
  { name: 'Meiktila Air Base (Shante)', type: 'airbase', state: 'Mandalay', lat: 20.94, lon: 95.91, notes: 'Air Force Training & Helicopter / Attack Wing' },
  { name: 'Magway Air Base', type: 'airbase', state: 'Magway', lat: 20.16, lon: 94.94, notes: 'JF-17 / K-8 wing covering Magway, Chin, and Rakhine' },
  { name: 'Naypyidaw Air Base (Ela)', type: 'airbase', state: 'Naypyidaw', lat: 19.62, lon: 96.2, notes: 'Capital Air Defense & Transport Wing' },
  { name: 'Taungoo Air Base', type: 'airbase', state: 'Bago', lat: 19.03, lon: 96.4, notes: 'Attack wing covering Karenni, Kayin, and Eastern Bago' },
  { name: 'Namsang Air Base', type: 'airbase', state: 'Shan', lat: 20.89, lon: 97.74, notes: 'Central/Southern Shan & Karenni air operations' },
  { name: 'Myitkyina Air Base (Nampong)', type: 'airbase', state: 'Kachin', lat: 25.32, lon: 97.3, notes: 'Northern Kachin air & helicopter operations' },
  { name: 'Mingaladon Air Base', type: 'airbase', state: 'Yangon', lat: 16.91, lon: 96.13, notes: 'Y-8 / Y-12 transport & air logistics hub' },
  { name: 'North Western Command (NWC)', type: 'command_hq', state: 'Sagaing', lat: 22.13, lon: 95.16, notes: 'Monywa HQ overseeing Sagaing, Magway north, and Chin' },
  { name: 'Western Command (Ann)', type: 'command_hq', state: 'Rakhine', lat: 19.79, lon: 94.03, notes: 'Ann HQ overseeing Rakhine & Chin south' },
  { name: 'Northeastern Command (Lashio)', type: 'command_hq', state: 'Shan', lat: 22.95, lon: 97.76, notes: 'Northern Shan regional military command' },
  { name: 'Southeastern Command', type: 'command_hq', state: 'Mon', lat: 16.47, lon: 97.65, notes: 'Mawlamyine HQ overseeing Mon & Kayin' },
];

export const DEFAULT_WATCH_ZONES: WatchZone[] = [
  { id: 'mmr-sagaing-dry-zone', name: 'mmr-sagaing-dry-zone', label: 'Sagaing Dry Zone (Pale-Monywa-Depayin)', lat: 22.35, lon: 95.2, radiusKm: 95 },
  { id: 'mmr-rakhine-corridor', name: 'mmr-rakhine-corridor', label: 'Northern & Central Rakhine', lat: 20.35, lon: 93.05, radiusKm: 110 },
  { id: 'mmr-northern-shan', name: 'mmr-northern-shan', label: 'Northern Shan (Lashio-Kyaukme-Muse)', lat: 23.15, lon: 97.55, radiusKm: 110 },
  { id: 'mmr-karenni-kayah', name: 'mmr-karenni-kayah', label: 'Karenni / Loikaw-Demoso', lat: 19.55, lon: 97.2, radiusKm: 75 },
  { id: 'mmr-myawaddy-kawkareik', name: 'mmr-myawaddy-kawkareik', label: 'Myawaddy-Kawkareik Asia Hwy', lat: 16.62, lon: 98.35, radiusKm: 60 },
  { id: 'mmr-chin-mindat-hakha', name: 'mmr-chin-mindat-hakha', label: 'Chin Hills (Mindat-Hakha)', lat: 22.0, lon: 93.75, radiusKm: 90 },
];

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isAscii = (s: string) => /^[\x00-\x7F]*$/.test(s);

const COMPILED_TOWNSHIPS = TOWNSHIPS.map((t) => ({
  township: t,
  matchers: t.aliases.map((alias) =>
    isAscii(alias) ? new RegExp(`\\b${escapeRegex(alias)}\\b`, 'i') : alias
  ),
}));

const COMPILED_STATES = Object.entries(STATES_REGIONS).map(([state, info]) => ({
  state,
  info,
  matchers: info.aliases.map((alias) =>
    isAscii(alias) ? new RegExp(`\\b${escapeRegex(alias)}\\b`, 'i') : alias
  ),
}));

export function isInMyanmarBbox(lat: number | null | undefined, lon: number | null | undefined): boolean {
  if (typeof lat !== 'number' || typeof lon !== 'number' || Number.isNaN(lat) || Number.isNaN(lon)) {
    return false;
  }
  return (
    lat >= MYANMAR_BBOX.minLat &&
    lat <= MYANMAR_BBOX.maxLat &&
    lon >= MYANMAR_BBOX.minLon &&
    lon <= MYANMAR_BBOX.maxLon
  );
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, a)));
}

export function nearestTownship(
  lat: number,
  lon: number
): (TownshipEntry & { distanceKm: number }) | null {
  let best: (TownshipEntry & { distanceKm: number }) | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const t of TOWNSHIPS) {
    const d = haversineKm(lat, lon, t.lat, t.lon);
    if (d < bestDist) {
      bestDist = d;
      best = { ...t, distanceKm: Math.round(d * 10) / 10 };
    }
  }
  return best;
}

export function roundCoordinateForPrivacy(val: number, decimals = 1): number {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

/**
 * Geolocates English or Burmese text to a Myanmar township or state centroid.
 * Applies privacy rounding when `sensitiveHumanitarian` is true (per source policy).
 */
export function geolocateText(text: string, sensitiveHumanitarian = false): GeoLocation | null {
  if (!text) return null;

  for (const { township, matchers } of COMPILED_TOWNSHIPS) {
    for (const matcher of matchers) {
      const matched = matcher instanceof RegExp ? matcher.test(text) : text.includes(matcher);
      if (matched) {
        return {
          location: sensitiveHumanitarian ? `${township.name} Area` : township.name,
          state: township.state,
          lat: sensitiveHumanitarian ? roundCoordinateForPrivacy(township.lat, 1) : township.lat,
          lon: sensitiveHumanitarian ? roundCoordinateForPrivacy(township.lon, 1) : township.lon,
          precision: sensitiveHumanitarian ? 'area_rounded' : 'township',
          privacyDelayed: sensitiveHumanitarian,
        };
      }
    }
  }

  for (const { state, info, matchers } of COMPILED_STATES) {
    for (const matcher of matchers) {
      const matched = matcher instanceof RegExp ? matcher.test(text) : text.includes(matcher);
      if (matched) {
        return {
          location: `${state} Region/State`,
          state,
          lat: sensitiveHumanitarian ? roundCoordinateForPrivacy(info.lat, 1) : info.lat,
          lon: sensitiveHumanitarian ? roundCoordinateForPrivacy(info.lon, 1) : info.lon,
          precision: sensitiveHumanitarian ? 'area_rounded' : 'state',
          privacyDelayed: sensitiveHumanitarian,
        };
      }
    }
  }

  return null;
}

export function aoiContains(zone: WatchZone, lat: number, lon: number): boolean {
  return haversineKm(zone.lat, zone.lon, lat, lon) <= zone.radiusKm;
}
