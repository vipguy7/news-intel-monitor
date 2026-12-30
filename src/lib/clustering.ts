import type {
  AoiSitrep,
  ArticleCluster,
  CategoryId,
  ConvergenceHotspot,
  EntityGraph,
  EntityGraphEdge,
  EntityGraphNode,
  FeedItem,
  FocalPoint,
  MapCluster,
  MapEvent,
  SourceRunTelemetry,
  SubjectAlert,
  SubjectId,
  TimeWindow,
} from '../types.ts';
import { MYANMAR_CATEGORIES } from './classifier.ts';
import { nearestTownship } from './gazetteer.ts';

function shortHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/**
 * Multi-domain geo-convergence detection (ported from engine.py detect_convergence).
 * Groups signals into grid cells and scores cells combining multiple signal types.
 */
export function detectConvergence(
  events: Array<{ lat: number; lon: number; type: string; weight?: number }>,
  resolution = 0.65,
  minTypes = 2,
  minTotal = 2
): ConvergenceHotspot[] {
  const cells = new Map<
    string,
    { latSum: number; lonSum: number; count: number; score: number; types: Set<string> }
  >();

  for (const ev of events) {
    if (!Number.isFinite(ev.lat) || !Number.isFinite(ev.lon)) continue;
    const gx = Math.floor(ev.lat / resolution);
    const gy = Math.floor(ev.lon / resolution);
    const key = `${gx}:${gy}`;
    let cell = cells.get(key);
    if (!cell) {
      cell = { latSum: 0, lonSum: 0, count: 0, score: 0, types: new Set() };
      cells.set(key, cell);
    }
    cell.latSum += ev.lat;
    cell.lonSum += ev.lon;
    cell.count += 1;
    cell.score += ev.weight ?? 1.0;
    cell.types.add(ev.type);
  }

  const out: ConvergenceHotspot[] = [];
  for (const [key, cell] of cells.entries()) {
    if (cell.types.size < minTypes || cell.count < minTotal) continue;
    const lat = Math.round((cell.latSum / cell.count) * 1000) / 1000;
    const lon = Math.round((cell.lonSum / cell.count) * 1000) / 1000;
    const near = nearestTownship(lat, lon);
    out.push({
      id: `conv-${shortHash(key)}`,
      lat,
      lon,
      nearestTownship: near ? near.name : null,
      state: near ? near.state : null,
      distanceKm: near ? near.distanceKm : null,
      eventCount: cell.count,
      signalTypes: Array.from(cell.types).sort(),
      convergenceScore: Math.round(cell.score * (1 + (cell.types.size - 1) * 0.35) * 10) / 10,
    });
  }

  return out.sort((a, b) => b.convergenceScore - a.convergenceScore).slice(0, 12);
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'after', 'over', 'into',
  'amid', 'near', 'says', 'said', 'have', 'has', 'are', 'was', 'were', 'been',
  'will', 'more', 'about', 'than', 'also', 'report', 'reports', 'myanmar', 'burma',
  'news', 'state', 'region', 'township', 'area', 'people', 'killed', 'attack',
]);

function tokenize(text: string): Set<string> {
  const cleaned = text.toLowerCase().replace(/[^\w\u1000-\u109F\s-]/g, ' ');
  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
  return new Set(tokens);
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) {
    if (b.has(x)) inter += 1;
  }
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

/**
 * Topic & geographic clustering for news insight discovery.
 * Groups articles sharing state + category or high token similarity (Jaccard >= 0.24).
 */
