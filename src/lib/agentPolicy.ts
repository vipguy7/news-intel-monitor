export interface FeedCircuitState {
  failures: number;
  openUntil: number;
  lastError?: string;
}

export interface BudgetState {
  timestamps: number[];
  windowMs: number;
  maxCalls: number;
}

/**
 * Computes exponential backoff duration in ms capped at 10 minutes
 * so failing or rate-limited feeds do not exhaust free-tier quotas.
 */
export function computeBackoffMs(failures: number, baseMs = 15_000, maxMs = 600_000): number {
  if (failures <= 0) return 0;
  return Math.min(maxMs, baseMs * 2 ** Math.min(failures - 1, 6));
}

export function shouldSkipCircuit(state: FeedCircuitState | undefined, now = Date.now()): boolean {
  if (!state) return false;
  return state.openUntil > now;
}

export function recordCircuitFailure(
  prev: FeedCircuitState | undefined,
  error: string,
  now = Date.now()
): FeedCircuitState {
  const failures = (prev?.failures ?? 0) + 1;
  const backoffMs = failures >= 2 ? computeBackoffMs(failures - 1) : 5_000;
  return {
    failures,
    openUntil: now + backoffMs,
    lastError: error.slice(0, 160),
  };
}

export function consumeBudget(state: BudgetState, now = Date.now()): { allowed: boolean; next: BudgetState; used: number } {
  const pruned = state.timestamps.filter((t) => now - t < state.windowMs);
  if (pruned.length >= state.maxCalls) {
    return {
      allowed: false,
      used: pruned.length,
      next: { ...state, timestamps: pruned },
    };
  }
  const updated = [...pruned, now];
  return {
    allowed: true,
    used: updated.length,
    next: { ...state, timestamps: updated },
  };
}

/**
 * Determines optimal UI polling cadence vs upstream fetch interval
 * so the dashboard stays fresh every 5s without burning upstream quotas.
 */
export function recommendPollIntervalMs(params: {
  feedsOk: number;
  feedsTotal: number;
  budgetUsed: number;
  budgetLimit: number;
}): { status: 'healthy' | 'throttled' | 'degraded'; recommendedPollMs: number; reason: string } {
  const ratio = params.feedsTotal > 0 ? params.feedsOk / params.feedsTotal : 0;
  const budgetPct = params.budgetLimit > 0 ? params.budgetUsed / params.budgetLimit : 0;

  if (budgetPct >= 0.85) {
    return {
      status: 'throttled',
      recommendedPollMs: 30_000,
      reason: 'Upstream call budget near limit; serving cached snapshots to protect free-tier quota.',
    };
  }
  if (params.feedsTotal > 0 && ratio < 0.45) {
    return {
      status: 'degraded',
      recommendedPollMs: 15_000,
      reason: `Only ${params.feedsOk}/${params.feedsTotal} feeds responded; backing off failing sources.`,
    };
  }
  return {
    status: 'healthy',
    recommendedPollMs: 5_000,
    reason: 'All telemetry healthy; UI polls cached snapshot every 5s while upstream pools refresh on adaptive intervals.',
  };
}
