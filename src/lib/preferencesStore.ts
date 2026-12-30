import type {
  CategoryId,
  CustomFeed,
  DashboardSnapshot,
  FeedItem,
  TranslatedArticle,
  UserPreferences,
  WatchlistKeyword,
} from '../types.ts';

const PREFS_KEY = 'mmr_monitor_prefs_v1';
const OFFLINE_CACHE_KEY = 'mmr_monitor_offline_articles_v1';
const OFFLINE_SNAPSHOT_KEY = 'mmr_monitor_offline_snapshot_v1';
const TRANSLATIONS_CACHE_KEY = 'mmr_monitor_translations_v1';

export const DEFAULT_KEYWORDS: WatchlistKeyword[] = [
  { id: 'kw-airstrike', keyword: 'airstrike', category: 'airstrike', enabled: true, createdAt: '2026-01-01T00:00:00Z' },
  { id: 'kw-village-burned', keyword: 'village burned', category: 'village_arson', enabled: true, createdAt: '2026-01-01T00:00:00Z' },
  { id: 'kw-torched', keyword: 'torched', category: 'village_arson', enabled: true, createdAt: '2026-01-01T00:00:00Z' },
  { id: 'kw-military-column', keyword: 'military column', category: 'military_column', enabled: true, createdAt: '2026-01-01T00:00:00Z' },
  { id: 'kw-paramotor', keyword: 'paramotor', category: 'airstrike', enabled: true, createdAt: '2026-01-01T00:00:00Z' },
  { id: 'kw-mm-air', keyword: 'လေကြောင်း', category: 'airstrike', enabled: true, createdAt: '2026-01-01T00:00:00Z' },
  { id: 'kw-mm-arson', keyword: 'မီးရှို့', category: 'village_arson', enabled: true, createdAt: '2026-01-01T00:00:00Z' },
  { id: 'kw-mm-column', keyword: 'စစ်ကြောင်း', category: 'military_column', enabled: true, createdAt: '2026-01-01T00:00:00Z' },
];

export const DEFAULT_PREFERENCES: UserPreferences = {
  theme: 'dark',
  autoTranslateBurmese: true,
  pollingEnabled: true,
  pollingIntervalMs: 5000,
  pushAlertsEnabled: false,
  pushAlertCategories: ['airstrike', 'village_arson'],
  languageMode: 'en-ui-my-news',
  mapLayers: {
    incidents: true,
    convergence: true,
    watchZones: true,
    installations: true,
    earthquakes: true,
  },
  keywords: DEFAULT_KEYWORDS,
  customFeeds: [],
};

function safeStorage(): Storage | null {
  try {
    return typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : null;
  } catch {
    return null;
  }
}