export function clusterArticles(items: FeedItem[]): ArticleCluster[] {
  const groups: Array<{
    state: string;
    category: CategoryId;
    items: FeedItem[];
    tokenBag: Set<string>;
  }> = [];

  for (const item of items) {
    const state = item.geo?.state || 'National';
    const tokens = tokenize(`${item.title} ${item.matchedKeywords.join(' ')}`);

    let matchedGroup: (typeof groups)[number] | null = null;
    let bestSim = 0;

    for (const g of groups) {
      if (g.state === state && g.category === item.category) {
        matchedGroup = g;
        break;
      }
      if (g.category === item.category) {
        const sim = jaccard(tokens, g.tokenBag);
        if (sim >= 0.28 && sim > bestSim) {
          bestSim = sim;
          matchedGroup = g;
        }
      }
    }

    if (matchedGroup) {
      matchedGroup.items.push(item);
      for (const t of tokens) matchedGroup.tokenBag.add(t);
    } else {
      groups.push({ state, category: item.category, items: [item], tokenBag: tokens });
    }
  }

  return groups
    .map((g) => {
      const actorCounts = new Map<string, number>();
      const kwCounts = new Map<string, number>();
      let sevSum = 0;
      let burmeseCount = 0;
      let latest = '';

      for (const it of g.items) {
        sevSum += it.severity;
        if (it.lang === 'my') burmeseCount += 1;
        if (it.published > latest) latest = it.published;
        for (const a of it.actors) actorCounts.set(a, (actorCounts.get(a) || 0) + 1);
        for (const k of it.matchedKeywords) kwCounts.set(k, (kwCounts.get(k) || 0) + 1);
      }

      const catMeta = MYANMAR_CATEGORIES[g.category];
      const topActors = Array.from(actorCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([k]) => k);
      const topKws = Array.from(kwCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([k]) => k);

      return {
        id: `cl-${shortHash(`${g.state}-${g.category}-${g.items[0].id}`)}`,
        label: `${g.state} · ${catMeta.shortLabel}`,
        category: g.category,
        color: catMeta.color,
        dominantState: g.state,
        dominantActors: topActors,
        keywords: topKws,
        itemIds: g.items.map((it) => it.id),
        count: g.items.length,
        avgSeverity: Math.round((sevSum / g.items.length) * 10) / 10,
        latestPublished: latest,
        sampleTitle: g.items[0].title,
        burmeseCount,
      };
    })
    .sort((a, b) => b.count * b.avgSeverity - a.count * a.avgSeverity)
    .slice(0, 14);
}

/**
 * Detects township focal points receiving 2+ signals in the active window.
 */
export function detectFocalPoints(items: FeedItem[], minSignals = 2): FocalPoint[] {
  const byTownship = new Map<
    string,
    { state: string; count: number; types: Set<string>; sampleTitle: string }
  >();

  for (const item of items) {
    if (!item.geo || item.geo.precision === 'state') continue;
    const key = item.geo.location;
    let entry = byTownship.get(key);
    if (!entry) {
      entry = {
        state: item.geo.state,
        count: 0,
        types: new Set(),
        sampleTitle: item.title,
      };
      byTownship.set(key, entry);
    }
    entry.count += 1;
    entry.types.add(item.category);
  }

  return Array.from(byTownship.entries())
    .filter(([, v]) => v.count >= minSignals)
    .map(([entity, v]) => ({
      entity,
      state: v.state,
      signalCount: v.count,
      types: Array.from(v.types),
      sampleTitle: v.sampleTitle,
    }))
    .sort((a, b) => b.signalCount - a.signalCount)
    .slice(0, 10);
}

/**
 * Builds a Neo4j-ready entity graph from current feed items.
 */
export function buildEntityGraph(items: FeedItem[], limit = 60): EntityGraph {
  const nodes = new Map<string, EntityGraphNode>();
  const edges = new Map<string, EntityGraphEdge>();

  const addNode = (
    type: EntityGraphNode['type'],
    label: string,
    weight = 1,
    category?: string
  ): string => {
    const clean = label.trim();
    if (!clean) return '';
    const id = `${type.toLowerCase()}:${shortHash(clean.toLowerCase())}`;
    const existing = nodes.get(id);
    if (existing) {
      existing.weight = Math.round((existing.weight + weight) * 10) / 10;
    } else {
      nodes.set(id, { id, type, label: clean.slice(0, 80), weight, category });
    }
    return id;
  };

  const addEdge = (source: string, type: EntityGraphEdge['type'], target: string) => {
    if (!source || !target || source === target) return;
    const id = `${source}|${type}|${target}`;
    if (!edges.has(id)) {
      edges.set(id, { id, source, target, type });
    }
  };

  for (const item of items.slice(0, 80)) {
    const eventId = addNode('Event', item.title, 1, item.category);
    const sourceId = addNode('Source', item.sourceName);
    addEdge(eventId, 'SOURCED_FROM', sourceId);

    if (item.geo?.location) {
      const placeId = addNode('Place', item.geo.location, 1.2);
      addEdge(eventId, 'LOCATED_IN', placeId);
    }
    for (const actor of item.actors.slice(0, 4)) {
      const actorId = addNode('Organization', actor, 1.5);
      addEdge(eventId, 'INVOLVES_GROUP', actorId);
    }
    if (item.reportedKilled && item.reportedKilled > 0) {
      const fatId = addNode('Fatality', `${item.reportedKilled} reported killed`, Math.min(item.reportedKilled, 6));
      addEdge(eventId, 'CAUSED_FATALITY', fatId);
    }
    if (item.burnedHouses && item.burnedHouses > 0) {
      const impId = addNode('HumanImpact', `${item.burnedHouses} homes burned`, Math.min(item.burnedHouses / 5, 6));
      addEdge(eventId, 'RELATED_TO', impId);
    }
  }

  const ranked = Array.from(nodes.values())
    .sort((a, b) => b.weight - a.weight)
    .slice(0, limit);
  const allowed = new Set(ranked.map((n) => n.id));
  const keptEdges = Array.from(edges.values()).filter((e) => allowed.has(e.source) && allowed.has(e.target));

  return {
    schemaVersion: '1.0',
    nodes: ranked,
    edges: keptEdges,
  };
}

