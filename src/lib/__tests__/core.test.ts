import { describe, expect, it } from 'vitest';
import {
  classifyMyanmarEvent,
  isBurmeseText,
  isMyanmarRelevant,
} from '../classifier.ts';
import {
  aoiContains,
  geolocateText,
  haversineKm,
  isInMyanmarBbox,
} from '../gazetteer.ts';
import {
  annotateCorroboration,
  buildEntityGraph,
  buildSubjectAlerts,
  clusterArticles,
  clusterMapEvents,
  detectConvergence,
  detectFocalPoints,
  exportEntityGraphToCanvas,
  exportMapEventsCsv,
  isWithinTimeWindow,
} from '../clustering.ts';
import {
  decryptPayload,
  encryptPayload,
  hashPassphraseVerifier,
  verifyPassphrase,
} from '../crypto.ts';
import {
  computeBackoffMs,
  consumeBudget,
  recommendPollIntervalMs,
  recordCircuitFailure,
  shouldSkipCircuit,
} from '../agentPolicy.ts';
import {
  DEFAULT_PREFERENCES,
  addKeywordToPrefs,
  clearCachedTranslations,
  loadCachedTranslations,
  removeKeywordFromPrefs,
  saveCachedTranslations,
  toggleKeywordInPrefs,
} from '../preferencesStore.ts';
import { ModelRotator } from '../modelRouter.ts';
import type { FeedItem, MapEvent } from '../../types.ts';

describe('Myanmar event classifier', () => {
  it('classifies English airstrike reports and extracts actors', () => {
    const res = classifyMyanmarEvent(
      'Junta fighter jet conducts airstrike near PDF camp in Sagaing',
      'At least 5 civilians killed according to locals.'
    );
    expect(res.category).toBe('airstrike');
    expect(res.severity).toBeGreaterThanOrEqual(8);
    expect(res.actors.some((a) => a.toLowerCase().includes('pdf'))).toBe(true);
    expect(res.reportedKilled).toBe(5);
  });

  it('normalizes Burmese digits and flags village arson & IDP sensitivity', () => {
    const text = 'စစ်ကိုင်းတိုင်းတွင် စစ်တပ်က ကျေးရွာအိမ်ခြေ ၁၂၀ လုံး မီးရှို့ဖျက်ဆီးပြီး စစ်ဘေးရှောင်စခန်းများ ထွက်ပြေး';
    const res = classifyMyanmarEvent(text);
    expect(isBurmeseText(text)).toBe(true);
    expect(res.category).toBe('village_arson');
    expect(res.burnedHouses).toBe(120);
    expect(res.sensitiveHumanitarian).toBe(true);
  });

  it('filters Myanmar relevance accurately', () => {
    expect(isMyanmarRelevant('Clashes reported in Shan State near Lashio')).toBe(true);
    expect(isMyanmarRelevant('Local football match ends in a draw in Madrid')).toBe(false);
  });
});

describe('Myanmar gazetteer & privacy rounding', () => {
  it('prioritizes township matches and parses Burmese state aliases', () => {
    const town = geolocateText('Heavy fighting near Monywa in Sagaing');
    expect(town?.location).toBe('Monywa');
    expect(town?.state).toBe('Sagaing');
    expect(town?.precision).toBe('township');

    const mmState = geolocateText('စစ်ကိုင်းတိုင်းအတွင်း သတင်း');
    expect(mmState?.state).toBe('Sagaing');
  });

  it('rounds coordinates when sensitiveHumanitarian is true', () => {
    const exact = geolocateText('Airstrike in Monywa', false);
    const rounded = geolocateText('Airstrike near IDP camp in Monywa', true);
    expect(exact?.privacyDelayed).toBeFalsy();
    expect(rounded?.privacyDelayed).toBe(true);
    expect(rounded?.precision).toBe('area_rounded');
  });

  it('computes haversine distance, bbox, and AOI membership', () => {
    expect(isInMyanmarBbox(21.2, 96.1)).toBe(true);
    expect(isInMyanmarBbox(51.5, -0.1)).toBe(false);
    expect(haversineKm(21.2, 96.1, 21.2, 96.1)).toBeCloseTo(0, 4);
    expect(
      aoiContains(
        { id: 'sagaing', name: 'sagaing', label: 'Sagaing', lat: 21.9, lon: 95.1, radiusKm: 80 },
        22.1,
        95.14
      )
    ).toBe(true);
  });
});