export function loadPreferences(): UserPreferences {
  const storage = safeStorage();
  if (!storage) return DEFAULT_PREFERENCES;
  try {
    const raw = storage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    return {
      ...DEFAULT_PREFERENCES,
      ...parsed,
      mapLayers: {
        ...DEFAULT_PREFERENCES.mapLayers,
        ...(parsed.mapLayers ?? {}),
      },
      keywords: Array.isArray(parsed.keywords) && parsed.keywords.length > 0 ? parsed.keywords : DEFAULT_KEYWORDS,
      customFeeds: Array.isArray(parsed.customFeeds) ? parsed.customFeeds : [],
      pushAlertCategories: Array.isArray(parsed.pushAlertCategories)
        ? parsed.pushAlertCategories
        : DEFAULT_PREFERENCES.pushAlertCategories,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function savePreferences(prefs: UserPreferences): boolean {
  const storage = safeStorage();
  if (!storage) return false;
  try {
    storage.setItem(PREFS_KEY, JSON.stringify(prefs));
    return true;
  } catch {
    return false;
  }
}

export function addKeywordToPrefs(
  prefs: UserPreferences,
  keyword: string,
  category: CategoryId | 'custom' = 'custom'
): UserPreferences {
  const clean = keyword.trim();
  if (!clean) return prefs;
  if (prefs.keywords.some((k) => k.keyword.toLowerCase() === clean.toLowerCase())) {
    return prefs;
  }
  const next: UserPreferences = {
    ...prefs,
    keywords: [
      ...prefs.keywords,
      {
        id: `kw-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        keyword: clean,
        category,
        enabled: true,
        createdAt: new Date().toISOString(),
      },
    ],
  };
  savePreferences(next);
  return next;
}

export function toggleKeywordInPrefs(prefs: UserPreferences, id: string): UserPreferences {
  const next: UserPreferences = {
    ...prefs,
    keywords: prefs.keywords.map((k) => (k.id === id ? { ...k, enabled: !k.enabled } : k)),
  };
  savePreferences(next);
  return next;
}

export function removeKeywordFromPrefs(prefs: UserPreferences, id: string): UserPreferences {
  const next: UserPreferences = {
    ...prefs,
    keywords: prefs.keywords.filter((k) => k.id !== id),
  };
  savePreferences(next);
  return next;
}

export function addCustomFeedToPrefs(
  prefs: UserPreferences,
  name: string,
  url: string,
  lang: 'en' | 'my' | 'th' = 'en'
): UserPreferences {
  const cleanName = name.trim();
  const cleanUrl = url.trim();
  if (!cleanName || !/^https?:\/\//i.test(cleanUrl)) return prefs;
  if (prefs.customFeeds.some((f) => f.url === cleanUrl)) return prefs;
  const entry: CustomFeed = {
    id: `feed-${Date.now().toString(36)}`,
    name: cleanName,
    url: cleanUrl,
    lang,
    enabled: true,
    createdAt: new Date().toISOString(),
  };
  const next: UserPreferences = { ...prefs, customFeeds: [...prefs.customFeeds, entry] };
  savePreferences(next);
  return next;
}

export function removeCustomFeedFromPrefs(prefs: UserPreferences, id: string): UserPreferences {
  const next: UserPreferences = {
    ...prefs,
    customFeeds: prefs.customFeeds.filter((f) => f.id !== id),
  };
  savePreferences(next);
  return next;
}

/**
 * Offline article & snapshot caching for uninterrupted reading without connectivity.
 */
export function saveOfflineArticles(items: FeedItem[], maxItems = 60): boolean {
  const storage = safeStorage();
  if (!storage) return false;
  try {
    storage.setItem(OFFLINE_CACHE_KEY, JSON.stringify({ savedAt: new Date().toISOString(), items: items.slice(0, maxItems) }));
    return true;
  } catch {
    return false;
  }
}

export function loadOfflineArticles(): { savedAt: string | null; items: FeedItem[] } {
  const storage = safeStorage();
  if (!storage) return { savedAt: null, items: [] };
  try {
    const raw = storage.getItem(OFFLINE_CACHE_KEY);
    if (!raw) return { savedAt: null, items: [] };
    const parsed = JSON.parse(raw) as { savedAt?: string; items?: FeedItem[] };
    return {
      savedAt: parsed.savedAt ?? null,
      items: Array.isArray(parsed.items) ? parsed.items : [],
    };
  } catch {
    return { savedAt: null, items: [] };
  }
}

export function saveOfflineSnapshot(snapshot: DashboardSnapshot): boolean {
  const storage = safeStorage();
  if (!storage) return false;
  try {
    // Keep cache compact so we stay well within browser localStorage limits
    const slim: DashboardSnapshot = {
      ...snapshot,
      feedItems: snapshot.feedItems.slice(0, 60),
      mapEvents: snapshot.mapEvents.slice(0, 120),
    };
    storage.setItem(OFFLINE_SNAPSHOT_KEY, JSON.stringify(slim));
    return true;
  } catch {
    return false;
  }
}

export function loadOfflineSnapshot(): DashboardSnapshot | null {
  const storage = safeStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(OFFLINE_SNAPSHOT_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as DashboardSnapshot;
  } catch {
    return null;
  }
}

/**
 * Persists Burmese translations in localStorage so articles remain translated
 * across reloads and save free-tier AI quota.
 */
export function loadCachedTranslations(): Record<string, TranslatedArticle> {
  const storage = safeStorage();
  if (!storage) return {};
  try {
    const raw = storage.getItem(TRANSLATIONS_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, TranslatedArticle>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed;
  } catch {
    return {};
  }
}

export function saveCachedTranslations(
  map: Record<string, TranslatedArticle>,
  maxEntries = 250
): boolean {
  const storage = safeStorage();
  if (!storage) return false;
  try {
    const entries = Object.entries(map);
    const trimmed = entries.length > maxEntries ? entries.slice(-maxEntries) : entries;
    storage.setItem(TRANSLATIONS_CACHE_KEY, JSON.stringify(Object.fromEntries(trimmed)));
    return true;
  } catch {
    return false;
  }
}

export function clearCachedTranslations(): boolean {
  const storage = safeStorage();
  if (!storage) return false;
  try {
    storage.removeItem(TRANSLATIONS_CACHE_KEY);
    return true;
  } catch {
    return false;
  }
}
