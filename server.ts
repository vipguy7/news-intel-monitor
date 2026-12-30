import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import dns from 'dns/promises';
import net from 'net';
import { XMLParser } from 'fast-xml-parser';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import {
  MYANMAR_RSS_FEEDS,
  TELEGRAM_CANDIDATE_SOURCES,
  X_OSINT_SOURCES,
  type FeedDefinition,
} from './src/lib/sources.ts';
import {
  DEFAULT_WATCH_ZONES,
  MILITARY_INSTALLATIONS,
  STATES_REGIONS,
  aoiContains,
  geolocateText,
  isInMyanmarBbox,
} from './src/lib/gazetteer.ts';
import { classifyMyanmarEvent, isBurmeseText, isMyanmarRelevant } from './src/lib/classifier.ts';
import {
  buildEntityGraph,
  buildSubjectAlerts,
  clusterArticles,
  detectConvergence,
  detectFocalPoints,
  exportEntityGraphToCanvas,
  exportMapEventsCsv,
} from './src/lib/clustering.ts';
import {
  consumeBudget,
  recommendPollIntervalMs,
  recordCircuitFailure,
  shouldSkipCircuit,
  type BudgetState,
  type FeedCircuitState,
} from './src/lib/agentPolicy.ts';
import {
  ModelRotator,
  type AiProvider,
  type RotatableModelSpec,
} from './src/lib/modelRouter.ts';
import type {
  AgentHealthReport,
  AoiSitrep,
  DailyTimelinePoint,
  DashboardSnapshot,
  EarthquakeEvent,
  FeedItem,
  MapEvent,
  SourceRunTelemetry,
  StateBreakdownRow,
} from './src/types.ts';

const PORT = Number.parseInt(process.env.PORT || '3000', 10);
const isProduction = process.env.NODE_ENV === 'production';

// Initialize server-side Gemini & OpenAI clients (keys stay strictly on the server)
const geminiApiKey = process.env.GEMINI_API_KEY || '';
const openaiApiKey = process.env.OPENAI_API_KEY || '';
const ai = geminiApiKey
  ? new GoogleGenAI({
      apiKey: geminiApiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

const availableProviders: Record<AiProvider, boolean> = {
  gemini: Boolean(ai),
  openai: Boolean(openaiApiKey),
};
const modelRotator = new ModelRotator();

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  trimValues: true,
});

// ---------------------------------------------------------------------------
// In-Memory Pools, Circuit Breakers & Caches (Protects Free-Tier Quotas)
// ---------------------------------------------------------------------------
const UPSTREAM_REFRESH_TTL_MS = 120_000; // Refresh external feeds every 2 min
const FORCE_REFRESH_COOLDOWN_MS = 20_000; // Prevent hammering on force refresh

const feedCircuits = new Map<string, FeedCircuitState>();
const feedCache = new Map<string, { items: FeedItem[]; fetchedAt: number; durationMs: number }>();
const translationCache = new Map<string, { titleMy: string; summaryMy: string; model: string }>();

let aiBudget: BudgetState = {
  timestamps: [],
  windowMs: 10 * 60 * 1000,
  maxCalls: 100,
};

let snapshotCache: DashboardSnapshot | null = null;
let lastUpstreamFetchMs = 0;
let refreshInFlight: Promise<DashboardSnapshot> | null = null;
let lastAgentNarrative: { summary: string; generatedAt: string; aiEnhanced: boolean; model?: string } | null = null;
let lastAgentNarrativeMs = 0;

interface RotationTaskOptions {
  systemInstruction: string;
  input: string;
  jsonArraySchema?: Record<string, unknown>;
}

async function callSingleModel(spec: RotatableModelSpec, opts: RotationTaskOptions): Promise<string> {
  if (spec.provider === 'gemini') {
    if (!ai) throw new Error('Gemini API key not configured');
    const interaction = await ai.interactions.create({
      model: spec.model,
      store: false,
      system_instruction: opts.systemInstruction,
      input: opts.input,
      generation_config: { thinking_level: 'low' },
      ...(opts.jsonArraySchema
        ? {
            response_format: {
              type: 'text' as const,
              mime_type: 'application/json' as const,
              schema: opts.jsonArraySchema,
            },
          }
        : {}),
    });
    const out = interaction.output_text?.trim();
    if (!out) throw new Error(`Empty response from ${spec.model}`);
    return out;
  }

  // OpenAI Chat Completions (server-side fetch, no extra dependency)
  if (!openaiApiKey) throw new Error('OpenAI API key not configured');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 18_000);
  try {
    const sys = opts.jsonArraySchema
      ? `${opts.systemInstruction}\nReturn a JSON object with a single key "items" containing the JSON array.`
      : opts.systemInstruction;
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${openaiApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: spec.model,
        messages: [
          { role: 'system', content: sys },
          { role: 'user', content: opts.input },
        ],
        ...(opts.jsonArraySchema ? { response_format: { type: 'json_object' } } : {}),
        max_completion_tokens: 4096,
      }),
    });
    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      throw new Error(`OpenAI HTTP ${response.status}: ${errBody.slice(0, 140)}`);
    }
    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const out = payload.choices?.[0]?.message?.content?.trim();
    if (!out) throw new Error(`Empty response from ${spec.model}`);
    return out;
  } finally {
    clearTimeout(timer);
  }
}

async function runWithModelRotation(opts: RotationTaskOptions): Promise<{
  text: string;
  model: string;
  provider: AiProvider;
  attempts: number;
}> {
  const attempted = new Set<string>();
  const errors: string[] = [];

  for (let i = 0; i < 6; i++) {
    const candidates = modelRotator.getCandidates(availableProviders, attempted);
    if (candidates.length === 0) break;
    const spec = candidates[0];
    attempted.add(spec.id);
    try {
      const text = await callSingleModel(spec, opts);
      modelRotator.recordSuccess(spec.id);
      return { text, model: spec.model, provider: spec.provider, attempts: i + 1 };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      modelRotator.recordFailure(spec.id, msg);
      errors.push(`${spec.model}: ${msg}`);
    }
  }

  throw new Error(
    errors.length > 0
      ? `All available free-tier models are temporarily limited (${errors.slice(0, 2).join('; ')})`
      : 'No AI models are currently available (all configured models are in cooldown or at limit).'
  );
}