/**
 * Exports an entity graph as an Obsidian Canvas-compatible JSON object.
 */
export function exportEntityGraphToCanvas(graph: EntityGraph): string {
  const colorMap: Record<EntityGraphNode['type'], string> = {
    Event: '1',
    Place: '4',
    Organization: '3',
    Source: '5',
    Keyword: '2',
    Fatality: '6',
    HumanImpact: '6',
  };
  const nodes = graph.nodes.map((node, index) => ({
    id: node.id.replace(/:/g, '-'),
    type: 'text',
    text: `${node.type}\n${node.label}\nWeight: ${node.weight}`,
    x: (index % 5) * 260,
    y: Math.floor(index / 5) * 150,
    width: 220,
    height: 110,
    color: colorMap[node.type] || '2',
  }));
  const edges = graph.edges.map((edge) => ({
    id: edge.id.replace(/[:|]/g, '-'),
    fromNode: edge.source.replace(/:/g, '-'),
    toNode: edge.target.replace(/:/g, '-'),
    label: edge.type,
  }));
  return JSON.stringify({ nodes, edges }, null, 2);
}

/**
 * Builds the 6 subject-level 24-hour freshness-aware alert evaluations.
 */
export function buildSubjectAlerts(params: {
  feedItems: FeedItem[];
  convergenceHotspots: ConvergenceHotspot[];
  aoiSitreps: AoiSitrep[];
  sourceRuns: SourceRunTelemetry[];
  now?: Date;
}): SubjectAlert[] {
  const now = params.now ?? new Date();
  const isRecent = (item: FeedItem) => {
    const ms = Date.parse(item.published);
    if (Number.isNaN(ms)) return false;
    const age = (now.getTime() - ms) / 1000;
    return age >= -3600 && age <= 86400;
  };

  const okFeeds = params.sourceRuns.filter((r) => r.status === 'ok').length;
  const staleNames = params.sourceRuns.filter((r) => r.staleCache).map((r) => r.name);
  const degradedCount = params.sourceRuns.filter((r) => r.status === 'degraded' || r.status === 'error' || r.status === 'rate_limited').length;
  const allUnavailable = params.sourceRuns.length > 0 && okFeeds === 0 && staleNames.length === 0;

  const recentItems = params.feedItems.filter(isRecent);

  const defs: Array<{
    subject: SubjectId;
    label: string;
    threshold: number;
    count: number;
  }> = [
    {
      subject: 'air_activity',
      label: 'Air Activity',
      threshold: 1,
      count: recentItems.filter((i) => i.category === 'airstrike').length,
    },
    {
      subject: 'scorched_earth',
      label: 'Scorched Earth',
      threshold: 1,
      count: recentItems.filter((i) => i.category === 'village_arson').length,
    },
    {
      subject: 'ground_movement',
      label: 'Ground Movement',
      threshold: 2,
      count: recentItems.filter((i) => i.category === 'military_column').length,
    },
    {
      subject: 'indirect_fire',
      label: 'Indirect Fire',
      threshold: 2,
      count: recentItems.filter((i) => i.category === 'artillery_drone').length,
    },
    {
      subject: 'convergence',
      label: 'Convergence Hotspots',
      threshold: 1,
      count: params.convergenceHotspots.filter((c) => c.convergenceScore >= 2.5).length,
    },
    {
      subject: 'human_impact',
      label: 'Humanitarian Impact',
      threshold: 1,
      count:
        recentItems.filter((i) => i.category === 'humanitarian').length +
        params.aoiSitreps.filter((z) => z.riskLevel === 'critical').length,
    },
  ];

  return defs.map((d) => {
    const suppressed = allUnavailable;
    const triggered = d.count >= d.threshold && !suppressed;
    const confidence: SubjectAlert['confidence'] = suppressed
      ? 'low'
      : staleNames.length > 0 || degradedCount > params.sourceRuns.length * 0.4
      ? 'medium'
      : 'high';

    return {
      subject: d.subject,
      label: d.label,
      triggered,
      count24h: d.count,
      threshold: d.threshold,
      confidence,
      staleSources: staleNames.slice(0, 4),
      suppressed,
      reason: suppressed
        ? 'All upstream feeds unavailable in this cycle'
        : staleNames.length > 0
        ? `Includes ${staleNames.length} cached source(s)`
        : 'Fresh feed window evaluated',
    };
  });
}

