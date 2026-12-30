import React, { useMemo, useState } from 'react';
import {
  Bookmark,
  ExternalLink,
  Languages,
  Loader2,
  MapPin,
  Search,
} from 'lucide-react';
import type { CategoryId, FeedItem, TimeWindow, TranslatedArticle } from '../types.ts';
import { CATEGORY_ORDER, MYANMAR_CATEGORIES } from '../lib/classifier.ts';
import { isWithinTimeWindow } from '../lib/clustering.ts';

interface FeedPanelProps {
  items: FeedItem[];
  translations: Record<string, TranslatedArticle>;
  translatingIds: Set<string>;
  onTranslateItem: (item: FeedItem) => void;
  onTranslateVisibleBatch: (items: FeedItem[]) => void;
  onLocateOnMap: (item: FeedItem) => void;
  onBookmarkItem: (item: FeedItem) => void;
  bookmarkedIds: Set<string>;
  selectedCategory: CategoryId | 'all';
  onSelectCategory: (cat: CategoryId | 'all') => void;
  selectedState: string;
  onClearState: () => void;
  timeWindow: TimeWindow;
  hotspotLabel?: string | null;
  onClearHotspot?: () => void;
  activeKeywords: string[];
  translationError: string | null;
}

function safeExternalUrl(raw: string): string {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch {
    return '';
  }
}