// ---------------------------------------------------------------------------
// Helpers & Input Sanitization
// ---------------------------------------------------------------------------
function safeHttpUrl(raw: unknown): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
    return '';
  } catch {
    return '';
  }
}

function cleanText(raw: unknown, maxLen = 300): string {
  if (!raw) return '';
  const str = typeof raw === 'string' ? raw : typeof raw === 'object' ? String((raw as Record<string, unknown>)['#text'] ?? '') : String(raw);
  const stripped = str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return stripped.length > maxLen ? `${stripped.slice(0, maxLen - 1).trim()}…` : stripped;
}

function makeItemId(prefix: string, title: string, url: string): string {
  return `${prefix}-${crypto.createHash('sha256').update(`${prefix}|${title}|${url}`).digest('hex').slice(0, 12)}`;
}

function parseIsoDate(raw: unknown): string {
  const str = String(raw || '').trim();
  if (!str) return new Date().toISOString();
  const parsed = Date.parse(str);
  if (Number.isNaN(parsed)) return new Date().toISOString();
  return new Date(parsed).toISOString();
}

function extractEntries(parsedXml: Record<string, unknown>): Array<Record<string, unknown>> {
  const rss = parsedXml.rss as Record<string, unknown> | undefined;
  const channel = rss?.channel as Record<string, unknown> | undefined;
  if (channel?.item) {
    return Array.isArray(channel.item)
      ? (channel.item as Array<Record<string, unknown>>)
      : [channel.item as Record<string, unknown>];
  }
  const feed = parsedXml.feed as Record<string, unknown> | undefined;
  if (feed?.entry) {
    return Array.isArray(feed.entry)
      ? (feed.entry as Array<Record<string, unknown>>)
      : [feed.entry as Record<string, unknown>];
  }
  return [];
}

function extractEntryLink(entry: Record<string, unknown>): string {
  const link = entry.link;
  if (typeof link === 'string') return safeHttpUrl(link);
  if (Array.isArray(link)) {
    const first = link.find((l) => typeof l === 'object' && l && '@_href' in l) as Record<string, unknown> | undefined;
    if (first) return safeHttpUrl(first['@_href']);
    return safeHttpUrl(link[0]);
  }
  if (link && typeof link === 'object' && '@_href' in link) {
    return safeHttpUrl((link as Record<string, unknown>)['@_href']);
  }
  return '';
}

function isPrivateOrReservedIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) {
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast/reserved
    return false;
  }
  if (family === 6) {
    const norm = ip.toLowerCase();
    if (norm === '::1' || norm === '::') return true;
    if (norm.startsWith('fc') || norm.startsWith('fd')) return true; // ULA
    if (norm.startsWith('fe80:')) return true; // link-local
    if (norm.startsWith('::ffff:')) {
      return isPrivateOrReservedIp(norm.slice(7));
    }
    return false;
  }
  return true;
}

async function assertPublicFeedUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http:// and https:// RSS URLs are allowed.');
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Local or internal hostnames are blocked.');
  }
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) throw new Error('Private IP addresses are blocked.');
    return parsed;
  }
  const records = await dns.lookup(host, { all: true });
  if (!records.length || records.some((r) => isPrivateOrReservedIp(r.address))) {
    throw new Error('Host resolves to a restricted IP address.');
  }
  return parsed;
}