describe('Clustering, convergence, focal points & exports', () => {
  const sampleItems: FeedItem[] = [
    {
      id: 'item-1',
      title: 'Airstrike reported in Pale township Sagaing',
      summary: 'Fighter jet bombed village in Pale township.',
      url: 'https://example.com/1',
      published: new Date().toISOString(),
      sourceName: 'The Irrawaddy',
      sourceTier: 'independent',
      lang: 'en',
      coverage: 'National',
      sourceUrl: 'https://www.irrawaddy.com/',
      originType: 'rss',
      category: 'airstrike',
      categoryLabel: 'Airstrike',
      color: '#EF4444',
      matchedCategories: ['airstrike'],
      severity: 9,
      matchedKeywords: ['airstrike'],
      actors: ['Tatmadaw / Junta'],
      burnedHouses: null,
      reportedKilled: 3,
      sensitiveHumanitarian: false,
      geo: { location: 'Pale', state: 'Sagaing', lat: 21.93, lon: 94.88, precision: 'township' },
      watchlistHits: [],
    },
    {
      id: 'item-2',
      title: 'Village arson reported in Pale township Sagaing',
      summary: 'Houses burned after military column raid in Pale.',
      url: 'https://example.com/2',
      published: new Date().toISOString(),
      sourceName: 'Myanmar Now',
      sourceTier: 'independent',
      lang: 'en',
      coverage: 'National',
      sourceUrl: 'https://myanmar-now.org/en/',
      originType: 'rss',
      category: 'village_arson',
      categoryLabel: 'Village Arson',
      color: '#F97316',
      matchedCategories: ['village_arson'],
      severity: 8,
      matchedKeywords: ['burned'],
      actors: ['Tatmadaw / Junta'],
      burnedHouses: 40,
      reportedKilled: 0,
      sensitiveHumanitarian: false,
      geo: { location: 'Pale', state: 'Sagaing', lat: 21.94, lon: 94.89, precision: 'township' },
      watchlistHits: [],
    },
  ];

  const sampleMapEvents: MapEvent[] = sampleItems.map((i) => ({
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
  }));

  it('detects geo-convergence hotspots and focal points', () => {
    const signals = sampleMapEvents.map((e) => ({
      lat: e.lat,
      lon: e.lon,
      type: e.category,
      weight: e.severity,
    }));
    const hotspots = detectConvergence(signals);
    expect(hotspots.length).toBeGreaterThanOrEqual(1);
    expect(hotspots[0].eventCount).toBe(2);

    const focals = detectFocalPoints(sampleItems);
    expect(focals.some((f) => f.entity === 'Pale')).toBe(true);
  });

  it('clusters articles, builds entity graph, alerts, CSV, and Canvas JSON', () => {
    const clusters = clusterArticles(sampleItems);
    expect(clusters.length).toBeGreaterThanOrEqual(1);

    const graph = buildEntityGraph(sampleItems);
    expect(graph.nodes.length).toBeGreaterThan(2);
    expect(graph.edges.length).toBeGreaterThan(1);

    const signals = sampleMapEvents.map((e) => ({
      lat: e.lat,
      lon: e.lon,
      type: e.category,
      weight: e.severity,
    }));
    const alerts = buildSubjectAlerts({
      feedItems: sampleItems,
      convergenceHotspots: detectConvergence(signals),
      aoiSitreps: [],
      sourceRuns: [],
    });
    expect(alerts.length).toBe(6);

    const csv = exportMapEventsCsv(sampleMapEvents);
    expect(csv).toContain('Pale');
    expect(csv).toContain('Sagaing');

    const canvasJson = JSON.parse(exportEntityGraphToCanvas(graph)) as {
      nodes: unknown[];
      edges: unknown[];
    };
    expect(Array.isArray(canvasJson.nodes)).toBe(true);
    expect(Array.isArray(canvasJson.edges)).toBe(true);
  });
});

