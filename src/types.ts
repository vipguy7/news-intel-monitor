export type CategoryId =
  | 'airstrike'
  | 'village_arson'
  | 'military_column'
  | 'artillery_drone'
  | 'humanitarian'
  | 'politics_affairs';

export type SubjectId =
  | 'air_activity'
  | 'scorched_earth'
  | 'ground_movement'
  | 'indirect_fire'
  | 'convergence'
  | 'human_impact';

export type SourceStatus = 'ok' | 'degraded' | 'stale' | 'error' | 'rate_limited' | 'unconfigured';

export interface GeoLocation {
  location: string;
  state: string;
  lat: number;
  lon: number;
  precision: 'township' | 'state' | 'area_rounded';
  privacyDelayed?: boolean;
}

export interface ClassificationResult {
  category: CategoryId;
  categoryLabel: string;
  color: string;
  matchedCategories: CategoryId[];
  severity: number;
  matchedKeywords: string[];
  actors: string[];
  burnedHouses: number | null;
  reportedKilled: number | null;
  sensitiveHumanitarian: boolean;
}

export type TimeWindow = '24h' | '7d' | '14d' | 'all';

export interface MapCluster {
  id: string;
  lat: number;
  lon: number;
  count: number;
  maxSeverity: number;
  color: string;
  state: string;
  events: MapEvent[];
}

export interface FeedItem extends ClassificationResult {
  id: string;
  title: string;
  summary: string;
  url: string;
  published: string;
  sourceName: string;
  sourceTier: string;
  lang: string;
  coverage: string;
  sourceUrl: string;
  originType: 'rss' | 'gdelt' | 'earthquake' | 'manual';
  geo: GeoLocation | null;
  watchlistHits: string[];
  corroborationCount?: number;
  corroboratedSources?: string[];
}

export interface MapEvent {
  id: string;
  origin: 'osint_report' | 'earthquake' | 'manual_log';
  title: string;
  category: CategoryId;
  categoryLabel: string;
  color: string;
  severity: number;
  lat: number;
  lon: number;
  location: string;
  state: string;
  precision: string;
  date: string;
  source: string;
  url: string;
  actors: string[];
  burnedHouses: number | null;
  reportedKilled: number | null;
  summary: string;
  verified?: boolean;
  privacyDelayed?: boolean;
}

export interface ConvergenceHotspot {
  id: string;
  lat: number;
  lon: number;
  nearestTownship: string | null;
  state: string | null;
  distanceKm: number | null;
  eventCount: number;
  signalTypes: string[];
  convergenceScore: number;
}

export interface ArticleCluster {
  id: string;
  label: string;
  category: CategoryId;
  color: string;
  dominantState: string;
  dominantActors: string[];
  keywords: string[];
  itemIds: string[];
  count: number;
  avgSeverity: number;
  latestPublished: string;
  sampleTitle: string;
  burmeseCount: number;
}

export interface FocalPoint {
  entity: string;
  state: string;
  signalCount: number;
  types: string[];
  sampleTitle: string;
}

export interface EntityGraphNode {
  id: string;
  type: 'Event' | 'Place' | 'Organization' | 'Source' | 'Keyword' | 'Fatality' | 'HumanImpact';
  label: string;
  weight: number;
  category?: string;
}

export interface EntityGraphEdge {
  id: string;
  source: string;
  target: string;
  type: 'SOURCED_FROM' | 'LOCATED_IN' | 'INVOLVES_GROUP' | 'MENTIONS' | 'CAUSED_FATALITY' | 'RELATED_TO';
}

export interface EntityGraph {
  schemaVersion: string;
  nodes: EntityGraphNode[];
  edges: EntityGraphEdge[];
}

export interface WatchZone {
  id: string;
  name: string;
  label: string;
  lat: number;
  lon: number;
  radiusKm: number;
}

export interface AoiSitrep extends WatchZone {
  totalEvents: number;
  airstrikes: number;
  villageArson: number;
  militaryColumn: number;
  artilleryDrone: number;
  burnedHouses: number;
  reportedKilled: number;
  riskLevel: 'critical' | 'elevated' | 'watch';
  recentTitles: string[];
}

export interface SubjectAlert {
  subject: SubjectId;
  label: string;
  triggered: boolean;
  count24h: number;
  threshold: number;
  confidence: 'high' | 'medium' | 'low';
  staleSources: string[];
  suppressed: boolean;
  reason: string;
}

export interface SourceRunTelemetry {
  name: string;
  tier: string;
  lang: string;
  status: SourceStatus;
  durationMs: number;
  itemCount: number;
  staleCache: boolean;
  cacheAgeSec: number;
  error?: string;
  sourceUrl?: string;
  coverage?: string;
}

export interface ModelPoolEntryStatus {
  id: string;
  provider: 'gemini' | 'openai';
  model: string;
  label: string;
  configured: boolean;
  callsInWindow: number;
  maxCallsPerWindow: number;
  cooldownRemainingSec: number;
  totalCalls: number;
  totalFailures: number;
  status: 'ready' | 'cooldown' | 'limit_reached' | 'unconfigured';
  lastUsedAt: string | null;
  lastError: string | null;
}

export interface ModelPoolStatus {
  windowMinutes: number;
  activeModels: number;
  totalWindowUsed: number;
  totalWindowLimit: number;
  models: ModelPoolEntryStatus[];
}

