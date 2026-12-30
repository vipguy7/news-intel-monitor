import React from 'react';
import { Bell, MapPin, ShieldCheck, X } from 'lucide-react';
import type { FeedItem, TimeWindow } from '../types.ts';

interface QuietDigestDrawerProps {
  open: boolean;
  onClose: () => void;
  items: FeedItem[];
  timeWindow: TimeWindow;
  onLocateOnMap: (item: FeedItem) => void;
}

/**
 * Quiet Digest Mode panel: presents high-severity and multi-source corroborated
 * updates inside the dashboard with zero browser pop-up interruptions.
 */
export const QuietDigestDrawer: React.FC<QuietDigestDrawerProps> = ({
  open,
  onClose,
  items,
  timeWindow,
  onLocateOnMap,
}) => {
  if (!open) return null;

  const corroborated = items.filter((i) => (i.corroborationCount ?? 1) >= 2);
  const highSeverity = items.filter((i) => i.severity >= 8);
  const digest = [...items]
    .sort((a, b) => {
      const scoreA = (a.corroborationCount ?? 1) * 3 + a.severity;
      const scoreB = (b.corroborationCount ?? 1) * 3 + b.severity;
      return scoreB - scoreA;
    })
    .slice(0, 18);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]">
      <div className="flex h-full w-full max-w-md flex-col border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Quiet Digest ({timeWindow.toUpperCase()})
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                No pop-up alerts · Ranked by corroboration and severity
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close digest"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2 border-b border-slate-200 dark:border-slate-800 px-5 py-3 text-center">
          <div>
            <p className="text-[10px] uppercase tracking-wider text-slate-500">In Window</p>
            <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {items.length}
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wider text-slate-500">Corroborated</p>
            <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
              {corroborated.length}
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wider text-slate-500">High Sev</p>
            <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-rose-600 dark:text-rose-400">
              {highSeverity.length}
            </p>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
          {digest.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500">
              No reports fall inside the selected {timeWindow} window.
            </p>
          ) : (
            digest.map((item) => (
              <div key={item.id} className="px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="font-medium" style={{ color: item.color }}>
                    {item.categoryLabel}
                  </span>
                  <span>·</span>
                  <span>Sev {item.severity}</span>
                  {(item.corroborationCount ?? 1) >= 2 && (
                    <>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                        <ShieldCheck className="h-3 w-3" />
                        {item.corroborationCount} sources
                      </span>
                    </>
                  )}
                </div>
                <p className="mt-1 text-xs font-medium text-slate-900 dark:text-slate-100 leading-snug font-myanmar">
                  {item.title}
                </p>
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span>
                    {item.geo ? `${item.geo.location}, ${item.geo.state}` : item.sourceName}
                  </span>
                  {item.geo && (
                    <button
                      type="button"
                      onClick={() => {
                        onLocateOnMap(item);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 font-medium text-sky-600 dark:text-sky-400 hover:underline"
                    >
                      <MapPin className="h-3 w-3" />
                      View on map
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