async function fetchWithTimeout(
  url: string,
  timeoutMs = 8000,
  redirect: RequestRedirect = 'follow'
): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      redirect,
      headers: {
        'User-Agent': 'MyanmarConflictMonitor/1.0 (+OSINT Situational Awareness)',
        Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, application/json;q=0.9',
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchSingleFeed(feed: FeedDefinition): Promise<{
  items: FeedItem[];
  telemetry: SourceRunTelemetry;
}> {
  const started = Date.now();
  const circuit = feedCircuits.get(feed.name);
  const cached = feedCache.get(feed.name);
  const cacheAgeSec = cached ? Math.round((Date.now() - cached.fetchedAt) / 1000) : 0;

  if (shouldSkipCircuit(circuit)) {
    return {
      items: cached?.items ?? [],
      telemetry: {
        name: feed.name,
        tier: feed.tier,
        lang: feed.lang,
        status: cached ? 'stale' : 'rate_limited',
        durationMs: 0,
        itemCount: cached?.items.length ?? 0,
        staleCache: Boolean(cached),
        cacheAgeSec,
        error: circuit?.lastError || 'Circuit breaker open (backing off)',
        sourceUrl: feed.sourceUrl,
        coverage: feed.coverage,
      },
    };
  }

  try {
    const res = await fetchWithTimeout(feed.url, 8000);
    if (res.status === 429) {
      feedCircuits.set(feed.name, recordCircuitFailure(circuit, 'HTTP 429 rate limited'));
      return {
        items: cached?.items ?? [],
        telemetry: {
          name: feed.name,
          tier: feed.tier,
          lang: feed.lang,
          status: cached ? 'stale' : 'rate_limited',
          durationMs: Date.now() - started,
          itemCount: cached?.items.length ?? 0,
          staleCache: Boolean(cached),
          cacheAgeSec,
          error: 'Upstream rate limit (429)',
          sourceUrl: feed.sourceUrl,
          coverage: feed.coverage,
        },
      };
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const xml = await res.text();
    const parsed = xmlParser.parse(xml) as Record<string, unknown>;
    const rawEntries = extractEntries(parsed).slice(0, 22);

    const items: FeedItem[] = [];
    for (const entry of rawEntries) {
      const title = cleanText(entry.title, 220);
      if (!title) continue;
      const summary = cleanText(entry.description ?? entry.summary ?? entry['content:encoded'], 320);
      const url = extractEntryLink(entry);
      if (feed.relevanceFilter && !isMyanmarRelevant(`${title} ${summary}`)) {
        continue;
      }

      const cls = classifyMyanmarEvent(title, summary);
      const geo = geolocateText(`${title} ${summary}`, cls.sensitiveHumanitarian);
      const detectedLang = isBurmeseText(title) ? 'my' : feed.lang;

      items.push({
        id: makeItemId('rss', title, url),
        title,
        summary,
        url,
        published: parseIsoDate(entry.pubDate ?? entry.published ?? entry.updated),
        sourceName: feed.name,
        sourceTier: feed.tier,
        lang: detectedLang,
        coverage: feed.coverage,
        sourceUrl: feed.sourceUrl,
        originType: 'rss',
        ...cls,
        geo,
        watchlistHits: [],
      });
    }

    const durationMs = Date.now() - started;
    feedCircuits.delete(feed.name);
    feedCache.set(feed.name, { items, fetchedAt: Date.now(), durationMs });

    return {
      items,
      telemetry: {
        name: feed.name,
        tier: feed.tier,
        lang: feed.lang,
        status: 'ok',
        durationMs,
        itemCount: items.length,
        staleCache: false,
        cacheAgeSec: 0,
        sourceUrl: feed.sourceUrl,
        coverage: feed.coverage,
      },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Fetch error';
    feedCircuits.set(feed.name, recordCircuitFailure(circuit, message));
    return {
      items: cached?.items ?? [],
      telemetry: {
        name: feed.name,
        tier: feed.tier,
        lang: feed.lang,
        status: cached ? 'stale' : 'error',
        durationMs: Date.now() - started,
        itemCount: cached?.items.length ?? 0,
        staleCache: Boolean(cached),
        cacheAgeSec,
        error: message,
        sourceUrl: feed.sourceUrl,
        coverage: feed.coverage,
      },
    };
  }
}

async function fetchUsgsEarthquakes(): Promise<{ quakes: EarthquakeEvent[]; telemetry: SourceRunTelemetry }> {
  const started = Date.now();
  const url = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson';
  try {
    const res = await fetchWithTimeout(url, 7000);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as {
      features?: Array<{
        id?: string;
        properties?: { title?: string; mag?: number; time?: number; url?: string };
        geometry?: { coordinates?: [number, number, number] };
      }>;
    };
    const quakes: EarthquakeEvent[] = [];
    for (const f of data.features || []) {
      const coords = f.geometry?.coordinates;
      if (!coords || coords.length < 2) continue;
      const [lon, lat, depth = 0] = coords;
      if (!isInMyanmarBbox(lat, lon)) continue;
      quakes.push({
        id: `eq-${f.id || Math.random().toString(36).slice(2)}`,
        title: cleanText(f.properties?.title || 'Myanmar Region Earthquake', 160),
        magnitude: Number(f.properties?.mag ?? 0),
        latitude: lat,
        longitude: lon,
        depthKm: Math.round(depth * 10) / 10,
        time: new Date(f.properties?.time ?? Date.now()).toISOString(),
        url: safeHttpUrl(f.properties?.url),
      });
    }
    return {
      quakes,
      telemetry: {
        name: 'USGS Earthquakes',
        tier: 'wire',
        lang: 'en',
        status: 'ok',
        durationMs: Date.now() - started,
        itemCount: quakes.length,
        staleCache: false,
        cacheAgeSec: 0,
        sourceUrl: 'https://earthquake.usgs.gov/',
        coverage: 'Seismic monitoring inside Myanmar bounding box',
      },
    };
  } catch (err) {
    return {
      quakes: [],
      telemetry: {
        name: 'USGS Earthquakes',
        tier: 'wire',
        lang: 'en',
        status: 'degraded',
        durationMs: Date.now() - started,
        itemCount: 0,
        staleCache: false,
        cacheAgeSec: 0,
        error: err instanceof Error ? err.message : 'USGS unavailable',
        sourceUrl: 'https://earthquake.usgs.gov/',
        coverage: 'Seismic monitoring inside Myanmar bounding box',
      },
    };
  }
}

async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let idx = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (idx < items.length) {
      const current = idx++;
      results[current] = await worker(items[current]);
    }
  });
  await Promise.all(runners);
  return results;
}

