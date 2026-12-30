import React, { useMemo, useState } from 'react';
import { Download, Network, Radar } from 'lucide-react';
import type {
  ArticleCluster,
  ConvergenceHotspot,
  EntityGraph,
  EntityGraphNode,
  FocalPoint,
} from '../types.ts';
import { exportEntityGraphToCanvas } from '../lib/clustering.ts';

interface ClusteringPanelProps {
  clusters: ArticleCluster[];
  convergenceHotspots: ConvergenceHotspot[];
  focalPoints: FocalPoint[];
  topActors: Array<{ actor: string; count: number }>;
  entityGraph: EntityGraph;
  onSelectClusterFilter: (state: string) => void;
  onSelectHotspot?: (spot: ConvergenceHotspot) => void;
}

const NODE_COLORS: Record<EntityGraphNode['type'], string> = {
  Event: '#EF4444',
  Place: '#0EA5E9',
  Organization: '#F59E0B',
  Source: '#10B981',
  Keyword: '#8B5CF6',
  Fatality: '#E11D48',
  HumanImpact: '#14B8A6',
};

export const ClusteringPanel: React.FC<ClusteringPanelProps> = ({
  clusters,
  convergenceHotspots,
  focalPoints,
  topActors,
  entityGraph,
  onSelectClusterFilter,
  onSelectHotspot,
}) => {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const layout = useMemo(() => {
    const nodes = entityGraph.nodes.slice(0, 28);
    const width = 760;
    const height = 340;
    const cx = width / 2;
    const cy = height / 2;
    const positioned = nodes.map((node, i) => {
      const ring = i < 6 ? 78 : i < 16 ? 128 : 158;
      const angle = (i / Math.max(1, nodes.length)) * Math.PI * 2;
      return {
        ...node,
        x: cx + Math.cos(angle) * ring * 1.45,
        y: cy + Math.sin(angle) * ring * 0.85,
      };
    });
    const byId = new Map(positioned.map((n) => [n.id, n]));
    const edges = entityGraph.edges
      .map((e) => {
        const s = byId.get(e.source);
        const t = byId.get(e.target);
        return s && t ? { ...e, x1: s.x, y1: s.y, x2: t.x, y2: t.y } : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
    return { width, height, positioned, edges };
  }, [entityGraph]);

  const handleDownloadCanvas = () => {
    const content = exportEntityGraphToCanvas(entityGraph);
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'myanmar-entity-graph.canvas';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Topic & Geo Clusters */}
      <section>
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Data Clustering Analysis
          </h2>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            {clusters.length} active topic/state clusters
          </span>
        </div>

        {clusters.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-center text-sm text-slate-500">
            Waiting for incoming reports to compute topic clusters.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {clusters.map((cluster) => (
              <button
                key={cluster.id}
                type="button"
                onClick={() => onSelectClusterFilter(cluster.dominantState)}
                className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 hover:border-sky-500/60 transition-colors"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-medium" style={{ color: cluster.color }}>
                    {cluster.label}
                  </span>
                  <span className="font-mono tabular-nums">
                    {cluster.count} reports · sev {cluster.avgSeverity}
                  </span>
                </div>
                <p className="mt-2 line-clamp-2 text-sm font-medium text-slate-900 dark:text-slate-100 font-myanmar">
                  {cluster.sampleTitle}
                </p>
                <div className="mt-2.5 flex flex-wrap gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                  {cluster.dominantActors.length > 0 && (
                    <span>Actors: {cluster.dominantActors.join(', ')}</span>
                  )}
                  {cluster.burmeseCount > 0 && (
                    <span>· {cluster.burmeseCount} Burmese</span>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Convergence Hotspots & Focal Townships */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="mb-3 flex items-center gap-2">
            <Radar className="h-4 w-4 text-amber-500" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Geo-Convergence Hotspots
            </h3>
          </div>
          {convergenceHotspots.length === 0 ? (
            <p className="text-xs text-slate-500">No multi-domain grid overlaps detected yet.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {convergenceHotspots.slice(0, 6).map((spot) => (
                <button
                  key={spot.id}
                  type="button"
                  onClick={() =>
                    onSelectHotspot
                      ? onSelectHotspot(spot)
                      : spot.state && onSelectClusterFilter(spot.state)
                  }
                  className="w-full py-2.5 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded px-1 -mx-1 transition-colors"
                >
                  <div className="flex items-center justify-between font-medium text-slate-900 dark:text-slate-100">
                    <span>{spot.nearestTownship || 'Myanmar'} ({spot.state})</span>
                    <span className="font-mono text-amber-600 dark:text-amber-400">
                      {spot.convergenceScore}
                    </span>
                  </div>
                  <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                    {spot.eventCount} events · {spot.signalTypes.join(' / ')} · Zoom &amp; filter
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
            Focal Townships (Multi-Signal)
          </h3>
          {focalPoints.length === 0 ? (
            <p className="text-xs text-slate-500">No townships with multiple concurrent reports.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {focalPoints.slice(0, 6).map((fp) => (
                <button
                  key={fp.entity}
                  type="button"
                  onClick={() => onSelectClusterFilter(fp.state)}
                  className="w-full py-2.5 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded px-1 -mx-1 transition-colors"
                >
                  <div className="flex items-center justify-between font-medium text-slate-900 dark:text-slate-100">
                    <span>{fp.entity} · {fp.state}</span>
                    <span className="font-mono">{fp.signalCount}</span>
                  </div>
                  <div className="mt-0.5 text-slate-500 dark:text-slate-400 truncate">
                    {fp.types.join(', ')}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
            Top Mentioned Actors
          </h3>
          {topActors.length === 0 ? (
            <p className="text-xs text-slate-500">No named actors extracted in the current window.</p>
          ) : (
            <div className="space-y-2">
              {topActors.slice(0, 8).map((row) => {
                const maxCount = Math.max(1, topActors[0]?.count ?? 1);
                const pct = Math.round((row.count / maxCount) * 100);
                return (
                  <div key={row.actor} className="text-xs">
                    <div className="flex justify-between text-slate-800 dark:text-slate-200">
                      <span>{row.actor}</span>
                      <span className="font-mono tabular-nums">{row.count}</span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div className="h-full bg-sky-500" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Entity Graph SVG + Obsidian Canvas export */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Network className="h-4 w-4 text-sky-500" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Entity Relationship Graph
            </h3>
            <span className="text-xs font-mono text-slate-500">
              · {entityGraph.nodes.length} nodes / {entityGraph.edges.length} edges
            </span>
          </div>
          <button
            type="button"
            onClick={handleDownloadCanvas}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            Export .canvas
          </button>
        </div>

        <div className="overflow-x-auto">
          <svg
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            className="h-[300px] w-full min-w-[520px] rounded-lg bg-slate-50 dark:bg-slate-950"
          >
            {layout.edges.map((e) => {
              const highlighted = selectedNodeId === e.source || selectedNodeId === e.target;
              return (
                <line
                  key={e.id}
                  x1={e.x1}
                  y1={e.y1}
                  x2={e.x2}
                  y2={e.y2}
                  stroke={highlighted ? '#38BDF8' : '#64748B'}
                  strokeOpacity={highlighted ? 0.85 : 0.25}
                  strokeWidth={highlighted ? 1.8 : 1}
                />
              );
            })}
            {layout.positioned.map((node) => {
              const r = Math.min(18, Math.max(6, 5 + node.weight * 1.4));
              const isSelected = selectedNodeId === node.id;
              return (
                <g
                  key={node.id}
                  onClick={() => setSelectedNodeId(isSelected ? null : node.id)}
                  className="cursor-pointer"
                >
                  <circle
                    cx={node.x}
                    cy={node.y}
                    r={r}
                    fill={NODE_COLORS[node.type]}
                    fillOpacity={isSelected ? 1 : 0.82}
                    stroke={isSelected ? '#FFFFFF' : 'transparent'}
                    strokeWidth={2}
                  />
                  <text
                    x={node.x}
                    y={node.y + r + 11}
                    textAnchor="middle"
                    fontSize="9"
                    fill="#94A3B8"
                  >
                    {node.label.slice(0, 18)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </section>
    </div>
  );
};