export interface AgentHealthReport {
  status: 'healthy' | 'throttled' | 'degraded';
  recommendedPollMs: number;
  upstreamBudgetUsed: number;
  upstreamBudgetLimit: number;
  windowMinutes: number;
  activeBackoffFeeds: string[];
  summary: string;
  generatedAt: string;
  aiEnhanced: boolean;
  rotationPool?: ModelPoolStatus;
}

export interface DailyTimelinePoint {
  date: string;
  airstrike: number;
  village_arson: number;
  military_column: number;
  artillery_drone: number;
  humanitarian: number;
  politics_affairs: number;
  total: number;
  burnedHouses: number;
  reportedKilled: number;
}

export interface StateBreakdownRow {
  state: string;
  total: number;
  airstrike: number;
  village_arson: number;
  military_column: number;
  artillery_drone: number;
  humanitarian: number;
  burnedHouses: number;
  reportedKilled: number;
  escalationScore: number;
}

export interface EarthquakeEvent {
  id: string;
  title: string;
  magnitude: number;
  latitude: number;
  longitude: number;
  depthKm: number;
  time: string;
  url: string;
}

export interface MilitaryInstallation {
  name: string;
  type: 'airbase' | 'command_hq';
  state: string;
  lat: number;
  lon: number;
  notes: string;
}

export interface DashboardSnapshot {
  timestamp: string;
  cycleDurationMs: number;
  fromCache: boolean;
  cacheAgeSec: number;
  kpis: {
    airstrikes: number;
    villageArson: number;
    militaryColumns: number;
    artilleryDrone: number;
    humanitarian: number;
    totalReports: number;
    geolocatedEvents: number;
    earthquakes: number;
    convergenceZones: number;
    clustersCount: number;
    burmeseNativeCount: number;
  };
  impactTotals: {
    burnedHousesTotal: number;
    killedTotal: number;
    activeWatchZonesAlert: number;
    convergenceZones: number;
  };
  subjectAlerts: SubjectAlert[];
  stateBreakdown: StateBreakdownRow[];
  dailyTimeline: DailyTimelinePoint[];
  feedItems: FeedItem[];
  mapEvents: MapEvent[];
  convergenceHotspots: ConvergenceHotspot[];
  articleClusters: ArticleCluster[];
  focalPoints: FocalPoint[];
  topActors: Array<{ actor: string; count: number }>;
  aoiSitreps: AoiSitrep[];
  entityGraph: EntityGraph;
  earthquakes: EarthquakeEvent[];
  militaryInstallations: MilitaryInstallation[];
  sourcesHealth: {
    totalFeeds: number;
    feedsOk: number;
    feedsDegraded: number;
    feedsFailed: number;
    staleCount: number;
    runs: SourceRunTelemetry[];
    xOsintSources: Array<{
      id: string;
      name: string;
      handle: string;
      url: string;
      coverage: string;
      tier: string;
      role: string;
    }>;
    telegramCandidates: Array<{
      name: string;
      handle: string;
      url: string;
      lang: string;
      coverage: string;
      tier: string;
    }>;
    sourceCatalog: Array<{
      id: string;
      name: string;
      url: string;
      kind: string;
      status: string;
      note: string;
    }>;
  };
  agentHealth: AgentHealthReport;
}

export interface TranslatedArticle {
  id: string;
  titleMy: string;
  summaryMy: string;
  cached: boolean;
  model: string;
}

export interface CipherEnvelope {
  v: 1;
  alg: 'AES-GCM-256';
  iv: string;
  salt: string;
  ct: string;
}

export interface IncidentPayload {
  title: string;
  township: string;
  lat: number | null;
  lon: number | null;
  burnedHouses: number;
  casualties: number;
  actors: string[];
  sourceNote: string;
  sourceUrl: string;
}

export interface StoredIncident {
  id: string;
  category: CategoryId;
  state: string;
  eventDate: string;
  verified: boolean;
  cipherEnvelope: string;
  decrypted?: IncidentPayload;
  createdAt?: string;
}

export interface BookmarkPayload {
  title: string;
  summary: string;
  source: string;
  url: string;
  published: string;
  location: string;
  analystNote: string;
}

export interface StoredBookmark {
  id: string;
  itemId: string;
  category: CategoryId;
  cipherEnvelope: string;
  decrypted?: BookmarkPayload;
  createdAt?: string;
}

export interface WatchlistKeyword {
  id: string;
  keyword: string;
  category: CategoryId | 'custom';
  enabled: boolean;
  createdAt: string;
}

export interface CustomFeed {
  id: string;
  name: string;
  url: string;
  lang: 'en' | 'my' | 'th';
  enabled: boolean;
  createdAt: string;
}

export interface UserPreferences {
  theme: 'dark' | 'light';
  autoTranslateBurmese: boolean;
  pollingEnabled: boolean;
  pollingIntervalMs: number;
  pushAlertsEnabled: boolean;
  pushAlertCategories: CategoryId[];
  languageMode: 'en-ui-my-news' | 'en-only';
  mapLayers: {
    incidents: boolean;
    convergence: boolean;
    watchZones: boolean;
    installations: boolean;
    earthquakes: boolean;
  };
  keywords: WatchlistKeyword[];
  customFeeds: CustomFeed[];
}

export interface PollingLogEntry {
  id: string;
  status: 'ok' | 'degraded' | 'rate_limited' | 'error';
  feedsOk: number;
  feedsFailed: number;
  itemsCount: number;
  durationMs: number;
  agentSummary: string;
  createdAt: string;
}
