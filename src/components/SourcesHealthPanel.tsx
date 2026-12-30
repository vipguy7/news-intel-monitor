import React, { useEffect, useState } from 'react';
import {
  Activity,
  Copy,
  Check,
  ExternalLink,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import type { AgentHealthReport, DashboardSnapshot, ModelPoolStatus } from '../types.ts';

interface SourcesHealthPanelProps {
  snapshot: DashboardSnapshot | null;
  agentReport: AgentHealthReport | null;
  onRunAgentHealth: () => Promise<void>;
  agentBusy: boolean;
}

const FLUTTER_SNIPPET = `// Optional Flutter mobile companion reference using google_news RSS
import 'package:google_news/google_news.dart';

Future<List<NewsItem>> fetchMyanmarNews() async {
  final news = GoogleNews();
  return news.search('Myanmar (airstrike OR village OR border)',
    language: 'en', country: 'US');
}`;

function safeExternalUrl(raw?: string): string {
  if (!raw) return '';
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch {
    return '';
  }
}

function statusColor(status: string): string {
  switch (status) {
    case 'ok':
    case 'healthy':
    case 'configured':
      return 'text-emerald-600 dark:text-emerald-400';
    case 'stale':
    case 'degraded':
    case 'throttled':
    case 'rate_limited':
      return 'text-amber-600 dark:text-amber-400';
    default:
      return 'text-rose-600 dark:text-rose-400';
  }
}

export const SourcesHealthPanel: React.FC<SourcesHealthPanelProps> = ({
  snapshot,
  agentReport,
  onRunAgentHealth,
  agentBusy,
}) => {
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [livePool, setLivePool] = useState<ModelPoolStatus | null>(null);

  const report = agentReport ?? snapshot?.agentHealth ?? null;
  const rotationPool = report?.rotationPool ?? livePool;
  const runs = snapshot?.sourcesHealth.runs ?? [];
  const xSources = snapshot?.sourcesHealth.xOsintSources ?? [];
  const telegramSources = snapshot?.sourcesHealth.telegramCandidates ?? [];
  const catalog = snapshot?.sourcesHealth.sourceCatalog ?? [];

  useEffect(() => {
    if (report?.rotationPool) return;
    let active = true;
    fetch('/api/ai/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { rotationPool?: ModelPoolStatus } | null) => {
        if (active && data?.rotationPool) {
          setLivePool(data.rotationPool);
        }
      })
      .catch(() => {
        // Ignore transient status fetch failures
      });
    return () => {
      active = false;
    };
  }, [report?.rotationPool, agentBusy]);

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(FLUTTER_SNIPPET);
      setCopiedSnippet(true);
      setTimeout(() => setCopiedSnippet(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="space-y-6">
      {/* AI Health & Quota Agent Summary */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                AI Health &amp; Quota Pooling Agent
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Your UI refreshes smoothly every 5 seconds from server cache while upstream RSS and USGS feeds pool on a 120-second schedule with exponential backoff to protect free-tier limits.
            </p>
          </div>
          <button
            onClick={onRunAgentHealth}
            disabled={agentBusy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-sky-600 px-3.5 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50 shrink-0"
          >
            {agentBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            Run AI Health Check
          </button>
        </div>

        {report && (
          <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Status
                </p>
                <p className={`mt-1 text-sm font-semibold uppercase font-mono ${statusColor(report.status)}`}>
                  {report.status}
                </p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Recommended Poll
                </p>
                <p className="mt-1 text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {Math.round(report.recommendedPollMs / 1000)}s
                </p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  AI Window Budget
                </p>
                <p className="mt-1 text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {report.upstreamBudgetUsed} / {report.upstreamBudgetLimit}
                </p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Backoff Feeds
                </p>
                <p className="mt-1 text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {report.activeBackoffFeeds.length}
                </p>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              {report.summary}{' '}
              <span className="text-slate-500 dark:text-slate-400 font-mono text-[11px]">
                · {report.aiEnhanced ? 'AI-reviewed' : 'Policy engine'} · {new Date(report.generatedAt).toLocaleTimeString()}
              </span>
            </p>
            {report.activeBackoffFeeds.length > 0 && (
              <p className="text-[11px] text-amber-600 dark:text-amber-400">
                Active circuit-breaker / degraded sources: {report.activeBackoffFeeds.join(' · ')}
              </p>
            )}
          </div>
        )}
      </section>

      {/* Free-Tier AI Model Rotation Pool */}
      {rotationPool && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Free-Tier AI Model Rotation Pool ({rotationPool.activeModels} ready)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Round-robin rotation across Gemini and OpenAI lightweight models with automatic failover on rate limits · Window {rotationPool.windowMinutes}m · Used{' '}
                <span className="font-mono tabular-nums">{rotationPool.totalWindowUsed}</span> /{' '}
                <span className="font-mono tabular-nums">{rotationPool.totalWindowLimit}</span>
              </p>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Server keys only: GEMINI_API_KEY · optional OPENAI_API_KEY
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Model</th>
                  <th className="px-4 py-2.5 font-medium">Provider</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium text-right">Window Usage</th>
                  <th className="px-4 py-2.5 font-medium text-right">Total Calls</th>
                  <th className="px-4 py-2.5 font-medium text-right">Last Used</th>
                  <th className="px-4 py-2.5 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {rotationPool.models.map((entry) => {
                  const statusClass =
                    entry.status === 'ready'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : entry.status === 'cooldown'
                      ? 'text-amber-600 dark:text-amber-400'
                      : entry.status === 'limit_reached'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-500 dark:text-slate-400';
                  const statusText =
                    entry.status === 'cooldown'
                      ? `cooldown ${entry.cooldownRemainingSec}s`
                      : entry.status.replace('_', ' ');
                  return (
                    <tr key={entry.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        <span className="font-mono text-[11px]">{entry.model}</span>
                        <span className="ml-2 text-[11px] font-normal text-slate-500 dark:text-slate-400">
                          {entry.label}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] uppercase text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {entry.provider}
                      </td>
                      <td className={`px-4 py-2.5 font-mono text-[11px] font-semibold uppercase whitespace-nowrap ${statusClass}`}>
                        {statusText}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {entry.callsInWindow} / {entry.maxCallsPerWindow}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {entry.totalCalls}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {entry.lastUsedAt ? new Date(entry.lastUsedAt).toLocaleTimeString() : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400 max-w-xs truncate">
                        {entry.status === 'unconfigured'
                          ? `Set ${entry.provider.toUpperCase()}_API_KEY in server secrets`
                          : entry.lastError || (entry.totalFailures > 0 ? `${entry.totalFailures} failed` : '—')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Live Source Telemetry Table */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Live Feed Telemetry ({runs.length} sources)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              OK {snapshot?.sourcesHealth.feedsOk ?? 0} · Degraded {snapshot?.sourcesHealth.feedsDegraded ?? 0} · Failed {snapshot?.sourcesHealth.feedsFailed ?? 0} · Stale cache {snapshot?.sourcesHealth.staleCount ?? 0}
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-950 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-4 py-2.5 font-medium">Source</th>
                <th className="px-4 py-2.5 font-medium">Tier / Lang</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium text-right">Items</th>
                <th className="px-4 py-2.5 font-medium text-right">Latency</th>
                <th className="px-4 py-2.5 font-medium text-right">Cache Age</th>
                <th className="px-4 py-2.5 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {runs.map((run) => {
                const href = safeExternalUrl(run.sourceUrl);
                return (
                  <tr key={run.name} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {href ? (
                        <a
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 hover:text-sky-600 dark:hover:text-sky-400"
                        >
                          {run.name}
                          <ExternalLink className="h-3 w-3 opacity-60" />
                        </a>
                      ) : (
                        run.name
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400 whitespace-nowrap font-mono text-[11px]">
                      {run.tier} · {run.lang.toUpperCase()}
                    </td>
                    <td className={`px-4 py-2.5 font-mono text-[11px] font-semibold uppercase whitespace-nowrap ${statusColor(run.status)}`}>
                      {run.status}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {run.itemCount}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {run.durationMs}ms
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {run.staleCache ? `${run.cacheAgeSec}s stale` : 'Fresh'}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400 max-w-xs truncate">
                      {run.error || run.coverage || '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Catalog, X OSINT & Telegram Allowlist */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Structured Data Catalog
          </h3>
          <div className="mt-3 divide-y divide-slate-200 dark:divide-slate-800">
            {catalog.map((c) => {
              const href = safeExternalUrl(c.url);
              return (
                <div key={c.id} className="py-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {href ? (
                        <a href={href} target="_blank" rel="noopener noreferrer" className="hover:text-sky-500">
                          {c.name}
                        </a>
                      ) : (
                        c.name
                      )}
                    </span>
                    <span className={`font-mono text-[10px] uppercase ${statusColor(c.status)}`}>
                      {c.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{c.note}</p>
                </div>
              );
            })}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            X / OSINT Verification Watchlist
          </h3>
          <div className="mt-3 divide-y divide-slate-200 dark:divide-slate-800">
            {xSources.map((x) => {
              const href = safeExternalUrl(x.url);
              return (
                <div key={x.id} className="py-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    {href ? (
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-slate-900 dark:text-slate-100 hover:text-sky-500"
                      >
                        {x.name} <span className="font-mono text-[11px] text-slate-500">{x.handle}</span>
                      </a>
                    ) : (
                      <span className="font-medium text-slate-900 dark:text-slate-100">{x.name}</span>
                    )}
                    <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">{x.tier}</span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{x.coverage}</p>
                </div>
              );
            })}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Telegram Candidate Channels
          </h3>
          <div className="mt-3 divide-y divide-slate-200 dark:divide-slate-800 max-h-80 overflow-y-auto">
            {telegramSources.map((t) => {
              const href = safeExternalUrl(t.url);
              return (
                <div key={t.handle} className="py-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    {href ? (
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-slate-900 dark:text-slate-100 hover:text-sky-500"
                      >
                        {t.name}
                      </a>
                    ) : (
                      <span className="font-medium text-slate-900 dark:text-slate-100">{t.name}</span>
                    )}
                    <span className="font-mono text-[11px] text-slate-500">{t.handle}</span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t.lang} · {t.coverage} · {t.tier}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Google News RSS / Flutter Package Compatibility Note */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Google News Feed Compatibility (Web PWA &amp; Flutter Reference)
            </h3>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Because this app runs as a responsive React/TypeScript web &amp; mobile PWA rather than Dart/Flutter, live Google News RSS discovery streams power the web feed directly. Teams building a native Dart/Flutter companion can query the same topic using the <code className="font-mono">google_news</code> package below.
            </p>
          </div>
          <button
            onClick={handleCopySnippet}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
          >
            {copiedSnippet ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedSnippet ? 'Copied' : 'Copy Snippet'}
          </button>
        </div>
        <pre className="mt-3 overflow-x-auto rounded-lg bg-slate-950 p-3 text-[11px] leading-relaxed text-slate-200 font-mono">
          {FLUTTER_SNIPPET}
        </pre>
      </section>
    </div>
  );
};