async function buildSnapshotFromUpstream(): Promise<DashboardSnapshot> {
  const cycleStart = Date.now();
  const [feedResults, quakeResult] = await Promise.all([
    runWithConcurrency(MYANMAR_RSS_FEEDS, 6, fetchSingleFeed),
    fetchUsgsEarthquakes(),
  ]);

  const runs: SourceRunTelemetry[] = [...feedResults.map((r) => r.telemetry), quakeResult.telemetry];
  const rawItems = feedResults.flatMap((r) => r.items);

  // Deduplicate normalized titles
  const seen = new Set<string>();
  const feedItems: FeedItem[] = [];
  for (const item of rawItems) {
    const norm = item.title.toLowerCase().replace(/[^a-z0-9\u1000-\u109F]/g, '').slice(0, 72);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    feedItems.push(item);
  }
  feedItems.sort((a, b) => Date.parse(b.published) - Date.parse(a.published));

  const mapEvents: MapEvent[] = [];
  for (const item of feedItems) {
    if (!item.geo) continue;
    mapEvents.push({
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
      privacyDelayed: item.geo.privacyDelayed,
    });
  }

  for (const eq of quakeResult.quakes) {
    mapEvents.push({
      id: eq.id,
      origin: 'earthquake',
      title: eq.title,
      category: 'humanitarian',
      categoryLabel: `Seismic M${eq.magnitude.toFixed(1)}`,
      color: '#06B6D4',
      severity: eq.magnitude >= 5 ? 8 : 5,
      lat: eq.latitude,
      lon: eq.longitude,
      location: `${eq.latitude.toFixed(2)}, ${eq.longitude.toFixed(2)}`,
      state: 'Myanmar Region',
      precision: 'usgs_exact',
      date: eq.time,
      source: 'USGS',
      url: eq.url,
      actors: [],
      burnedHouses: null,
      reportedKilled: null,
      summary: `Magnitude ${eq.magnitude.toFixed(1)} at ${eq.depthKm} km depth.`,
    });
  }

  // Convergence & Clustering Analytics
  const convInputs = [
    ...mapEvents.map((ev) => ({
      lat: ev.lat,
      lon: ev.lon,
      type: ev.origin === 'earthquake' ? 'earthquake' : ev.category,
      weight: ev.category === 'airstrike' || ev.category === 'village_arson' ? 1.6 : 1.0,
    })),
  ];
  const convergenceHotspots = detectConvergence(convInputs, 0.65, 2, 2);
  const articleClusters = clusterArticles(feedItems);
  const focalPoints = detectFocalPoints(feedItems, 2);
  const entityGraph = buildEntityGraph(feedItems, 54);

  // Actors tally
  const actorCounts = new Map<string, number>();
  for (const item of feedItems) {
    for (const a of item.actors) {
      actorCounts.set(a, (actorCounts.get(a) || 0) + 1);
    }
  }
  const topActors = Array.from(actorCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([actor, count]) => ({ actor, count }));

  // Watch Zone Sitreps
  const aoiSitreps: AoiSitrep[] = DEFAULT_WATCH_ZONES.map((zone) => {
    let totalEvents = 0;
    let airstrikes = 0;
    let villageArson = 0;
    let militaryColumn = 0;
    let artilleryDrone = 0;
    let burnedHouses = 0;
    let reportedKilled = 0;
    const recentTitles: string[] = [];

    for (const ev of mapEvents) {
      if (!aoiContains(zone, ev.lat, ev.lon)) continue;
      totalEvents += 1;
      if (ev.category === 'airstrike') airstrikes += 1;
      if (ev.category === 'village_arson') villageArson += 1;
      if (ev.category === 'military_column') militaryColumn += 1;
      if (ev.category === 'artillery_drone') artilleryDrone += 1;
      burnedHouses += ev.burnedHouses || 0;
      reportedKilled += ev.reportedKilled || 0;
      if (recentTitles.length < 3) recentTitles.push(ev.title);
    }

    const severe = airstrikes + villageArson;
    const riskLevel: AoiSitrep['riskLevel'] =
      severe >= 3 || totalEvents >= 6 ? 'critical' : severe >= 1 || totalEvents >= 2 ? 'elevated' : 'watch';

    return {
      ...zone,
      totalEvents,
      airstrikes,
      villageArson,
      militaryColumn,
      artilleryDrone,
      burnedHouses,
      reportedKilled,
      riskLevel,
      recentTitles,
    };
  }).sort((a, b) => b.airstrikes + b.villageArson - (a.airstrikes + a.villageArson) || b.totalEvents - a.totalEvents);

  // State breakdown
  const stateMap: Record<string, StateBreakdownRow> = {};
  for (const state of Object.keys(STATES_REGIONS)) {
    stateMap[state] = {
      state,
      total: 0,
      airstrike: 0,
      village_arson: 0,
      military_column: 0,
      artillery_drone: 0,
      humanitarian: 0,
      burnedHouses: 0,
      reportedKilled: 0,
      escalationScore: 0,
    };
  }
  for (const item of feedItems) {
    const st = item.geo?.state;
    if (!st || !stateMap[st]) continue;
    const row = stateMap[st];
    row.total += 1;
    if (item.category === 'airstrike') row.airstrike += 1;
    if (item.category === 'village_arson') row.village_arson += 1;
    if (item.category === 'military_column') row.military_column += 1;
    if (item.category === 'artillery_drone') row.artillery_drone += 1;
    if (item.category === 'humanitarian') row.humanitarian += 1;
    row.burnedHouses += item.burnedHouses || 0;
    row.reportedKilled += item.reportedKilled || 0;
  }
  const stateBreakdown = Object.values(stateMap)
    .map((r) => ({
      ...r,
      escalationScore: Math.round(
        Math.min(100, r.airstrike * 8 + r.village_arson * 8 + r.artillery_drone * 4.5 + r.military_column * 3 + r.humanitarian * 1.5) * 10
      ) / 10,
    }))
    .filter((r) => r.total > 0)
    .sort((a, b) => b.escalationScore - a.escalationScore || b.total - a.total);

  // 14-day Timeline
  const nowDate = new Date();
  const timelineMap = new Map<string, DailyTimelinePoint>();
  for (let offset = 13; offset >= 0; offset--) {
    const d = new Date(nowDate);
    d.setUTCDate(nowDate.getUTCDate() - offset);
    const key = d.toISOString().slice(0, 10);
    timelineMap.set(key, {
      date: key,
      airstrike: 0,
      village_arson: 0,
      military_column: 0,
      artillery_drone: 0,
      humanitarian: 0,
      politics_affairs: 0,
      total: 0,
      burnedHouses: 0,
      reportedKilled: 0,
    });
  }
  for (const item of feedItems) {
    const key = item.published.slice(0, 10);
    const pt = timelineMap.get(key);
    if (!pt) continue;
    pt[item.category] += 1;
    pt.total += 1;
    pt.burnedHouses += item.burnedHouses || 0;
    pt.reportedKilled += item.reportedKilled || 0;
  }

  const subjectAlerts = buildSubjectAlerts({
    feedItems,
    convergenceHotspots,
    aoiSitreps,
    sourceRuns: runs,
    now: nowDate,
  });

  const feedsOk = runs.filter((r) => r.status === 'ok').length;
  const feedsDegraded = runs.filter((r) => r.status === 'degraded' || r.status === 'stale' || r.status === 'rate_limited').length;
  const feedsFailed = runs.filter((r) => r.status === 'error').length;
  const staleCount = runs.filter((r) => r.staleCache).length;
  const activeBackoffFeeds = runs.filter((r) => r.status === 'rate_limited' || r.status === 'stale' || r.status === 'error').map((r) => r.name);

  const policy = recommendPollIntervalMs({
    feedsOk,
    feedsTotal: runs.length,
    budgetUsed: aiBudget.timestamps.filter((t) => Date.now() - t < aiBudget.windowMs).length,
    budgetLimit: aiBudget.maxCalls,
  });

  const rotationPool = modelRotator.getStatus(availableProviders);
  const agentHealth: AgentHealthReport = {
    status: policy.status,
    recommendedPollMs: policy.recommendedPollMs,
    upstreamBudgetUsed: rotationPool.totalWindowUsed,
    upstreamBudgetLimit: Math.max(aiBudget.maxCalls, rotationPool.totalWindowLimit),
    windowMinutes: rotationPool.windowMinutes,
    activeBackoffFeeds: activeBackoffFeeds.slice(0, 8),
    summary: lastAgentNarrative?.summary || policy.reason,
    generatedAt: lastAgentNarrative?.generatedAt || new Date().toISOString(),
    aiEnhanced: lastAgentNarrative?.aiEnhanced ?? false,
    rotationPool,
  };

  const burnedTotal = feedItems.reduce((acc, i) => acc + (i.burnedHouses || 0), 0);
  const killedTotal = feedItems.reduce((acc, i) => acc + (i.reportedKilled || 0), 0);

  return {
    timestamp: new Date().toISOString(),
    cycleDurationMs: Date.now() - cycleStart,
    fromCache: false,
    cacheAgeSec: 0,
    kpis: {
      airstrikes: feedItems.filter((i) => i.category === 'airstrike').length,
      villageArson: feedItems.filter((i) => i.category === 'village_arson').length,
      militaryColumns: feedItems.filter((i) => i.category === 'military_column').length,
      artilleryDrone: feedItems.filter((i) => i.category === 'artillery_drone').length,
      humanitarian: feedItems.filter((i) => i.category === 'humanitarian').length,
      totalReports: feedItems.length,
      geolocatedEvents: mapEvents.length,
      earthquakes: quakeResult.quakes.length,
      convergenceZones: convergenceHotspots.length,
      clustersCount: articleClusters.length,
      burmeseNativeCount: feedItems.filter((i) => i.lang === 'my').length,
    },
    impactTotals: {
      burnedHousesTotal: burnedTotal,
      killedTotal,
      activeWatchZonesAlert: aoiSitreps.filter((z) => z.riskLevel !== 'watch').length,
      convergenceZones: convergenceHotspots.length,
    },
    subjectAlerts,
    stateBreakdown,
    dailyTimeline: Array.from(timelineMap.values()),
    feedItems: feedItems.slice(0, 140),
    mapEvents,
    convergenceHotspots,
    articleClusters,
    focalPoints,
    topActors,
    aoiSitreps,
    entityGraph,
    earthquakes: quakeResult.quakes,
    militaryInstallations: MILITARY_INSTALLATIONS,
    sourcesHealth: {
      totalFeeds: runs.length,
      feedsOk,
      feedsDegraded,
      feedsFailed,
      staleCount,
      runs,
      xOsintSources: X_OSINT_SOURCES,
      telegramCandidates: TELEGRAM_CANDIDATE_SOURCES,
      sourceCatalog: [
        {
          id: 'acled',
          name: 'ACLED Conflict Data',
          url: 'https://acleddata.com/conflict-data',
          kind: 'structured_api',
          status: process.env.ACLED_EMAIL && process.env.ACLED_PASSWORD ? 'configured' : 'optional_key_missing',
          note: 'Official conflict event dataset; supply credentials in Secrets for direct API enrichment.',
        },
        {
          id: 'iiss',
          name: 'IISS Myanmar Conflict Map',
          url: 'https://myanmar.iiss.org/',
          kind: 'analysis_feed',
          status: runs.find((r) => r.name.includes('IISS'))?.status ?? 'degraded',
          note: 'Site-scoped Google News RSS analysis stream.',
        },
        {
          id: 'google_news_rss',
          name: 'Google News Myanmar Feeds',
          url: 'https://news.google.com/',
          kind: 'rss_discovery',
          status: runs.find((r) => r.name.includes('Google News'))?.status ?? 'degraded',
          note: 'Live RSS discovery powering Myanmar conflict, border, trade, and Burmese news feeds.',
        },
        {
          id: 'nasa_firms',
          name: 'NASA FIRMS Thermal Hotspots',
          url: 'https://firms.modaps.eosdis.nasa.gov/api/',
          kind: 'satellite_api',
          status: process.env.NASA_FIRMS_API_KEY ? 'configured' : 'optional_key_missing',
          note: 'Thermal anomalies across Myanmar (requires free NASA FIRMS key).',
        },
      ],
    },
    agentHealth,
  };
}