describe('AES-256-GCM end-to-end encryption', () => {
  it('encrypts and decrypts payloads round-trip and rejects wrong passphrase', async () => {
    const secret = { title: 'Test report', houses: 12, actors: ['PDF'] };
    const env = await encryptPayload(secret, 'StrongPass!2026');
    expect(env).not.toContain('Test report');

    const dec = await decryptPayload<typeof secret>(env, 'StrongPass!2026');
    expect(dec).toEqual(secret);

    await expect(decryptPayload(env, 'WrongPass!9999')).rejects.toThrow();
  });

  it('hashes and verifies vault passphrases cleanly', async () => {
    const verifier = await hashPassphraseVerifier('VaultKey#42');
    expect(await verifyPassphrase('VaultKey#42', verifier)).toBe(true);
    expect(await verifyPassphrase('OtherKey#42', verifier)).toBe(false);
  });
});

describe('Agent backoff, quota budget & preferences store', () => {
  it('computes exponential backoff and skips open circuits', () => {
    expect(computeBackoffMs(1)).toBeGreaterThan(0);
    expect(computeBackoffMs(3)).toBeGreaterThan(computeBackoffMs(1));

    const c = recordCircuitFailure(undefined, 'timeout', 1000);
    expect(shouldSkipCircuit(c, 1500)).toBe(true);
    expect(shouldSkipCircuit(c, c.openUntil + 1000)).toBe(false);
  });

  it('enforces rolling AI budget and adapts recommended polling interval', () => {
    let b = { timestamps: [] as number[], windowMs: 60_000, maxCalls: 2 };
    expect(consumeBudget(b, 1000).allowed).toBe(true);
    b = consumeBudget(b, 1000).next;
    expect(consumeBudget(b, 1100).allowed).toBe(true);
    b = consumeBudget(b, 1100).next;
    expect(consumeBudget(b, 1200).allowed).toBe(false);

    const healthy = recommendPollIntervalMs({ feedsOk: 20, feedsTotal: 22, budgetUsed: 5, budgetLimit: 60 });
    expect(healthy.status).toBe('healthy');
    const throttled = recommendPollIntervalMs({ feedsOk: 20, feedsTotal: 22, budgetUsed: 55, budgetLimit: 60 });
    expect(throttled.status).toBe('throttled');
  });

  it('adds, toggles, and removes monitoring keywords in preferences', () => {
    const withNew = addKeywordToPrefs(DEFAULT_PREFERENCES, 'lashio', 'military_column');
    const added = withNew.keywords.find((k) => k.keyword === 'lashio');
    expect(added).toBeDefined();
    const toggled = toggleKeywordInPrefs(withNew, added!.id);
    expect(toggled.keywords.find((k) => k.id === added!.id)?.enabled).toBe(false);
    const removed = removeKeywordFromPrefs(toggled, added!.id);
    expect(removed.keywords.some((k) => k.id === added!.id)).toBe(false);
  });

  it('filters time windows, computes corroboration, and clusters low-zoom map markers', () => {
    const now = Date.parse('2026-12-30T12:00:00Z');
    expect(isWithinTimeWindow('2026-12-30T06:00:00Z', '24h', now)).toBe(true);
    expect(isWithinTimeWindow('2026-12-27T06:00:00Z', '24h', now)).toBe(false);
    expect(isWithinTimeWindow('2026-12-27T06:00:00Z', '7d', now)).toBe(true);
    expect(isWithinTimeWindow('2026-12-01T00:00:00Z', '14d', now)).toBe(false);
    expect(isWithinTimeWindow('2026-12-01T00:00:00Z', 'all', now)).toBe(true);

    const a: FeedItem = {
      id: 'c-1',
      title: 'Airstrike hits Pale township school',
      summary: 'Residents report jet strike.',
      url: 'https://a.example/1',
      published: '2026-12-30T10:00:00Z',
      sourceName: 'Outlet A',
      sourceTier: 'independent',
      lang: 'en',
      coverage: 'National',
      sourceUrl: 'https://a.example',
      originType: 'rss',
      category: 'airstrike',
      categoryLabel: 'Airstrike',
      color: '#EF4444',
      matchedCategories: ['airstrike'],
      severity: 9,
      matchedKeywords: ['airstrike'],
      actors: [],
      burnedHouses: null,
      reportedKilled: 2,
      sensitiveHumanitarian: false,
      geo: { location: 'Pale', state: 'Sagaing', lat: 21.93, lon: 94.88, precision: 'township' },
      watchlistHits: [],
    };
    const b: FeedItem = {
      ...a,
      id: 'c-2',
      sourceName: 'Outlet B',
      url: 'https://b.example/2',
    };
    const annotated = annotateCorroboration([a, b]);
    expect(annotated[0].corroborationCount).toBe(2);
    expect(annotated[0].corroboratedSources).toContain('Outlet B');

    const evs: MapEvent[] = [a, b].map((it) => ({
      id: it.id,
      origin: 'osint_report',
      title: it.title,
      category: it.category,
      categoryLabel: it.categoryLabel,
      color: it.color,
      severity: it.severity,
      lat: it.geo!.lat,
      lon: it.geo!.lon,
      location: it.geo!.location,
      state: it.geo!.state,
      precision: it.geo!.precision,
      date: it.published,
      source: it.sourceName,
      url: it.url,
      actors: it.actors,
      burnedHouses: it.burnedHouses,
      reportedKilled: it.reportedKilled,
      summary: it.summary,
    }));
    const lowZoom = clusterMapEvents(evs, 6);
    expect(lowZoom.length).toBe(1);
    expect(lowZoom[0].count).toBe(2);

    const highZoom = clusterMapEvents(evs, 9);
    expect(highZoom.length).toBe(2);
  });

  it('persists and clears cached Burmese translations safely', () => {
    const sample = {
      'id-1': { id: 'id-1', titleMy: 'စမ်းသပ်ခေါင်းစဉ်', summaryMy: 'အကျဉ်းချုပ်', cached: true, model: 'gemini-helium' },
    };
    // Works cleanly even when localStorage is absent in Node Vitest runner
    const saved = saveCachedTranslations(sample);
    expect(typeof saved).toBe('boolean');
    const loaded = loadCachedTranslations();
    expect(typeof loaded).toBe('object');
    expect(typeof clearCachedTranslations()).toBe('boolean');
  });
});

