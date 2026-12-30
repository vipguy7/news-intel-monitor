/**
 * Multi-provider free-tier AI model rotation engine.
 * Rotates round-robin across configured Gemini and OpenAI lightweight models,
 * tracks per-model rolling call windows, and applies automatic cooldowns on
 * 429/quota/5xx failures so token usage stays evenly distributed.
 */

export type AiProvider = 'gemini' | 'openai';

export interface RotatableModelSpec {
  id: string;
  provider: AiProvider;
  model: string;
  label: string;
  maxCallsPerWindow: number;
}

export interface ModelRuntimeMetrics {
  timestamps: number[];
  cooldownUntil: number;
  consecutiveFailures: number;
  totalCalls: number;
  totalFailures: number;
  lastUsedAt: string | null;
  lastError: string | null;
}

export interface ModelPoolStatusItem {
  id: string;
  provider: AiProvider;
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

export const FREE_TIER_MODEL_POOL: RotatableModelSpec[] = [
  {
    id: 'gemini:gemini-helium',
    provider: 'gemini',
    model: 'gemini-helium',
    label: 'Gemini Helium',
    maxCallsPerWindow: 20,
  },
  {
    id: 'openai:gpt-6-luna',
    provider: 'openai',
    model: 'gpt-6-luna',
    label: 'OpenAI GPT-6 Luna',
    maxCallsPerWindow: 20,
  },
  {
    id: 'gemini:gemini-3.5-flash-lite',
    provider: 'gemini',
    model: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash Lite',
    maxCallsPerWindow: 25,
  },
  {
    id: 'openai:gpt-5.4-nano',
    provider: 'openai',
    model: 'gpt-5.4-nano',
    label: 'OpenAI GPT-5.4 Nano',
    maxCallsPerWindow: 15,
  },
  {
    id: 'gemini:gemini-4-hydrogen',
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    maxCallsPerWindow: 15,
  },
  {
    id: 'openai:gpt-5.4-mini',
    provider: 'openai',
    model: 'gpt-5.4-mini',
    label: 'OpenAI GPT-5.4 Mini',
    maxCallsPerWindow: 10,
  },
];

export const DEFAULT_WINDOW_MS = 10 * 60 * 1000;

export class ModelRotator {
  private readonly pool: RotatableModelSpec[];
  private readonly windowMs: number;
  private readonly metrics = new Map<string, ModelRuntimeMetrics>();
  private cursor = 0;

  constructor(pool: RotatableModelSpec[] = FREE_TIER_MODEL_POOL, windowMs = DEFAULT_WINDOW_MS) {
    this.pool = pool;
    this.windowMs = windowMs;
    for (const spec of this.pool) {
      this.metrics.set(spec.id, {
        timestamps: [],
        cooldownUntil: 0,
        consecutiveFailures: 0,
        totalCalls: 0,
        totalFailures: 0,
        lastUsedAt: null,
        lastError: null,
      });
    }
  }

  private getMetric(id: string): ModelRuntimeMetrics {
    let m = this.metrics.get(id);
    if (!m) {
      m = {
        timestamps: [],
        cooldownUntil: 0,
        consecutiveFailures: 0,
        totalCalls: 0,
        totalFailures: 0,
        lastUsedAt: null,
        lastError: null,
      };
      this.metrics.set(id, m);
    }
    return m;
  }

  private prune(metric: ModelRuntimeMetrics, now: number): void {
    metric.timestamps = metric.timestamps.filter((t) => now - t < this.windowMs);
  }

  /**
   * Returns ordered candidate models eligible for the next request,
   * starting from the rotating round-robin cursor and skipping models
   * in cooldown, at window capacity, or missing provider API keys.
   */
  public getCandidates(
    availableProviders: Record<AiProvider, boolean>,
    excludeIds: Set<string> = new Set(),
    now = Date.now()
  ): RotatableModelSpec[] {
    const out: RotatableModelSpec[] = [];
    const n = this.pool.length;
    for (let offset = 0; offset < n; offset++) {
      const idx = (this.cursor + offset) % n;
      const spec = this.pool[idx];
      if (!availableProviders[spec.provider]) continue;
      if (excludeIds.has(spec.id)) continue;
      const m = this.getMetric(spec.id);
      this.prune(m, now);
      if (m.cooldownUntil > now) continue;
      if (m.timestamps.length >= spec.maxCallsPerWindow) continue;
      out.push(spec);
    }
    return out;
  }

