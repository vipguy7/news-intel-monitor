import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  AlertTriangle,
  Bell,
  Download,
  FileText,
  Languages,
  Moon,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
} from 'lucide-react';
import type {
  AgentHealthReport,
  BookmarkPayload,
  CategoryId,
  ConvergenceHotspot,
  DashboardSnapshot,
  FeedItem,
  IncidentPayload,
  MapEvent,
  PollingLogEntry,
  SourceRunTelemetry,
  StoredBookmark,
  StoredIncident,
  TimeWindow,
  TranslatedArticle,
  UserPreferences,
  WatchZone,
} from './types.ts';
import {
  addCustomFeedToPrefs,
  addKeywordToPrefs,
  loadCachedTranslations,
  loadOfflineArticles,
  loadOfflineSnapshot,
  loadPreferences,
  removeCustomFeedFromPrefs,
  removeKeywordFromPrefs,
  saveCachedTranslations,
  saveOfflineArticles,
  saveOfflineSnapshot,
  savePreferences,
  toggleKeywordInPrefs,
} from './lib/preferencesStore.ts';
import { annotateCorroboration, isWithinTimeWindow } from './lib/clustering.ts';
import { decryptPayload, encryptPayload } from './lib/crypto.ts';
import { DEFAULT_WATCH_ZONES } from './lib/gazetteer.ts';
import {
  auth,
  deleteCloudBookmark,
  deleteCloudIncident,
  deleteCloudWatchZone,
  loadCloudBookmarks,
  loadCloudIncidents,
  loadCloudPollingLogs,
  loadCloudUserVault,
  loadCloudWatchZones,
  saveCloudBookmark,
  saveCloudIncident,
  saveCloudPollingLog,
  saveCloudUserVault,
  saveCloudWatchZone,
  signInWithGoogle,
  signOutUser,
  testFirestoreConnection,
  toggleCloudIncidentVerified,
} from './lib/firebase.ts';
import { AnalyticsCharts, type LiveTickPoint } from './components/AnalyticsCharts.tsx';
import { TacticalMap } from './components/TacticalMap.tsx';
import { FeedPanel } from './components/FeedPanel.tsx';
import { ClusteringPanel } from './components/ClusteringPanel.tsx';
import { AnalystVaultPanel } from './components/AnalystVaultPanel.tsx';
import { SourcesHealthPanel } from './components/SourcesHealthPanel.tsx';
import { AssistantDrawer } from './components/AssistantDrawer.tsx';
import { QuietDigestDrawer } from './components/QuietDigestDrawer.tsx';
import {
  OfflineIndicator,
  PWAInstallButton,
  useOnlineStatus,
} from './components/PWAControls.tsx';

type NavTab = 'overview' | 'map_feed' | 'clustering' | 'vault' | 'sources';

const NAV_TABS: Array<{ id: NavTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'map_feed', label: 'Map & Feed' },
  { id: 'clustering', label: 'Clustering' },
  { id: 'vault', label: 'Vault' },
  { id: 'sources', label: 'Sources' },
];

