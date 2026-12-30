import type { CategoryId, ClassificationResult } from '../types.ts';

export interface CategoryMeta {
  label: string;
  shortLabel: string;
  color: string;
  severityBase: number;
  weight: number;
  asciiKeywords: string[];
  unicodeKeywords: string[];
}

export const MYANMAR_CATEGORIES: Record<CategoryId, CategoryMeta> = {
  airstrike: {
    label: 'Airstrike & Aerial Attack',
    shortLabel: 'Air Activity',
    color: '#EF4444',
    severityBase: 9,
    weight: 3.0,
    asciiKeywords: [
      'airstrike', 'airstrikes', 'air strike', 'air-strike', 'air raid',
      'aerial attack', 'aerial bombardment', 'fighter jet', 'jet fighter',
      'bombed', 'bombs', 'bombing', 'air force', 'helicopter gunship', 'mi-35',
      'yak-130', 'k-8', 'jf-17', 'su-30', 'mig-29', 'y-12', 'paramotor',
      'paraglider', 'gyrocopter', 'dropped bombs',
    ],
    unicodeKeywords: [
      'လေကြောင်း', 'ဗုံးကြဲ', 'တိုက်လေယာဉ်', 'ဂျက်လေယာဉ်',
      'ရဟတ်ယာဉ်', 'ပါရာမိုတာ', 'စက်တပ်လေထီး', 'လေတပ်',
    ],
  },
  village_arson: {
    label: 'Village Arson / Scorched Earth',
    shortLabel: 'Scorched Earth',
    color: '#F97316',
    severityBase: 9,
    weight: 3.0,
    asciiKeywords: [
      'burned down', 'burnt down', 'torched', 'arson', 'razed',
      'set ablaze', 'set fire', 'houses burned', 'homes burned',
      'village burned', 'villages burned', 'burned village', 'burned homes',
      'burnt village', 'homes torched', 'villages torched', 'scorched earth',
      'buildings burned', 'monastery burned', 'houses destroyed by fire',
    ],
    unicodeKeywords: [
      'မီးရှို့', 'ရွာမီးရှို့', 'နေအိမ်မီးရှို့', 'မီးလောင်', 'ပြာကျ', 'မီးရှို့ဖျက်ဆီး',
    ],
  },
  military_column: {
    label: 'Troop Column / Ground Clash',
    shortLabel: 'Ground Movement',
    color: '#EAB308',
    severityBase: 7,
    weight: 1.2,
    asciiKeywords: [
      'troops', 'military column', 'junta column', 'raid', 'raided',
      'ambush', 'clash', 'clashes', 'battle', 'offensive', 'fighting',
      'outpost', 'base captured', 'seized', 'overran', 'infantry',
      'battalion', 'conscription', 'pyusawhti', 'militia', 'reinforcement',
      'retreat', 'surrender', 'counteroffensive', 'landmine',
    ],
    unicodeKeywords: [
      'စစ်ကြောင်း', 'တိုက်ပွဲ', 'စခန်းသိမ်း', 'စီးနင်း', 'စစ်ကောင်စီ',
      'တပ်စခန်း', 'ချေမှုန်း', 'မိုင်း', 'မိုင်းဆွဲ', 'ပျူစောထီး',
    ],
  },
  artillery_drone: {
    label: 'Artillery / Shelling / Drone',
    shortLabel: 'Indirect Fire',
    color: '#8B5CF6',
    severityBase: 7,
    weight: 2.0,
    asciiKeywords: [
      'artillery', 'shelling', 'shelled', 'mortar', 'howitzer',
      'heavy weapons', 'heavy artillery', 'rocket attack', 'drone strike',
      'drone attack', 'drone bomb', 'kamikaze drone', 'navy shelled',
      'naval shelling', 'gunboat',
    ],
    unicodeKeywords: [
      'လက်နက်ကြီး', 'ဒရုန်း', 'အမြောက်', 'ရှော့တိုက်ဒုံး', 'စစ်သင်္ဘော', 'ရေတပ်',
    ],
  },
  humanitarian: {
    label: 'Displacement / Humanitarian / Blackout',
    shortLabel: 'Humanitarian',
    color: '#14B8A6',
    severityBase: 6,
    weight: 1.2,
    asciiKeywords: [
      'displaced', 'idp', 'idps', 'refugee', 'refugees', 'flee',
      'fled', 'civilian casualties', 'civilians killed', 'massacre',
      'internet shutdown', 'telecom blackout', 'blackout', 'aid',
      'food shortage', 'medical', 'starvation', 'shelter', 'scam center', 'trafficking',
    ],
    unicodeKeywords: [
      'စစ်ဘေးရှောင်', 'ဒုက္ခသည်', 'အင်တာနက်ဖြတ်', 'ဖုန်းလိုင်းဖြတ်',
    ],
  },
  politics_affairs: {
    label: 'Current Affairs / Diplomacy / Policy',
    shortLabel: 'Current Affairs',
    color: '#38BDF8',
    severityBase: 4,
    weight: 1.0,
    asciiKeywords: [
      'election', 'nug', 'asean', 'sanctions', 'diplomat', 'china',
      'thailand', 'india', 'un', 'united nations', 'kyat', 'economy',
      'border trade', 'min aung hlaing', 'suu kyi', 'law', 'decree',
    ],
    unicodeKeywords: [
      'ရွေးကောက်ပွဲ', 'အာဆီယံ', 'ပိတ်ဆို့', 'စစ်မှုထမ်း', 'ပေါ်တာဆွဲ',
    ],
  },
};