  /**
   * Advances round-robin cursor past the selected model and records successful usage.
   */
  public recordSuccess(id: string, now = Date.now()): void {
    const m = this.getMetric(id);
    this.prune(m, now);
    m.timestamps.push(now);
    m.consecutiveFailures = 0;
    m.cooldownUntil = 0;
    m.totalCalls += 1;
    m.lastUsedAt = new Date(now).toISOString();
    m.lastError = null;

    const idx = this.pool.findIndex((s) => s.id === id);
    if (idx >= 0) {
      this.cursor = (idx + 1) % this.pool.length;
    }
  }

  /**
   * Puts a failing model into cooldown and advances cursor.
   * - Deprecated / 404 models enter a 24h cooldown so retries never hammer retired IDs.
   * - Project-level 403 billing / free-tier-unavailable errors pause all models for that provider (1h).
   * - 429 / quota errors use longer exponential backoff (180s–600s).
   */
  public recordFailure(id: string, errorMessage: string, now = Date.now()): void {
    const m = this.getMetric(id);
    this.prune(m, now);
    m.consecutiveFailures += 1;
    m.totalFailures += 1;
    m.lastError = errorMessage.slice(0, 180);

    const isDeprecatedOrMissing = /404|deprecated|model_not_found|does not exist|retired/i.test(errorMessage);
    const isProjectBillingBlock =
      /403/.test(errorMessage) &&
      /free tier is not available|billing|project-unavailable|upgrade to the paid tier/i.test(errorMessage);
    const isQuota = /429|quota|rate|limit|exhausted|insufficient_quota/i.test(errorMessage);

    if (isProjectBillingBlock) {
      const targetSpec = this.pool.find((s) => s.id === id);
      const providerCooldownMs = 60 * 60 * 1000;
      const reason = 'Provider free tier unavailable on this project (billing required).';
      if (targetSpec) {
        for (const spec of this.pool) {
          if (spec.provider !== targetSpec.provider) continue;
          const pm = this.getMetric(spec.id);
          pm.cooldownUntil = now + providerCooldownMs;
          pm.lastError = reason;
        }
      } else {
        m.cooldownUntil = now + providerCooldownMs;
      }
    } else if (isDeprecatedOrMissing) {
      m.cooldownUntil = now + 24 * 60 * 60 * 1000;
    } else {
      const baseMs = isQuota ? 180_000 : 45_000;
      const cooldownMs = Math.min(600_000, baseMs * 2 ** Math.min(m.consecutiveFailures - 1, 3));
      m.cooldownUntil = now + cooldownMs;
    }

    const idx = this.pool.findIndex((s) => s.id === id);
    if (idx >= 0) {
      this.cursor = (idx + 1) % this.pool.length;
    }
  }

  public getStatus(
    availableProviders: Record<AiProvider, boolean>,
    now = Date.now()
  ): {
    windowMinutes: number;
    activeModels: number;
    totalWindowUsed: number;
    totalWindowLimit: number;
    models: ModelPoolStatusItem[];
  } {
    let totalWindowUsed = 0;
    let totalWindowLimit = 0;
    let activeModels = 0;

    const models: ModelPoolStatusItem[] = this.pool.map((spec) => {
      const configured = Boolean(availableProviders[spec.provider]);
      const m = this.getMetric(spec.id);
      this.prune(m, now);
      const callsInWindow = m.timestamps.length;
      const cooldownRemainingSec = m.cooldownUntil > now ? Math.ceil((m.cooldownUntil - now) / 1000) : 0;

      if (configured) {
        totalWindowUsed += callsInWindow;
        totalWindowLimit += spec.maxCallsPerWindow;
      }

      let status: ModelPoolStatusItem['status'] = 'ready';
      if (!configured) {
        status = 'unconfigured';
      } else if (cooldownRemainingSec > 0) {
        status = 'cooldown';
      } else if (callsInWindow >= spec.maxCallsPerWindow) {
        status = 'limit_reached';
      } else {
        activeModels += 1;
      }

      return {
        id: spec.id,
        provider: spec.provider,
        model: spec.model,
        label: spec.label,
        configured,
        callsInWindow,
        maxCallsPerWindow: spec.maxCallsPerWindow,
        cooldownRemainingSec,
        totalCalls: m.totalCalls,
        totalFailures: m.totalFailures,
        status,
        lastUsedAt: m.lastUsedAt,
        lastError: m.lastError,
      };
    });

    return {
      windowMinutes: Math.round(this.windowMs / 60_000),
      activeModels,
      totalWindowUsed,
      totalWindowLimit,
      models,
    };
  }
}