async function getSnapshot(force = false): Promise<DashboardSnapshot> {
  const now = Date.now();
  const age = now - lastUpstreamFetchMs;

  if (snapshotCache && !force && age < UPSTREAM_REFRESH_TTL_MS) {
    const rotationPool = modelRotator.getStatus(availableProviders, now);
    return {
      ...snapshotCache,
      fromCache: true,
      cacheAgeSec: Math.round(age / 1000),
      agentHealth: {
        ...snapshotCache.agentHealth,
        upstreamBudgetUsed: rotationPool.totalWindowUsed,
        upstreamBudgetLimit: Math.max(aiBudget.maxCalls, rotationPool.totalWindowLimit),
        rotationPool,
      },
    };
  }

  if (snapshotCache && force && age < FORCE_REFRESH_COOLDOWN_MS) {
    return {
      ...snapshotCache,
      fromCache: true,
      cacheAgeSec: Math.round(age / 1000),
    };
  }

  if (!refreshInFlight) {
    refreshInFlight = buildSnapshotFromUpstream()
      .then((snap) => {
        snapshotCache = snap;
        lastUpstreamFetchMs = Date.now();
        return snap;
      })
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

// ---------------------------------------------------------------------------
// Zod Validation Schemas
// ---------------------------------------------------------------------------
const translateSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().min(1).max(128),
        title: z.string().min(1).max(500),
        summary: z.string().max(1000).optional().default(''),
        lang: z.string().max(16).optional().default('en'),
      })
    )
    .min(1)
    .max(8),
});