export const FeedPanel: React.FC<FeedPanelProps> = ({
  items,
  translations,
  translatingIds,
  onTranslateItem,
  onTranslateVisibleBatch,
  onLocateOnMap,
  onBookmarkItem,
  bookmarkedIds,
  selectedCategory,
  onSelectCategory,
  selectedState,
  onClearState,
  timeWindow,
  hotspotLabel,
  onClearHotspot,
  activeKeywords,
  translationError,
}) => {
  const [query, setQuery] = useState('');
  const [langFilter, setLangFilter] = useState<'all' | 'my' | 'en'>('all');
  const [limitCount, setLimitCount] = useState(25);
  const [corroboratedOnly, setCorroboratedOnly] = useState(false);

  const normalizedState = selectedState || 'all';

  const kwLower = useMemo(
    () => activeKeywords.map((k) => k.toLowerCase()),
    [activeKeywords]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (selectedCategory !== 'all' && item.category !== selectedCategory) return false;
      if (normalizedState !== 'all' && item.geo?.state !== normalizedState) return false;
      if (langFilter === 'my' && item.lang !== 'my') return false;
      if (langFilter === 'en' && item.lang === 'my') return false;
      if (corroboratedOnly && (item.corroborationCount ?? 1) < 2) return false;
      if (!isWithinTimeWindow(item.published, timeWindow)) return false;
      if (q) {
        const hay = `${item.title} ${item.summary} ${item.sourceName} ${item.geo?.location ?? ''} ${item.geo?.state ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, query, selectedCategory, normalizedState, langFilter, corroboratedOnly, timeWindow]);

  const visible = filtered.slice(0, limitCount);
  const untranslatedVisible = visible.filter(
    (it) => it.lang !== 'my' && !translations[it.id]
  );

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
      {/* Header & Controls */}
      <div className="space-y-3 border-b border-slate-200 dark:border-slate-800 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Live News &amp; OSINT Feed
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {filtered.length} matching reports · Burmese articles shown natively, English articles include instant Translate
            </p>
          </div>
          {untranslatedVisible.length > 0 && (
            <button
              type="button"
              onClick={() => onTranslateVisibleBatch(untranslatedVisible.slice(0, 8))}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-700 transition-colors whitespace-nowrap shrink-0"
            >
              <Languages className="h-3.5 w-3.5" />
              Translate Batch ({Math.min(8, untranslatedVisible.length)})
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search townships, actors, English or Burmese..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 py-1.5 pl-9 pr-3 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-950 p-0.5">
            {(
              [
                ['all', 'All'],
                ['my', 'Burmese'],
                ['en', 'English'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setLangFilter(val)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  langFilter === val
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setCorroboratedOnly((v) => !v)}
            className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              corroboratedOnly
                ? 'border-emerald-500/50 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            Corroborated only
          </button>

          {normalizedState !== 'all' && (
            <button
              type="button"
              onClick={onClearState}
              className="rounded-lg border border-sky-500/40 bg-sky-50 dark:bg-sky-950/50 px-2.5 py-1 text-xs font-medium text-sky-700 dark:text-sky-300"
            >
              Region: {normalizedState} ×
            </button>
          )}

          {hotspotLabel && onClearHotspot && (
            <button
              type="button"
              onClick={onClearHotspot}
              className="rounded-lg border border-amber-500/40 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 text-xs font-medium text-amber-800 dark:text-amber-300"
            >
              Hotspot: {hotspotLabel} ×
            </button>
          )}
        </div>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => onSelectCategory('all')}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              selectedCategory === 'all'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            All Categories
          </button>
          {CATEGORY_ORDER.map((catId) => (
            <button
              key={catId}
              type="button"
              onClick={() => onSelectCategory(catId)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                selectedCategory === catId
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {MYANMAR_CATEGORIES[catId].shortLabel}
            </button>
          ))}
        </div>

        {translationError && (
          <p className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
            {translationError}
          </p>
        )}
      </div>

      {/* Feed Items */}
      <div className="divide-y divide-slate-200 dark:divide-slate-800">
        {visible.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No articles match the current filters.
          </div>
        ) : (
          visible.map((item) => {
            const tr = translations[item.id];
            const isTranslating = translatingIds.has(item.id);
            const kwMatches = kwLower.filter((kw) =>
              `${item.title} ${item.summary}`.toLowerCase().includes(kw)
            );
            const link = safeExternalUrl(item.url);
            const isBookmarked = bookmarkedIds.has(item.id);

            return (
              <article key={item.id} className="p-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors">
                {/* Unboxed metadata row (zero-pill discipline) */}
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-medium" style={{ color: item.color }}>
                    {item.categoryLabel}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{item.sourceName}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {new Date(item.published).toLocaleString(undefined, {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                  {item.geo && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        {item.geo.location}, {item.geo.state}
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>{item.lang === 'my' ? 'Burmese' : item.lang.toUpperCase()}</span>
                  {(item.corroborationCount ?? 1) >= 2 ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span
                        className="font-medium text-emerald-600 dark:text-emerald-400"
                        title={(item.corroboratedSources ?? []).join(', ')}
                      >
                        Corroborated ({item.corroborationCount} sources)
                      </span>
                    </>
                  ) : (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-400 dark:text-slate-500">Single source</span>
                    </>
                  )}
                  {tr?.cached && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-sky-600 dark:text-sky-400">Cached MY</span>
                    </>
                  )}
                </div>

                {/* Burmese Translation (shown prominently above original when available) */}
                {tr ? (
                  <div className="mt-2 space-y-1">
                    <h3 className="text-[15px] font-semibold text-slate-900 dark:text-slate-50 font-myanmar leading-relaxed">
                      {tr.titleMy}
                    </h3>
                    {tr.summaryMy && (
                      <p className="text-xs text-slate-700 dark:text-slate-300 font-myanmar leading-relaxed">
                        {tr.summaryMy}
                      </p>
                    )}
                    <p className="pt-1 text-xs text-slate-500 dark:text-slate-400">
                      Original: {item.title}
                    </p>
                  </div>
                ) : (
                  <div className="mt-1.5">
                    <h3 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 leading-snug font-myanmar">
                      {item.title}
                    </h3>
                    {item.summary && (
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-2 font-myanmar">
                        {item.summary}
                      </p>
                    )}
                  </div>
                )}

                {/* Secondary context + Actions */}
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {item.burnedHouses !== null && (
                      <span className="font-mono text-orange-600 dark:text-orange-400">
                        {item.burnedHouses} homes burned
                      </span>
                    )}
                    {item.reportedKilled !== null && (
                      <span className="font-mono text-red-600 dark:text-red-400">
                        {item.reportedKilled} reported killed
                      </span>
                    )}
                    {item.actors.length > 0 && <span>Actors: {item.actors.join(', ')}</span>}
                    {kwMatches.length > 0 && (
                      <span className="text-sky-600 dark:text-sky-400">
                        Watchlist: {kwMatches.slice(0, 3).join(', ')}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {item.lang !== 'my' && (
                      <button
                        type="button"
                        disabled={isTranslating}
                        onClick={() => onTranslateItem(item)}
                        className="inline-flex items-center gap-1 rounded-md border border-sky-500/40 bg-sky-50 dark:bg-sky-950/40 px-2.5 py-1 text-xs font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/50 disabled:opacity-60 transition-colors whitespace-nowrap"
                      >
                        {isTranslating ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Languages className="h-3 w-3" />
                        )}
                        {tr ? 'Translated' : isTranslating ? 'Translating...' : 'Translate'}
                      </button>
                    )}

                    {item.geo && (
                      <button
                        type="button"
                        onClick={() => onLocateOnMap(item)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                      >
                        <MapPin className="h-3 w-3" />
                        Map
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onBookmarkItem(item)}
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors whitespace-nowrap ${
                        isBookmarked
                          ? 'border-amber-500/50 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Bookmark className="h-3 w-3" />
                      {isBookmarked ? 'Saved' : 'Save'}
                    </button>

                    {link && (
                      <a
                        href={link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                      >
                        Source
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>

      {filtered.length > limitCount && (
        <div className="border-t border-slate-200 dark:border-slate-800 p-3 text-center">
          <button
            type="button"
            onClick={() => setLimitCount((c) => c + 25)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            Load More ({filtered.length - limitCount} remaining)
          </button>
        </div>
      )}
    </section>
  );
};