export function exportMapEventsCsv(events: MapEvent[]): string {
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const header = [
    'id', 'origin', 'date', 'category', 'severity', 'location', 'state',
    'lat', 'lon', 'burned_houses', 'reported_killed', 'actors', 'source', 'title', 'url',
  ].join(',');
  const rows = events.map((ev) =>
    [
      ev.id, ev.origin, ev.date, ev.category, ev.severity, ev.location, ev.state,
      ev.lat, ev.lon, ev.burnedHouses ?? 0, ev.reportedKilled ?? 0,
      ev.actors.join('; '), ev.source, ev.title, ev.url,
    ].map(esc).join(',')
  );
  return [header, ...rows].join('\n');
}

/**
 * Checks whether an ISO timestamp falls inside the selected lookback window.
 */
export function isWithinTimeWindow(
  isoDate: string,
  window: TimeWindow,
  nowMs = Date.now()
): boolean {
  if (window === 'all') return true;
  const ts = Date.parse(isoDate);
  if (Number.isNaN(ts)) return false;
  const hours = window === '24h' ? 24 : window === '7d' ? 24 * 7 : 24 * 14;
  return nowMs - ts <= hours * 3_600_000 && ts <= nowMs + 3_600_000;
}

/**
 * Cross-references articles by location/category + title token similarity
 * across distinct outlets to highlight multi-source corroborated events.
 */
export function annotateCorroboration(items: FeedItem[]): FeedItem[] {
  const tokenSets = items.map((it) => tokenize(it.title));
  return items.map((item, idx) => {
    const distinctSources = new Set<string>([item.sourceName]);
    const tsA = Date.parse(item.published);
    for (let j = 0; j < items.length; j++) {
      if (idx === j) continue;
      const other = items[j];
      if (other.sourceName === item.sourceName) continue;
      const tsB = Date.parse(other.published);
      if (!Number.isNaN(tsA) && !Number.isNaN(tsB) && Math.abs(tsA - tsB) > 48 * 3_600_000) {
        continue;
      }
      const sameCategory = other.category === item.category;
      const sameTownship =
        Boolean(item.geo?.location && other.geo?.location && item.geo.location === other.geo.location);
      const sim = jaccard(tokenSets[idx], tokenSets[j]);
      if ((sameCategory && sameTownship) || sim >= 0.38) {
        distinctSources.add(other.sourceName);
      }
    }
    return {
      ...item,
      corroborationCount: distinctSources.size,
      corroboratedSources: Array.from(distinctSources),
    };
  });
}

/**
 * Spatial grid clustering for low-zoom Google Map readability.
 * At zoom >= 8, returns individual single-event clusters.
 */
export function clusterMapEvents(events: MapEvent[], zoom: number): MapCluster[] {
  if (zoom >= 8) {
    return events.map((ev) => ({
      id: ev.id,
      lat: ev.lat,
      lon: ev.lon,
      count: 1,
      maxSeverity: ev.severity,
      color: ev.color,
      state: ev.state,
      events: [ev],
    }));
  }

  const cellDeg = zoom <= 5 ? 1.6 : zoom === 6 ? 1.0 : 0.55;
  const buckets = new Map<string, MapEvent[]>();

  for (const ev of events) {
    const r = Math.floor(ev.lat / cellDeg);
    const c = Math.floor(ev.lon / cellDeg);
    const key = `${r}:${c}`;
    const list = buckets.get(key) ?? [];
    list.push(ev);
    buckets.set(key, list);
  }

  const clusters: MapCluster[] = [];
  for (const [key, list] of buckets.entries()) {
    const lat = list.reduce((sum, e) => sum + e.lat, 0) / list.length;
    const lon = list.reduce((sum, e) => sum + e.lon, 0) / list.length;
    const top = list.reduce((best, cur) => (cur.severity > best.severity ? cur : best), list[0]);
    clusters.push({
      id: list.length === 1 ? list[0].id : `cluster-${key}`,
      lat: Math.round(lat * 1000) / 1000,
      lon: Math.round(lon * 1000) / 1000,
      count: list.length,
      maxSeverity: top.severity,
      color: top.color,
      state: top.state,
      events: list,
    });
  }
  return clusters;
}