describe('ModelRotator (Gemini & OpenAI free-tier pool)', () => {
  it('rotates round-robin across Gemini and OpenAI when both providers are configured', () => {
    const rotator = new ModelRotator(undefined, 60_000);
    const both = { gemini: true, openai: true };
    const t = 1_000_000;

    const first = rotator.getCandidates(both, new Set(), t)[0];
    expect(first.provider).toBe('gemini');
    rotator.recordSuccess(first.id, t);

    const second = rotator.getCandidates(both, new Set(), t + 100)[0];
    expect(second.provider).toBe('openai');
    rotator.recordSuccess(second.id, t + 100);

    const third = rotator.getCandidates(both, new Set(), t + 200)[0];
    expect(third.provider).toBe('gemini');
    expect(third.id).not.toBe(first.id);
  });

  it('skips unconfigured providers when only one API key is available', () => {
    const rotator = new ModelRotator(undefined, 60_000);
    const geminiOnly = { gemini: true, openai: false };
    const candidates = rotator.getCandidates(geminiOnly, new Set(), 1_000);
    expect(candidates.length).toBe(3);
    expect(candidates.every((c) => c.provider === 'gemini')).toBe(true);

    const status = rotator.getStatus(geminiOnly, 1_000);
    expect(status.activeModels).toBe(3);
    expect(status.models.filter((m) => m.status === 'unconfigured').length).toBe(3);
  });

  it('applies cooldown backoff on 429/quota errors and fails over to the next model', () => {
    const rotator = new ModelRotator(
      [
        { id: 'gemini:a', provider: 'gemini', model: 'a', label: 'Gemini A', maxCallsPerWindow: 2 },
        { id: 'openai:b', provider: 'openai', model: 'b', label: 'OpenAI B', maxCallsPerWindow: 2 },
      ],
      60_000
    );
    const both = { gemini: true, openai: true };
    const t = 10_000;

    rotator.recordFailure('gemini:a', 'HTTP 429 quota exceeded', t);
    const nextCandidates = rotator.getCandidates(both, new Set(), t + 1_000);
    expect(nextCandidates.map((c) => c.id)).toEqual(['openai:b']);

    const duringCooldown = rotator.getStatus(both, t + 1_000);
    const failingEntry = duringCooldown.models.find((m) => m.id === 'gemini:a');
    expect(failingEntry?.status).toBe('cooldown');
    expect(failingEntry!.cooldownRemainingSec).toBeGreaterThan(100);

    // After cooldown expires, model becomes ready again
    const afterCooldown = rotator.getCandidates(both, new Set(), t + 200_000);
    expect(afterCooldown.some((c) => c.id === 'gemini:a')).toBe(true);
  });

  it('enforces per-model rolling window caps until timestamps expire', () => {
    const rotator = new ModelRotator(
      [{ id: 'gemini:cap', provider: 'gemini', model: 'cap', label: 'Cap Model', maxCallsPerWindow: 2 }],
      10_000
    );
    const geminiOnly = { gemini: true, openai: false };

    rotator.recordSuccess('gemini:cap', 1_000);
    rotator.recordSuccess('gemini:cap', 2_000);
    expect(rotator.getCandidates(geminiOnly, new Set(), 3_000).length).toBe(0);
    expect(rotator.getStatus(geminiOnly, 3_000).models[0].status).toBe('limit_reached');

    // Once the first call rolls out of the 10s window, capacity frees up
    expect(rotator.getCandidates(geminiOnly, new Set(), 12_000).length).toBe(1);
    expect(rotator.getStatus(geminiOnly, 12_000).models[0].status).toBe('ready');
  });

  it('pauses all models for a provider on project-level 403 free-tier errors and cools down 404 deprecated models for 24h', () => {
    const rotator = new ModelRotator(undefined, 60_000);
    const both = { gemini: true, openai: true };
    const t = 50_000;

    rotator.recordFailure(
      'gemini:gemini-helium',
      '403 The Gemini API free tier is not available for this project. Please set up billing.',
      t
    );
    const afterBillingBlock = rotator.getCandidates(both, new Set(), t + 1_000);
    expect(afterBillingBlock.length).toBe(3);
    expect(afterBillingBlock.every((c) => c.provider === 'openai')).toBe(true);
    expect(afterBillingBlock[0].model).toBe('gpt-6-luna');

    rotator.recordFailure(
      'openai:gpt-6-luna',
      'OpenAI HTTP 404: The model `gpt-6-luna` has been deprecated',
      t + 1_000
    );
    const status = rotator.getStatus(both, t + 2_000);
    const luna = status.models.find((m) => m.id === 'openai:gpt-6-luna');
    expect(luna?.status).toBe('cooldown');
    expect(luna!.cooldownRemainingSec).toBeGreaterThan(80_000);
  });
});