export default function App() {
  const isOnline = useOnlineStatus();
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [prefs, setPrefs] = useState<UserPreferences>(() => loadPreferences());
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(() => loadOfflineSnapshot());
  const [offlineSavedAt, setOfflineSavedAt] = useState<string | null>(
    () => loadOfflineArticles().savedAt
  );
  const [loading, setLoading] = useState<boolean>(() => !loadOfflineSnapshot());
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [liveTicks, setLiveTicks] = useState<LiveTickPoint[]>([]);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [digestOpen, setDigestOpen] = useState(false);

  // Filters shared across Map, Feed, Clustering, and Subject Alert rail
  const [selectedCategory, setSelectedCategory] = useState<CategoryId | 'all'>('all');
  const [selectedState, setSelectedState] = useState<string>('all');
  const [timeWindow, setTimeWindow] = useState<TimeWindow>('all');
  const [focusedEvent, setFocusedEvent] = useState<MapEvent | null>(null);
  const [focusedHotspot, setFocusedHotspot] = useState<ConvergenceHotspot | null>(null);

  // Custom RSS feed data fetched safely through server.ts
  const [customFeedItems, setCustomFeedItems] = useState<FeedItem[]>([]);
  const [customFeedRuns, setCustomFeedRuns] = useState<SourceRunTelemetry[]>([]);

  // Persistent Burmese translation cache (hydrated from localStorage)
  const [translations, setTranslations] = useState<Record<string, TranslatedArticle>>(
    () => loadCachedTranslations()
  );
  const [translatingIds, setTranslatingIds] = useState<Set<string>>(new Set());
  const [translationError, setTranslationError] = useState<string | null>(null);
  const autoTranslatedRef = useRef<Set<string>>(new Set());

  // Agent health state
  const [agentReport, setAgentReport] = useState<AgentHealthReport | null>(null);
  const [agentBusy, setAgentBusy] = useState(false);

  // Google Maps Case A Demo Key quota banner state
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  // Firebase Auth & E2E Encrypted Vault state (passphrase stays in memory ONLY)
  const [user, setUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [vaultPassphrase, setVaultPassphrase] = useState<string>('');
  const [vaultError, setVaultError] = useState<string | null>(null);
  const [incidents, setIncidents] = useState<StoredIncident[]>([]);
  const [bookmarks, setBookmarks] = useState<StoredBookmark[]>([]);
  const [watchZones, setWatchZones] = useState<WatchZone[]>(DEFAULT_WATCH_ZONES);
  const [pollingLogs, setPollingLogs] = useState<PollingLogEntry[]>([]);

  // Apply theme class to document root
  useEffect(() => {
    document.documentElement.classList.toggle('dark', prefs.theme === 'dark');
  }, [prefs.theme]);

  // Listen for Google Maps demo key quota exceeded events
  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  // Firebase boot check & auth listener
  useEffect(() => {
    testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        setIncidents([]);
        setBookmarks([]);
        setPollingLogs([]);
        setWatchZones(DEFAULT_WATCH_ZONES);
        setVaultPassphrase('');
      }
    });
    return () => unsub();
  }, []);

  // Decrypt helper for stored incidents & bookmarks when passphrase is in memory
  const decryptCloudRecords = useCallback(
    async (
      rawIncidents: StoredIncident[],
      rawBookmarks: StoredBookmark[],
      passphrase: string
    ) => {
      if (!passphrase) {
        setIncidents(rawIncidents.map((i) => ({ ...i, decrypted: undefined })));
        setBookmarks(rawBookmarks.map((b) => ({ ...b, decrypted: undefined })));
        return;
      }
      const decInc = await Promise.all(
        rawIncidents.map(async (item) => {
          try {
            const decrypted = await decryptPayload<IncidentPayload>(item.cipherEnvelope, passphrase);
            return { ...item, decrypted };
          } catch {
            return { ...item, decrypted: undefined };
          }
        })
      );
      const decBm = await Promise.all(
        rawBookmarks.map(async (item) => {
          try {
            const decrypted = await decryptPayload<BookmarkPayload>(item.cipherEnvelope, passphrase);
            return { ...item, decrypted };
          } catch {
            return { ...item, decrypted: undefined };
          }
        })
      );
      setIncidents(decInc);
      setBookmarks(decBm);
    },
    []
  );

  const loadUserCloudData = useCallback(
    async (uid: string, passphrase: string) => {
      try {
        const [rawInc, rawBm, zones, logs] = await Promise.all([
          loadCloudIncidents(uid),
          loadCloudBookmarks(uid),
          loadCloudWatchZones(uid),
          loadCloudPollingLogs(uid),
        ]);
        if (zones.length > 0) setWatchZones(zones);
        setPollingLogs(logs);
        await decryptCloudRecords(rawInc, rawBm, passphrase);
        setVaultError(null);
      } catch {
        setVaultError('Unable to load cloud records. Verify Firestore permissions.');
      }
    },
    [decryptCloudRecords]
  );

  useEffect(() => {
    if (user) {
      loadUserCloudData(user.uid, vaultPassphrase);
    }
  }, [user, vaultPassphrase, loadUserCloudData]);

  // Update preferences helper
  const updatePrefs = useCallback((updater: (prev: UserPreferences) => UserPreferences) => {
    setPrefs((prev) => {
      const next = updater(prev);
      savePreferences(next);
      return next;
    });
  }, []);

  // Active enabled keywords for watchlist highlighting
  const activeKeywords = useMemo(
    () => prefs.keywords.filter((k) => k.enabled).map((k) => k.keyword),
    [prefs.keywords]
  );

  // Merge custom RSS feeds + watchlist hits + cross-source corroboration
  const enrichedFeedItems = useMemo(() => {
    const base = snapshot?.feedItems ?? [];
    const seenIds = new Set(base.map((i) => i.id));
    const combined = [...customFeedItems.filter((i) => !seenIds.has(i.id)), ...base].sort(
      (a, b) => Date.parse(b.published) - Date.parse(a.published)
    );
    const kws = activeKeywords.map((k) => k.toLowerCase());
    const withHits = combined.map((item) => {
      const haystack = `${item.title} ${item.summary}`.toLowerCase();
      const hits = kws.filter((k) => k && haystack.includes(k));
      return { ...item, watchlistHits: hits };
    });
    return annotateCorroboration(withHits);
  }, [snapshot, customFeedItems, activeKeywords]);

  const mergedMapEvents = useMemo(() => {
    const base = snapshot?.mapEvents ?? [];
    const seenIds = new Set(base.map((e) => e.id));
    const extras: MapEvent[] = customFeedItems
      .filter((i) => i.geo && !seenIds.has(i.id))
      .map((i) => ({
        id: i.id,
        origin: 'osint_report',
        title: i.title,
        category: i.category,
        categoryLabel: i.categoryLabel,
        color: i.color,
        severity: i.severity,
        lat: i.geo!.lat,
        lon: i.geo!.lon,
        location: i.geo!.location,
        state: i.geo!.state,
        precision: i.geo!.precision,
        date: i.published,
        source: i.sourceName,
        url: i.url,
        actors: i.actors,
        burnedHouses: i.burnedHouses,
        reportedKilled: i.reportedKilled,
        summary: i.summary,
        privacyDelayed: i.geo!.privacyDelayed,
      }));
    return [...extras, ...base];
  }, [snapshot, customFeedItems]);

  const mergedSnapshot = useMemo<DashboardSnapshot | null>(() => {
    if (!snapshot) return null;
    if (customFeedRuns.length === 0) return snapshot;
    return {
      ...snapshot,
      sourcesHealth: {
        ...snapshot.sourcesHealth,
        totalFeeds: snapshot.sourcesHealth.totalFeeds + customFeedRuns.length,
        feedsOk:
          snapshot.sourcesHealth.feedsOk +
          customFeedRuns.filter((r) => r.status === 'ok').length,
        feedsDegraded:
          snapshot.sourcesHealth.feedsDegraded +
          customFeedRuns.filter((r) => r.status === 'degraded' || r.status === 'stale').length,
        feedsFailed:
          snapshot.sourcesHealth.feedsFailed +
          customFeedRuns.filter((r) => r.status === 'error' || r.status === 'rate_limited').length,
        runs: [...customFeedRuns, ...snapshot.sourcesHealth.runs],
      },
    };
  }, [snapshot, customFeedRuns]);

  const digestWindowItems = useMemo(
    () => enrichedFeedItems.filter((it) => isWithinTimeWindow(it.published, timeWindow)),
    [enrichedFeedItems, timeWindow]
  );

  // Poll enabled user custom RSS feeds safely through server.ts
  const fetchCustomFeeds = useCallback(async () => {
    const enabled = prefs.customFeeds.filter((f) => f.enabled).slice(0, 6);
    if (enabled.length === 0 || !isOnline) {
      if (enabled.length === 0) {
        setCustomFeedItems([]);
        setCustomFeedRuns([]);
      }
      return;
    }
    try {
      const res = await fetch('/api/custom-feeds/fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          feeds: enabled.map((f) => ({ id: f.id, name: f.name, url: f.url, lang: f.lang })),
        }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        items?: FeedItem[];
        runs?: SourceRunTelemetry[];
      };
      if (Array.isArray(data.items)) setCustomFeedItems(data.items);
      if (Array.isArray(data.runs)) setCustomFeedRuns(data.runs);
    } catch {
      // Non-fatal: keep curated feeds active
    }
  }, [prefs.customFeeds, isOnline]);

  useEffect(() => {
    fetchCustomFeeds();
  }, [fetchCustomFeeds]);

  // Fetch snapshot from backend (pooled every 120s server-side, polled every 5s smoothly on UI)
  const fetchSnapshot = useCallback(async (force = false) => {
    try {
      const res = await fetch(force ? '/api/snapshot?force=1' : '/api/snapshot');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as DashboardSnapshot;
      setSnapshot(data);
      setFetchError(null);
      setLoading(false);

      const nowLabel = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      setLiveTicks((prev) => [
        ...prev.slice(-23),
        {
          time: nowLabel,
          reports: data.kpis.totalReports,
          feedsOk: data.sourcesHealth.feedsOk,
          latencyMs: data.cycleDurationMs,
        },
      ]);

      // Persist offline cache (Quiet Digest mode: no disruptive browser pop-up alerts)
      saveOfflineArticles(data.feedItems);
      saveOfflineSnapshot(data);
      setOfflineSavedAt(new Date().toISOString());
      if (force) fetchCustomFeeds();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error';
      setFetchError(`Live update paused (${msg}). Showing cached data if available.`);
      setLoading(false);
    }
  }, [fetchCustomFeeds]);

  // Initial load + smooth 5-second UI polling interval
  useEffect(() => {
    fetchSnapshot(false);
  }, [fetchSnapshot]);

  useEffect(() => {
    if (!prefs.pollingEnabled || !isOnline) return;
    const timer = window.setInterval(() => {
      fetchSnapshot(false);
    }, Math.max(5000, prefs.pollingIntervalMs));
    return () => window.clearInterval(timer);
  }, [prefs.pollingEnabled, prefs.pollingIntervalMs, isOnline, fetchSnapshot]);

  // Instant English -> Burmese Translation handler
  const translateItems = useCallback(async (itemsToTranslate: FeedItem[]) => {
    const clean = itemsToTranslate
      .filter((i) => i.lang !== 'my')
      .slice(0, 8)
      .map((i) => ({
        id: i.id,
        title: i.title,
        summary: i.summary.slice(0, 450),
        lang: i.lang,
      }));
    if (clean.length === 0) return;

    setTranslatingIds((prev) => {
      const next = new Set(prev);
      clean.forEach((c) => next.add(c.id));
      return next;
    });
    setTranslationError(null);

    try {
      const res = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: clean }),
      });
      const data = (await res.json()) as {
        translations?: TranslatedArticle[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Translation unavailable.');
      }
      if (data.translations?.length) {
        setTranslations((prev) => {
          const next = { ...prev };
          data.translations!.forEach((t) => {
            next[t.id] = { ...t, cached: true };
          });
          saveCachedTranslations(next);
          return next;
        });
      }
    } catch (err) {
      setTranslationError(err instanceof Error ? err.message : 'Translation failed.');
    } finally {
      setTranslatingIds((prev) => {
        const next = new Set(prev);
        clean.forEach((c) => next.delete(c.id));
        return next;
      });
    }
  }, []);

  // Optional auto-translate first batch of untranslated non-Burmese articles
  useEffect(() => {
    if (!prefs.autoTranslateBurmese || !snapshot || !isOnline) return;
    const candidates = snapshot.feedItems
      .filter((i) => i.lang !== 'my' && !translations[i.id] && !autoTranslatedRef.current.has(i.id))
      .slice(0, 5);
    if (candidates.length === 0) return;
    candidates.forEach((c) => autoTranslatedRef.current.add(c.id));
    translateItems(candidates);
  }, [prefs.autoTranslateBurmese, snapshot, isOnline, translations, translateItems]);

  // AI Health & Quota Agent manual run
  const runAgentHealth = useCallback(async () => {
    setAgentBusy(true);
    try {
      const res = await fetch('/api/agent/health', { method: 'POST' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as AgentHealthReport;
      setAgentReport(data);
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : 'Agent check failed.');
    } finally {
      setAgentBusy(false);
    }
  }, []);

  // Auth & Vault handlers
  const handleSignIn = async () => {
    setAuthBusy(true);
    setVaultError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setVaultError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
  };

  const handleUnlockVault = async (passphrase: string) => {
    setVaultError(null);
    setVaultPassphrase(passphrase);
    if (user) {
      const cloudVault = await loadCloudUserVault(user.uid);
      if (cloudVault) {
        try {
          const decryptedPrefs = await decryptPayload<Partial<UserPreferences>>(cloudVault, passphrase);
          updatePrefs((prev) => ({
            ...prev,
            keywords: Array.isArray(decryptedPrefs.keywords) ? decryptedPrefs.keywords : prev.keywords,
            customFeeds: Array.isArray(decryptedPrefs.customFeeds) ? decryptedPrefs.customFeeds : prev.customFeeds,
          }));
        } catch {
          setVaultError('Passphrase did not match existing cloud vault. New items will use this passphrase.');
        }
      }
    }
  };

  const handleSaveVaultPrefs = async () => {
    if (!user || !vaultPassphrase) throw new Error('Sign in and unlock your vault first.');
    const cipherEnvelope = await encryptPayload(
      { keywords: prefs.keywords, customFeeds: prefs.customFeeds },
      vaultPassphrase
    );
    await saveCloudUserVault(user.uid, cipherEnvelope);
  };

  const handleCreateIncident = async (
    meta: { category: CategoryId; state: string; eventDate: string },
    payload: IncidentPayload
  ) => {
    if (!user || !vaultPassphrase) throw new Error('Sign in and unlock your vault first.');
    const cipherEnvelope = await encryptPayload(payload, vaultPassphrase);
    const id = `inc-${Date.now().toString(36)}`;
    await saveCloudIncident(user.uid, {
      id,
      category: meta.category,
      state: meta.state,
      eventDate: meta.eventDate,
      verified: false,
      cipherEnvelope,
    });
    await loadUserCloudData(user.uid, vaultPassphrase);
  };

  const handleBookmarkItem = async (item: FeedItem) => {
    if (!user || !vaultPassphrase) {
      setActiveTab('vault');
      setVaultError('Sign in with Google and unlock your E2E vault to save encrypted bookmarks.');
      return;
    }
    const payload: BookmarkPayload = {
      title: item.title,
      summary: item.summary,
      source: item.sourceName,
      url: item.url,
      published: item.published,
      location: item.geo ? `${item.geo.location}, ${item.geo.state}` : '',
      analystNote: '',
    };
    const cipherEnvelope = await encryptPayload(payload, vaultPassphrase);
    await saveCloudBookmark(user.uid, {
      itemId: item.id,
      category: item.category,
      cipherEnvelope,
    });
    await loadUserCloudData(user.uid, vaultPassphrase);
  };

  const handleLocateOnMap = (item: FeedItem) => {
    const found = mergedMapEvents.find((ev) => ev.id === item.id);
    if (found) {
      setFocusedHotspot(null);
      setFocusedEvent(found);
      setActiveTab('map_feed');
    } else if (item.geo) {
      setFocusedHotspot(null);
      setFocusedEvent({
        id: item.id,
        origin: 'osint_report',
        title: item.title,
        category: item.category,
        categoryLabel: item.categoryLabel,
        color: item.color,
        severity: item.severity,
        lat: item.geo.lat,
        lon: item.geo.lon,
        location: item.geo.location,
        state: item.geo.state,
        precision: item.geo.precision,
        date: item.published,
        source: item.sourceName,
        url: item.url,
        actors: item.actors,
        burnedHouses: item.burnedHouses,
        reportedKilled: item.reportedKilled,
        summary: item.summary,
      });
      setActiveTab('map_feed');
    }
  };

  const handleSelectHotspot = (spot: ConvergenceHotspot) => {
    setFocusedEvent(null);
    setFocusedHotspot(spot);
    if (spot.state) setSelectedState(spot.state);
    setActiveTab('map_feed');
  };

  const bookmarkedIds = useMemo(() => new Set(bookmarks.map((b) => b.itemId)), [bookmarks]);

  const effectiveWatchZones = useMemo(() => {
    if (snapshot?.aoiSitreps?.length) return snapshot.aoiSitreps;
    return watchZones.map((z) => ({
      ...z,
      totalEvents: 0,
      airstrikes: 0,
      villageArson: 0,
      militaryColumn: 0,
      artilleryDrone: 0,
      burnedHouses: 0,
      reportedKilled: 0,
      riskLevel: 'watch' as const,
      recentTitles: [],
    }));
  }, [snapshot, watchZones]);

  const subjectAlertCategoryMap: Record<string, CategoryId | 'all'> = {
    air_activity: 'airstrike',
    scorched_earth: 'village_arson',
    ground_movement: 'military_column',
    indirect_fire: 'artillery_drone',
    convergence: 'all',
    human_impact: 'humanitarian',
  };

  const quietDigestBadge = digestWindowItems.filter(
    (i) => i.severity >= 8 || (i.corroborationCount ?? 1) >= 2
  ).length;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      {/* Case A: Google Maps Demo Key Quota Exceeded Banner */}
      {mapsQuotaExceeded && (
        <div
          id="gmp-quota-banner"
          className="sticky top-0 z-50 border-b border-amber-500/40 bg-amber-500 px-4 py-2 text-center text-xs font-medium text-slate-950"
        >
          Google Maps Platform demo key quota limit reached. Connect your own API key to restore map tiles:{' '}
          <a
            href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
            target="_blank"
            rel="noopener noreferrer"
            className="underline font-semibold"
          >
            View Setup Instructions
          </a>
        </div>
      )}

      {/* Clean 3-Zone Top Header */}
      <header className="sticky top-0 z-40 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-950/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6">
          {/* Zone 1: Brand Title */}
          <div className="flex items-center gap-2.5 min-w-0 shrink-0">
            <img src="/icon.svg" alt="" className="h-6 w-6 rounded-md shrink-0" />
            <span className="truncate text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Myanmar Conflict Monitor
            </span>
          </div>

          {/* Zone 2: Single-line Primary Navigation */}
          <nav className="hidden md:flex items-center gap-1" aria-label="Main views">
            {NAV_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-slate-900 dark:bg-slate-800 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-900 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <button
            onClick={() => setAssistantOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Ask Assistant
          </button>
        </div>

        {/* Mobile Tab Navigation */}
        <nav className="flex md:hidden items-center gap-1 overflow-x-auto border-t border-slate-200 dark:border-slate-800 px-3 py-1.5">
          {NAV_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-slate-900 dark:bg-slate-800 text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Secondary Workspace Controls Toolbar */}
      <div className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-400 font-mono text-[11px]">
            <span>
              {snapshot?.timestamp
                ? `Updated ${new Date(snapshot.timestamp).toLocaleTimeString()}`
                : 'Loading feeds...'}
            </span>
            <span>·</span>
            <span>
              {snapshot?.fromCache ? `Cache ${snapshot.cacheAgeSec}s` : 'Fresh cycle'}
            </span>
            <span>·</span>
            <span>
              {snapshot ? `${snapshot.sourcesHealth.feedsOk}/${snapshot.sourcesHealth.totalFeeds} feeds ok` : '—'}
            </span>
            {user && (
              <>
                <span>·</span>
                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                  <ShieldCheck className="h-3 w-3" />
                  {vaultPassphrase ? 'Vault Unlocked' : 'Cloud Signed In'}
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div
              className="flex items-center gap-0.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-950 p-0.5"
              role="group"
              aria-label="Global time window"
            >
              {(['24h', '7d', '14d', 'all'] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setTimeWindow(w)}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-mono uppercase transition-colors ${
                    timeWindow === w
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {w}
                </button>
              ))}
            </div>

            <button
              onClick={() => updatePrefs((p) => ({ ...p, pollingEnabled: !p.pollingEnabled }))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              title="Toggle smooth 5-second live polling"
            >
              {prefs.pollingEnabled ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              {prefs.pollingEnabled ? 'Live 5s' : 'Paused'}
            </button>

            <button
              onClick={() =>
                updatePrefs((p) => ({ ...p, autoTranslateBurmese: !p.autoTranslateBurmese }))
              }
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap ${
                prefs.autoTranslateBurmese
                  ? 'border-sky-500/60 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
              }`}
              title="Auto-translate English headlines into Burmese"
            >
              <Languages className="h-3 w-3" />
              Auto-MY {prefs.autoTranslateBurmese ? 'On' : 'Off'}
            </button>

            <button
              onClick={() => setDigestOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              title="Open Quiet Digest (no pop-up alerts)"
            >
              <Bell className="h-3 w-3" />
              Digest ({quietDigestBadge})
            </button>

            <button
              onClick={() => fetchSnapshot(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <RefreshCw className="h-3 w-3" />
              Refresh
            </button>

            <a
              href="/api/export/events.csv"
              download="myanmar-events.csv"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="h-3 w-3" />
              CSV
            </a>

            <a
              href="/api/brief"
              download="myanmar-situation-brief.md"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <FileText className="h-3 w-3" />
              Brief
            </a>

            <PWAInstallButton />

            <button
              onClick={() =>
                updatePrefs((p) => ({ ...p, theme: p.theme === 'dark' ? 'light' : 'dark' }))
              }
              aria-label="Toggle dark mode"
              className="inline-flex items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-1.5 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {prefs.theme === 'dark' ? (
                <Sun className="h-3.5 w-3.5" />
              ) : (
                <Moon className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Container */}
      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 space-y-6">
        {fetchError && (
          <div className="flex items-center gap-2 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-300">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{fetchError}</span>
          </div>
        )}

        {loading && !snapshot ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((k) => (
              <div
                key={k}
                className="h-24 animate-pulse rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
              />
            ))}
          </div>
        ) : (
          <>
            {/* Overview View */}
            {activeTab === 'overview' && snapshot && (
              <div className="space-y-6">
                {/* 4-Column KPI Strip */}
                <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                    <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Total OSINT Reports
                    </p>
                    <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {snapshot.kpis.totalReports}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {snapshot.kpis.geolocatedEvents} geolocated · {snapshot.kpis.earthquakes} seismic
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                    <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Active Event Clusters
                    </p>
                    <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {snapshot.kpis.clustersCount}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {snapshot.kpis.convergenceZones} convergence hotspots
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                    <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Homes Burned (Est.)
                    </p>
                    <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {snapshot.impactTotals.burnedHousesTotal.toLocaleString()}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Reported killed: {snapshot.impactTotals.killedTotal.toLocaleString()}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                    <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Burmese Native Reports
                    </p>
                    <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {snapshot.kpis.burmeseNativeCount}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {Object.keys(translations).length} EN items translated
                    </p>
                  </div>
                </section>

                {/* 6 Subject Monitoring Alert Cards Rail */}
                <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                  {snapshot.subjectAlerts.map((alert) => {
                    const targetCat = subjectAlertCategoryMap[alert.subject] ?? 'all';
                    return (
                      <button
                        key={alert.subject}
                        onClick={() => {
                          setSelectedCategory(targetCat);
                          setActiveTab(alert.subject === 'convergence' ? 'clustering' : 'map_feed');
                        }}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 text-left hover:border-sky-500/70 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase">
                          <span
                            className={
                              alert.triggered
                                ? 'font-semibold text-rose-600 dark:text-rose-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }
                          >
                            {alert.triggered ? 'Alert' : 'Monitoring'}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            {alert.confidence}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {alert.label}
                        </p>
                        <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {alert.count24h}
                          <span className="ml-1 text-[11px] font-normal text-slate-500 dark:text-slate-400">
                            / {alert.threshold} thr
                          </span>
                        </p>
                        <p className="mt-1 line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">
                          {alert.staleSources.length > 0
                            ? `${alert.staleSources.length} stale source(s)`
                            : alert.reason}
                        </p>
                      </button>
                    );
                  })}
                </section>

                {/* Real-time Recharts Analytics */}
                <AnalyticsCharts
                  timeline={snapshot.dailyTimeline}
                  stateBreakdown={snapshot.stateBreakdown}
                  clusters={snapshot.articleClusters}
                  liveTicks={liveTicks}
                  theme={prefs.theme}
                />

                {/* Preview Map + Latest Feed Row */}
                <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
                  <div className="xl:col-span-6">
                    <TacticalMap
                      events={mergedMapEvents}
                      convergenceHotspots={snapshot.convergenceHotspots}
                      watchZones={effectiveWatchZones}
                      installations={snapshot.militaryInstallations}
                      theme={prefs.theme}
                      mapLayers={prefs.mapLayers}
                      onToggleLayer={(layer) =>
                        updatePrefs((p) => ({
                          ...p,
                          mapLayers: { ...p.mapLayers, [layer]: !p.mapLayers[layer] },
                        }))
                      }
                      selectedCategory={selectedCategory}
                      selectedState={selectedState}
                      onSelectState={setSelectedState}
                      timeWindow={timeWindow}
                      onSelectTimeWindow={setTimeWindow}
                      focusedEvent={focusedEvent}
                      focusedHotspot={focusedHotspot}
                      onSelectHotspot={handleSelectHotspot}
                      onClearFocus={() => {
                        setFocusedEvent(null);
                        setFocusedHotspot(null);
                      }}
                    />
                  </div>
                  <div className="xl:col-span-6">
                    <FeedPanel
                      items={enrichedFeedItems.slice(0, 40)}
                      translations={translations}
                      translatingIds={translatingIds}
                      onTranslateItem={(item) => translateItems([item])}
                      onTranslateVisibleBatch={translateItems}
                      onLocateOnMap={handleLocateOnMap}
                      onBookmarkItem={handleBookmarkItem}
                      bookmarkedIds={bookmarkedIds}
                      selectedCategory={selectedCategory}
                      onSelectCategory={setSelectedCategory}
                      selectedState={selectedState}
                      onClearState={() => {
                        setSelectedState('all');
                        setFocusedHotspot(null);
                      }}
                      timeWindow={timeWindow}
                      hotspotLabel={focusedHotspot?.nearestTownship || focusedHotspot?.state || null}
                      onClearHotspot={() => setFocusedHotspot(null)}
                      activeKeywords={activeKeywords}
                      translationError={translationError}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Full Map & Feed Workspace */}
            {activeTab === 'map_feed' && snapshot && (
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
                <div className="xl:col-span-7">
                  <TacticalMap
                    events={mergedMapEvents}
                    convergenceHotspots={snapshot.convergenceHotspots}
                    watchZones={effectiveWatchZones}
                    installations={snapshot.militaryInstallations}
                    theme={prefs.theme}
                    mapLayers={prefs.mapLayers}
                    onToggleLayer={(layer) =>
                      updatePrefs((p) => ({
                        ...p,
                        mapLayers: { ...p.mapLayers, [layer]: !p.mapLayers[layer] },
                      }))
                    }
                    selectedCategory={selectedCategory}
                    selectedState={selectedState}
                    onSelectState={setSelectedState}
                    timeWindow={timeWindow}
                    onSelectTimeWindow={setTimeWindow}
                    focusedEvent={focusedEvent}
                    focusedHotspot={focusedHotspot}
                    onSelectHotspot={handleSelectHotspot}
                    onClearFocus={() => {
                      setFocusedEvent(null);
                      setFocusedHotspot(null);
                    }}
                  />
                </div>
                <div className="xl:col-span-5">
                  <FeedPanel
                    items={enrichedFeedItems}
                    translations={translations}
                    translatingIds={translatingIds}
                    onTranslateItem={(item) => translateItems([item])}
                    onTranslateVisibleBatch={translateItems}
                    onLocateOnMap={handleLocateOnMap}
                    onBookmarkItem={handleBookmarkItem}
                    bookmarkedIds={bookmarkedIds}
                    selectedCategory={selectedCategory}
                    onSelectCategory={setSelectedCategory}
                    selectedState={selectedState}
                    onClearState={() => {
                      setSelectedState('all');
                      setFocusedHotspot(null);
                    }}
                    timeWindow={timeWindow}
                    hotspotLabel={focusedHotspot?.nearestTownship || focusedHotspot?.state || null}
                    onClearHotspot={() => setFocusedHotspot(null)}
                    activeKeywords={activeKeywords}
                    translationError={translationError}
                  />
                </div>
              </div>
            )}

            {/* Clustering & Entity Graph View */}
            {activeTab === 'clustering' && snapshot && (
              <ClusteringPanel
                clusters={snapshot.articleClusters}
                convergenceHotspots={snapshot.convergenceHotspots}
                focalPoints={snapshot.focalPoints}
                topActors={snapshot.topActors}
                entityGraph={snapshot.entityGraph}
                onSelectClusterFilter={(state) => {
                  setFocusedHotspot(null);
                  setSelectedState(state);
                  setActiveTab('map_feed');
                }}
                onSelectHotspot={handleSelectHotspot}
              />
            )}

            {/* Encrypted Vault & Local Preferences View */}
            {activeTab === 'vault' && (
              <AnalystVaultPanel
                user={user}
                authBusy={authBusy}
                onSignIn={handleSignIn}
                onSignOut={handleSignOut}
                vaultUnlocked={Boolean(vaultPassphrase)}
                onUnlockVault={handleUnlockVault}
                onLockVault={() => setVaultPassphrase('')}
                vaultError={vaultError}
                incidents={incidents}
                bookmarks={bookmarks}
                watchZones={watchZones}
                pollingLogs={pollingLogs}
                onCreateIncident={handleCreateIncident}
                onToggleIncidentVerified={async (id, verified) => {
                  if (!user) return;
                  await toggleCloudIncidentVerified(user.uid, id, verified);
                  await loadUserCloudData(user.uid, vaultPassphrase);
                }}
                onDeleteIncident={async (id) => {
                  if (!user) return;
                  await deleteCloudIncident(user.uid, id);
                  await loadUserCloudData(user.uid, vaultPassphrase);
                }}
                onDeleteBookmark={async (itemId) => {
                  if (!user) return;
                  await deleteCloudBookmark(user.uid, itemId);
                  await loadUserCloudData(user.uid, vaultPassphrase);
                }}
                onAddWatchZone={async (zone) => {
                  if (!user) return;
                  await saveCloudWatchZone(user.uid, zone);
                  await loadUserCloudData(user.uid, vaultPassphrase);
                }}
                onSeedDefaultZones={async () => {
                  if (!user) return;
                  for (const z of DEFAULT_WATCH_ZONES) {
                    await saveCloudWatchZone(user.uid, z);
                  }
                  await loadUserCloudData(user.uid, vaultPassphrase);
                }}
                onDeleteWatchZone={async (name) => {
                  if (!user) return;
                  await deleteCloudWatchZone(user.uid, name);
                  await loadUserCloudData(user.uid, vaultPassphrase);
                }}
                onRecordPollingLog={async () => {
                  if (!user || !snapshot) return;
                  await saveCloudPollingLog(user.uid, {
                    status: snapshot.sourcesHealth.feedsFailed > 8 ? 'degraded' : 'ok',
                    feedsOk: snapshot.sourcesHealth.feedsOk,
                    feedsFailed: snapshot.sourcesHealth.feedsFailed,
                    itemsCount: snapshot.kpis.totalReports,
                    durationMs: snapshot.cycleDurationMs,
                    agentSummary: (agentReport ?? snapshot.agentHealth).summary,
                  });
                  await loadUserCloudData(user.uid, vaultPassphrase);
                }}
                onSaveVaultPrefs={handleSaveVaultPrefs}
                preferences={prefs}
                onAddKeyword={(kw, cat) => updatePrefs((p) => addKeywordToPrefs(p, kw, cat))}
                onToggleKeyword={(id) => updatePrefs((p) => toggleKeywordInPrefs(p, id))}
                onRemoveKeyword={(id) => updatePrefs((p) => removeKeywordFromPrefs(p, id))}
                onAddCustomFeed={(name, url, lang) =>
                  updatePrefs((p) => addCustomFeedToPrefs(p, name, url, lang))
                }
                onRemoveCustomFeed={(id) => updatePrefs((p) => removeCustomFeedFromPrefs(p, id))}
                snapshot={snapshot}
              />
            )}

            {/* Sources Health & AI Agent View */}
            {activeTab === 'sources' && (
              <SourcesHealthPanel
                snapshot={mergedSnapshot}
                agentReport={agentReport}
                onRunAgentHealth={runAgentHealth}
                agentBusy={agentBusy}
              />
            )}
          </>
        )}
      </main>

      <QuietDigestDrawer
        open={digestOpen}
        onClose={() => setDigestOpen(false)}
        items={digestWindowItems}
        timeWindow={timeWindow}
        onLocateOnMap={handleLocateOnMap}
      />
      <AssistantDrawer open={assistantOpen} onClose={() => setAssistantOpen(false)} />
      <OfflineIndicator savedAt={offlineSavedAt} />
    </div>
  );
}