const assistantSchema = z.object({
  message: z.string().min(1).max(1500),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(1500),
      })
    )
    .max(10)
    .optional()
    .default([]),
});

const customFeedsSchema = z.object({
  feeds: z
    .array(
      z.object({
        id: z.string().min(1).max(80),
        name: z.string().min(1).max(120),
        url: z.string().url().max(600),
        lang: z.enum(['en', 'my', 'th']).optional().default('en'),
      })
    )
    .max(6),
});

// ---------------------------------------------------------------------------
// Express Application & Routes
// ---------------------------------------------------------------------------
async function startServer() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      geminiConfigured: availableProviders.gemini,
      openaiConfigured: availableProviders.openai,
      rotationPool: modelRotator.getStatus(availableProviders),
      mapsConfigured: Boolean(process.env.VITE_GOOGLE_MAPS_API_KEY),
      acledConfigured: Boolean(process.env.ACLED_EMAIL && process.env.ACLED_PASSWORD),
      firmsConfigured: Boolean(process.env.NASA_FIRMS_API_KEY),
      cachedAgeSec: snapshotCache ? Math.round((Date.now() - lastUpstreamFetchMs) / 1000) : null,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/ai/status', (_req: Request, res: Response) => {
    res.json(modelRotator.getStatus(availableProviders));
  });

  app.get('/api/snapshot', async (req: Request, res: Response) => {
    try {
      const force = req.query.force === '1' || req.query.force === 'true';
      const data = await getSnapshot(force);
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Snapshot failed' });
    }
  });

  app.get('/api/telemetry', async (_req: Request, res: Response) => {
    try {
      const snap = await getSnapshot(false);
      res.json({
        timestamp: snap.timestamp,
        fromCache: snap.fromCache,
        cacheAgeSec: snap.cacheAgeSec,
        cycleDurationMs: snap.cycleDurationMs,
        kpis: snap.kpis,
        subjectAlerts: snap.subjectAlerts,
        sourcesHealth: {
          totalFeeds: snap.sourcesHealth.totalFeeds,
          feedsOk: snap.sourcesHealth.feedsOk,
          feedsDegraded: snap.sourcesHealth.feedsDegraded,
          feedsFailed: snap.sourcesHealth.feedsFailed,
          staleCount: snap.sourcesHealth.staleCount,
        },
        agentHealth: snap.agentHealth,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Telemetry failed' });
    }
  });

  // Safe Server-Side Polling for User-Defined Custom RSS Feeds
  app.post('/api/custom-feeds/fetch', async (req: Request, res: Response) => {
    const parsed = customFeedsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid custom feeds payload (max 6 http/https URLs).' });
      return;
    }

    const items: FeedItem[] = [];
    const runs: SourceRunTelemetry[] = [];
    const now = Date.now();

    for (const f of parsed.data.feeds) {
      const cacheKey = `custom:${f.url}`;
      const cached = feedCache.get(cacheKey);
      const cacheAgeSec = cached ? Math.round((now - cached.fetchedAt) / 1000) : 0;

      if (cached && now - cached.fetchedAt < UPSTREAM_REFRESH_TTL_MS) {
        items.push(...cached.items);
        runs.push({
          name: f.name,
          tier: 'custom',
          lang: f.lang,
          status: 'ok',
          durationMs: cached.durationMs,
          itemCount: cached.items.length,
          staleCache: false,
          cacheAgeSec,
          sourceUrl: f.url,
          coverage: 'User custom RSS feed (cached)',
        });
        continue;
      }

      const circuit = feedCircuits.get(cacheKey);
      if (shouldSkipCircuit(circuit, now)) {
        if (cached) items.push(...cached.items);
        runs.push({
          name: f.name,
          tier: 'custom',
          lang: f.lang,
          status: cached ? 'stale' : 'rate_limited',
          durationMs: 0,
          itemCount: cached?.items.length ?? 0,
          staleCache: Boolean(cached),
          cacheAgeSec,
          error: circuit?.lastError || 'Circuit breaker open',
          sourceUrl: f.url,
          coverage: 'User custom RSS feed',
        });
        continue;
      }

      const started = Date.now();
      try {
        const safeUrl = await assertPublicFeedUrl(f.url);
        const upstream = await fetchWithTimeout(safeUrl.toString(), 7000, 'error');
        if (!upstream.ok) {
          throw new Error(`HTTP ${upstream.status}`);
        }
        const xml = await upstream.text();
        const docParsed = xmlParser.parse(xml) as Record<string, unknown>;
        const rawEntries = extractEntries(docParsed).slice(0, 15);
        const feedItemsParsed: FeedItem[] = [];

        for (const entry of rawEntries) {
          const title = cleanText(entry.title, 220);
          if (!title) continue;
          const summary = cleanText(entry.description ?? entry.summary ?? entry['content:encoded'], 320);
          const url = extractEntryLink(entry);
          const cls = classifyMyanmarEvent(title, summary);
          const geo = geolocateText(`${title} ${summary}`, cls.sensitiveHumanitarian);
          const detectedLang = isBurmeseText(title) ? 'my' : f.lang;
          feedItemsParsed.push({
            id: makeItemId('custom', title, url),
            title,
            summary,
            url,
            published: parseIsoDate(entry.pubDate ?? entry.published ?? entry.updated),
            sourceName: f.name,
            sourceTier: 'custom',
            lang: detectedLang,
            coverage: 'User custom RSS feed',
            sourceUrl: safeUrl.toString(),
            originType: 'rss',
            ...cls,
            geo,
            watchlistHits: [],
          });
        }

        const durationMs = Date.now() - started;
        feedCircuits.delete(cacheKey);
        feedCache.set(cacheKey, { items: feedItemsParsed, fetchedAt: Date.now(), durationMs });
        items.push(...feedItemsParsed);
        runs.push({
          name: f.name,
          tier: 'custom',
          lang: f.lang,
          status: 'ok',
          durationMs,
          itemCount: feedItemsParsed.length,
          staleCache: false,
          cacheAgeSec: 0,
          sourceUrl: safeUrl.toString(),
          coverage: 'User custom RSS feed',
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Custom feed error';
        feedCircuits.set(cacheKey, recordCircuitFailure(circuit, message));
        if (cached) items.push(...cached.items);
        runs.push({
          name: f.name,
          tier: 'custom',
          lang: f.lang,
          status: cached ? 'stale' : 'error',
          durationMs: Date.now() - started,
          itemCount: cached?.items.length ?? 0,
          staleCache: Boolean(cached),
          cacheAgeSec,
          error: message,
          sourceUrl: f.url,
          coverage: 'User custom RSS feed',
        });
      }
    }

    res.json({ items, runs });
  });

  // Instant English -> Burmese Translation via server-side Gemini Interactions API
  app.post('/api/translate', async (req: Request, res: Response) => {
    const parsed = translateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid translation request payload.' });
      return;
    }

    const results: Array<{ id: string; titleMy: string; summaryMy: string; cached: boolean; model: string }> = [];
    const pending: typeof parsed.data.items = [];

    for (const item of parsed.data.items) {
      const key = crypto
        .createHash('sha256')
        .update(`${item.lang}|${item.title}|${item.summary}`)
        .digest('hex');
      const hit = translationCache.get(key);
      if (hit) {
        results.push({ id: item.id, ...hit, cached: true });
      } else {
        pending.push(item);
      }
    }

    if (pending.length === 0) {
      res.json({ translations: results, cached: results.length, translated: 0 });
      return;
    }

    if (!availableProviders.gemini && !availableProviders.openai) {
      res.status(503).json({
        error: 'Burmese translation is not configured. Add GEMINI_API_KEY and/or OPENAI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const budgetCheck = consumeBudget(aiBudget);
    aiBudget = budgetCheck.next;
    if (!budgetCheck.allowed) {
      res.status(429).json({
        error: 'Free-tier AI budget window reached. Cached translations remain available; retry shortly.',
      });
      return;
    }

    try {
      const rotated = await runWithModelRotation({
        systemInstruction:
          'You are a precise Myanmar-language news translator. Translate each title and summary into natural Burmese Unicode. Preserve names, places, townships, organizations, numbers, and dates accurately. Do not add facts or alter uncertainty. Return a JSON array of objects with exactly id, title_my, and summary_my.',
        input: JSON.stringify(pending),
        jsonArraySchema: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              title_my: { type: 'string' },
              summary_my: { type: 'string' },
            },
            required: ['id', 'title_my', 'summary_my'],
          },
        },
      });

      const parsedJson = JSON.parse(rotated.text) as
        | Array<{ id: string; title_my: string; summary_my: string }>
        | { items?: Array<{ id: string; title_my: string; summary_my: string }>; translations?: Array<{ id: string; title_my: string; summary_my: string }> };
      const rows = Array.isArray(parsedJson)
        ? parsedJson
        : parsedJson.items || parsedJson.translations || [];
      const byId = new Map(rows.map((r) => [r.id, r]));

      for (const item of pending) {
        const row = byId.get(item.id);
        if (!row || !row.title_my) continue;
        const entry = {
          titleMy: String(row.title_my).trim(),
          summaryMy: String(row.summary_my || '').trim(),
          model: `${rotated.provider}:${rotated.model}`,
        };
        const key = crypto
          .createHash('sha256')
          .update(`${item.lang}|${item.title}|${item.summary}`)
          .digest('hex');
        translationCache.set(key, entry);
        results.push({ id: item.id, ...entry, cached: false });
      }

      res.json({
        translations: results,
        cached: results.filter((r) => r.cached).length,
        translated: results.filter((r) => !r.cached).length,
        modelUsed: `${rotated.provider}:${rotated.model}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Translation failed';
      res.status(502).json({ error: `Burmese translation temporarily unavailable: ${msg}` });
    }
  });

  // AI Health & Free-Tier Quota Agent (uses automatic model rotation)
  app.post('/api/agent/health', async (_req: Request, res: Response) => {
    try {
      const snap = await getSnapshot(false);
      const now = Date.now();
      const poolBefore = modelRotator.getStatus(availableProviders, now);
      const policy = recommendPollIntervalMs({
        feedsOk: snap.sourcesHealth.feedsOk,
        feedsTotal: snap.sourcesHealth.totalFeeds,
        budgetUsed: poolBefore.totalWindowUsed,
        budgetLimit: Math.max(1, poolBefore.totalWindowLimit),
      });

      if ((availableProviders.gemini || availableProviders.openai) && now - lastAgentNarrativeMs > 60_000) {
        const budgetCheck = consumeBudget(aiBudget, now);
        aiBudget = budgetCheck.next;
        if (budgetCheck.allowed) {
          try {
            const compact = {
              feedsOk: snap.sourcesHealth.feedsOk,
              totalFeeds: snap.sourcesHealth.totalFeeds,
              staleCount: snap.sourcesHealth.staleCount,
              failedFeeds: snap.sourcesHealth.runs
                .filter((r) => r.status !== 'ok')
                .slice(0, 6)
                .map((r) => ({ name: r.name, status: r.status, error: r.error })),
              activeModels: poolBefore.activeModels,
              modelUsage: `${poolBefore.totalWindowUsed}/${poolBefore.totalWindowLimit}`,
              reportsCount: snap.kpis.totalReports,
            };
            const rotated = await runWithModelRotation({
              systemInstruction:
                'You are the Dashboard Health & Pooling Agent for the Myanmar Conflict Monitor. Give a concise 2-sentence operational summary of feed health, backoff status, and free-tier Gemini/OpenAI model rotation usage.',
              input: JSON.stringify(compact),
            });
            lastAgentNarrative = {
              summary: rotated.text,
              generatedAt: new Date().toISOString(),
              aiEnhanced: true,
              model: `${rotated.provider}:${rotated.model}`,
            };
            lastAgentNarrativeMs = now;
          } catch {
            // Fall back cleanly to deterministic policy summary
          }
        }
      }

      const poolAfter = modelRotator.getStatus(availableProviders);
      const report: AgentHealthReport = {
        status: policy.status,
        recommendedPollMs: policy.recommendedPollMs,
        upstreamBudgetUsed: poolAfter.totalWindowUsed,
        upstreamBudgetLimit: Math.max(aiBudget.maxCalls, poolAfter.totalWindowLimit),
        windowMinutes: poolAfter.windowMinutes,
        activeBackoffFeeds: snap.sourcesHealth.runs
          .filter((r) => r.status !== 'ok')
          .slice(0, 8)
          .map((r) => r.name),
        summary: lastAgentNarrative?.summary || policy.reason,
        generatedAt: lastAgentNarrative?.generatedAt || new Date().toISOString(),
        aiEnhanced: lastAgentNarrative?.aiEnhanced ?? false,
        rotationPool: poolAfter,
      };
      res.json(report);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Health agent failed' });
    }
  });

  // On-Demand Analyst AI Assistant (with automatic Gemini / OpenAI rotation)
  app.post('/api/assistant', async (req: Request, res: Response) => {
    const parsed = assistantSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid message payload.' });
      return;
    }
    if (!availableProviders.gemini && !availableProviders.openai) {
      res.status(503).json({
        error: 'AI assistant is not configured. Add GEMINI_API_KEY and/or OPENAI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const budgetCheck = consumeBudget(aiBudget);
    aiBudget = budgetCheck.next;
    if (!budgetCheck.allowed) {
      res.status(429).json({ error: 'Free-tier AI budget reached. Please wait a few minutes.' });
      return;
    }

    try {
      const snap = await getSnapshot(false);
      const context = JSON.stringify({
        timestamp: snap.timestamp,
        kpis: snap.kpis,
        alerts: snap.subjectAlerts,
        topClusters: snap.articleClusters.slice(0, 6).map((c) => ({
          label: c.label,
          count: c.count,
          avgSeverity: c.avgSeverity,
          actors: c.dominantActors,
        })),
        recentReports: snap.feedItems.slice(0, 12).map((i) => ({
          title: i.title,
          source: i.sourceName,
          category: i.category,
          state: i.geo?.state,
          published: i.published,
        })),
      });

      const historyText = parsed.data.history
        .slice(-6)
        .map((h) => `${h.role === 'user' ? 'Analyst' : 'Assistant'}: ${h.content}`)
        .join('\n');

      const rotated = await runWithModelRotation({
        systemInstruction:
          `You are the Myanmar Conflict Monitor OSINT analyst assistant. Ground answers strictly in the current dashboard snapshot below. Distinguish reported claims from verified fact, preserve uncertainty, never invent sources or locations, and remind users this dashboard is not an emergency warning system.\n\nSNAPSHOT:\n${context}`,
        input: historyText ? `${historyText}\nAnalyst: ${parsed.data.message}` : parsed.data.message,
      });

      res.json({
        answer: rotated.text,
        model: `${rotated.provider}:${rotated.model}`,
        provider: rotated.provider,
        contextTimestamp: snap.timestamp,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Assistant temporarily unavailable.',
      });
    }
  });

  // Situation Brief (Markdown)
  app.get('/api/brief', async (_req: Request, res: Response) => {
    const snap = await getSnapshot(false);
    const lines = [
      '# Myanmar Conflict Monitor — Situation Brief',
      `_Generated: ${snap.timestamp}_`,
      '',
      '## Key Indicators',
      `- **Airstrike Reports:** ${snap.kpis.airstrikes}`,
      `- **Village Arson Reports:** ${snap.kpis.villageArson}`,
      `- **Ground Movement / Clashes:** ${snap.kpis.militaryColumns}`,
      `- **Artillery / Drone Reports:** ${snap.kpis.artilleryDrone}`,
      `- **Convergence Hotspots:** ${snap.kpis.convergenceZones}`,
      `- **Total Reports:** ${snap.kpis.totalReports}`,
      '',
      '## Most Active States / Regions',
      ...snap.stateBreakdown.slice(0, 8).map(
        (s) => `- **${s.state}:** ${s.total} reports (Escalation Score ${s.escalationScore})`
      ),
      '',
      '## Top Event Clusters',
      ...snap.articleClusters.slice(0, 6).map(
        (c) => `- **${c.label}:** ${c.count} reports · Avg severity ${c.avgSeverity} · ${c.sampleTitle}`
      ),
    ];
    res.type('text/markdown; charset=utf-8').send(lines.join('\n'));
  });

  app.get('/api/export/events.csv', async (_req: Request, res: Response) => {
    const snap = await getSnapshot(false);
    res
      .header('Content-Disposition', 'attachment; filename="myanmar-events.csv"')
      .type('text/csv; charset=utf-8')
      .send(exportMapEventsCsv(snap.mapEvents));
  });

  app.get('/api/export/entity-graph.canvas', async (_req: Request, res: Response) => {
    const snap = await getSnapshot(false);
    res
      .header('Content-Disposition', 'attachment; filename="myanmar-entity-graph.canvas"')
      .type('application/json; charset=utf-8')
      .send(exportEntityGraphToCanvas(snap.entityGraph));
  });

  // Vite dev middleware or static production serving
  if (!isProduction) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Myanmar Conflict Monitor running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