export const CATEGORY_ORDER: CategoryId[] = [
  'airstrike',
  'village_arson',
  'military_column',
  'artillery_drone',
  'humanitarian',
  'politics_affairs',
];

const MYANMAR_RELEVANCE_TERMS = [
  'myanmar', 'burma', 'burmese', 'tatmadaw', 'junta', 'naypyidaw',
  'yangon', 'mandalay', 'sagaing', 'rakhine', 'kachin', 'karenni',
  'kayah', 'kayin', 'chin state', 'shan state', 'tanintharyi', 'magway',
  'arakan army', 'pdf', 'nug', 'tnla', 'mndaa', 'knla', 'knu', 'kndf',
  'kia', 'min aung hlaing', 'rohingya', 'myawaddy', 'tachileik', 'mae sot',
  'မြန်မာ', 'စစ်ကောင်စီ', 'စစ်ကိုင်း', 'ရခိုင်', 'ကချင်', 'ရှမ်း',
];

const ACTORS: Array<{ name: string; pattern: RegExp }> = [
  { name: 'Junta / SAC', pattern: /\b(junta|sac|tatmadaw|military council|regime troops|junta forces|min aung hlaing)\b/i },
  { name: 'Myanmar Air Force', pattern: /\b(air force|fighter jet|jet fighter|yak-130|k-8|mi-35|mig-29|jf-17|su-30)\b/i },
  { name: 'PDF', pattern: /\b(pdf|people'?s defen[cs]e force)\b/i },
  { name: 'AA (Arakan Army)', pattern: /\b(arakan army|ula\/aa|\baa\b)\b/i },
  { name: 'TNLA', pattern: /\b(tnla|ta'?ang national liberation army)\b/i },
  { name: 'MNDAA', pattern: /\b(mndaa|kokang)\b/i },
  { name: 'KIA', pattern: /\b(kia|kachin independence army)\b/i },
  { name: 'KNU / KNLA', pattern: /\b(knu|knla|karen national)\b/i },
  { name: 'KNDF', pattern: /\b(kndf|karenni nationalities)\b/i },
  { name: 'Chin Resistance', pattern: /\b(cna|cnf|cdf|chinland|chin defen[cs]e)\b/i },
  { name: 'Pyusawhti Militia', pattern: /\b(pyusawhti|pyu saw htee)\b/i },
  { name: 'NUG', pattern: /\b(nug|national unity government)\b/i },
];

const SENSITIVE_LOCATION_RE = /\b(idp camp|refugee camp|displacement camp|shelter|evacuation point|field hospital|secret clinic)\b|စစ်ဘေးရှောင်စခန်း|ဒုက္ခသည်စခန်း/i;
const HOUSE_COUNT_RE = /\b(\d{1,5})\s+(?:houses?|homes?|buildings?|structures?)\s+(?:were\s+)?(?:burned|burnt|torched|razed|destroyed)/i;
const MM_HOUSE_COUNT_RE = /(?:နေအိမ်|အိမ်ခြေ|အိမ်)\s*(\d{1,5})\s*(?:လုံး|အိမ်)?[^။\n]{0,30}?(?:မီးရှို့|မီးလောင်|ပြာကျ)/;
const CASUALTY_COUNT_RE = /\b(\d{1,4})\s+(?:civilians?|people|villagers?|residents?|soldiers?|troops?|fighters?)\s+(?:were\s+)?(?:killed|dead|slain)/i;
const MM_CASUALTY_COUNT_RE = /(?:ပြည်သူ|ရွာသား|ဒေသခံ|ကလေး|လူ|စစ်သား|တပ်ဖွဲ့ဝင်)\s*(\d{1,4})\s*(?:ဦး|ယောက်)?[^။\n]{0,24}?(?:သေဆုံး|ကျဆုံး|သတ်ဖြတ်)/;

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const COMPILED_CATS = CATEGORY_ORDER.map((id) => ({
  id,
  cfg: MYANMAR_CATEGORIES[id],
  ascii: MYANMAR_CATEGORIES[id].asciiKeywords.map((kw) => new RegExp(`\\b${escapeRegex(kw)}\\b`, 'i')),
  unicode: MYANMAR_CATEGORIES[id].unicodeKeywords,
}));

export function normalizeMyanmarDigits(text: string): string {
  return text.replace(/[\u1040-\u1049]/g, (ch) => String(ch.charCodeAt(0) - 0x1040));
}

export function isBurmeseText(text: string): boolean {
  return /[\u1000-\u109F]/.test(text);
}

export function isMyanmarRelevant(text: string): boolean {
  if (!text) return false;
  const lower = text.toLowerCase();
  return MYANMAR_RELEVANCE_TERMS.some((term) => lower.includes(term));
}

/**
 * Classifies English or Burmese conflict news text into operational categories,
 * extracts actors, burned-home / casualty counts, and marks sensitive civilian sites.
 */
export function classifyMyanmarEvent(title: string, summary = ''): ClassificationResult {
  const combined = `${title || ''} ${summary || ''}`.trim();
  const scores: Partial<Record<CategoryId, number>> = {};
  const matchedKeywords: string[] = [];

  for (const { id, ascii, unicode } of COMPILED_CATS) {
    let hits = 0;
    for (const pat of ascii) {
      const m = combined.match(pat);
      if (m) {
        hits += 1;
        matchedKeywords.push(m[0].toLowerCase());
      }
    }
    for (const ukw of unicode) {
      if (combined.includes(ukw)) {
        hits += 1;
        matchedKeywords.push(ukw);
      }
    }
    if (hits > 0) {
      scores[id] = hits;
    }
  }

  let primary: CategoryId = 'politics_affairs';
  const matchedCategories = Object.keys(scores) as CategoryId[];
  if (matchedCategories.length > 0) {
    primary = matchedCategories.reduce((best, cur) => {
      const bestScore = (scores[best] || 0) * MYANMAR_CATEGORIES[best].weight;
      const curScore = (scores[cur] || 0) * MYANMAR_CATEGORIES[cur].weight;
      if (curScore > bestScore) return cur;
      if (curScore === bestScore && CATEGORY_ORDER.indexOf(cur) < CATEGORY_ORDER.indexOf(best)) {
        return cur;
      }
      return best;
    }, matchedCategories[0]);
  }

  const cfg = MYANMAR_CATEGORIES[primary];
  let severity = cfg.severityBase;
  if (matchedCategories.length >= 2) {
    severity = Math.min(10, severity + 1);
  }
  if (/\b(massacre|school|hospital|clinic|monastery|idp camp|children)\b/i.test(combined)) {
    severity = Math.min(10, severity + 1);
  }

  const actors = ACTORS.filter((a) => a.pattern.test(combined)).map((a) => a.name);
  const normalized = normalizeMyanmarDigits(combined);

  const houseMatch = normalized.match(HOUSE_COUNT_RE) || normalized.match(MM_HOUSE_COUNT_RE);
  const burnedHouses = houseMatch ? Number.parseInt(houseMatch[1], 10) : null;

  const casualtyMatch = normalized.match(CASUALTY_COUNT_RE) || normalized.match(MM_CASUALTY_COUNT_RE);
  const reportedKilled = casualtyMatch ? Number.parseInt(casualtyMatch[1], 10) : null;

  return {
    category: primary,
    categoryLabel: cfg.label,
    color: cfg.color,
    matchedCategories: matchedCategories.length > 0 ? matchedCategories : [primary],
    severity,
    matchedKeywords: Array.from(new Set(matchedKeywords)).slice(0, 8),
    actors,
    burnedHouses: Number.isFinite(burnedHouses) ? burnedHouses : null,
    reportedKilled: Number.isFinite(reportedKilled) ? reportedKilled : null,
    sensitiveHumanitarian: SENSITIVE_LOCATION_RE.test(combined),
  };
}
