import React from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import type { ArticleCluster, DailyTimelinePoint, StateBreakdownRow } from '../types.ts';

export interface LiveTickPoint {
  time: string;
  reports: number;
  feedsOk: number;
  latencyMs: number;
}

interface AnalyticsChartsProps {
  timeline: DailyTimelinePoint[];
  stateBreakdown: StateBreakdownRow[];
  clusters: ArticleCluster[];
  liveTicks: LiveTickPoint[];
  theme: 'dark' | 'light';
}

export const AnalyticsCharts: React.FC<AnalyticsChartsProps> = ({
  timeline,
  stateBreakdown,
  clusters,
  liveTicks,
  theme,
}) => {
  const isDark = theme === 'dark';
  const gridColor = isDark ? '#1E293B' : '#E2E8F0';
  const axisColor = isDark ? '#94A3B8' : '#64748B';
  const tooltipStyle = {
    backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
    borderColor: isDark ? '#334155' : '#CBD5E1',
    color: isDark ? '#F1F5F9' : '#0F172A',
    borderRadius: 8,
    fontSize: 12,
  };

  const clusterScatter = clusters.map((c) => ({
    name: c.label,
    count: c.count,
    severity: c.avgSeverity,
    z: Math.max(80, c.count * 45),
    color: c.color,
  }));

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {/* 14-Day Activity Timeline */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            14-Day Activity Timeline
          </h3>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            Reports by category
          </span>
        </div>
        <div className="h-[240px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={timeline} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
              <XAxis
                dataKey="date"
                tickFormatter={(d: string) => d.slice(5)}
                stroke={axisColor}
                fontSize={11}
              />
              <YAxis stroke={axisColor} fontSize={11} allowDecimals={false} />
              <Tooltip contentStyle={tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Area type="monotone" dataKey="airstrike" stackId="1" stroke="#EF4444" fill="#EF4444" fillOpacity={0.35} name="Airstrike" />
              <Area type="monotone" dataKey="village_arson" stackId="1" stroke="#F97316" fill="#F97316" fillOpacity={0.35} name="Arson" />
              <Area type="monotone" dataKey="military_column" stackId="1" stroke="#EAB308" fill="#EAB308" fillOpacity={0.3} name="Ground" />
              <Area type="monotone" dataKey="artillery_drone" stackId="1" stroke="#8B5CF6" fill="#8B5CF6" fillOpacity={0.3} name="Indirect Fire" />
              <Area type="monotone" dataKey="humanitarian" stackId="1" stroke="#14B8A6" fill="#14B8A6" fillOpacity={0.25} name="Humanitarian" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Real-time 5s Telemetry Stream */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Live 5-Second Telemetry
          </h3>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            Feeds OK &amp; total reports
          </span>
        </div>
        <div className="h-[240px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={liveTicks} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
              <XAxis dataKey="time" stroke={axisColor} fontSize={11} />
              <YAxis stroke={axisColor} fontSize={11} allowDecimals={false} />
              <Tooltip contentStyle={tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Line
                type="monotone"
                dataKey="reports"
                stroke="#0EA5E9"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
                name="Active Reports"
              />
              <Line
                type="monotone"
                dataKey="feedsOk"
                stroke="#10B981"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
                name="Healthy Feeds"
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* State & Region Escalation Bar Chart */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            State &amp; Region Activity
          </h3>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            Top 8 affected regions
          </span>
        </div>
        <div className="h-[240px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={stateBreakdown.slice(0, 8)}
              layout="vertical"
              margin={{ top: 4, right: 14, left: 10, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
              <XAxis type="number" stroke={axisColor} fontSize={11} allowDecimals={false} />
              <YAxis dataKey="state" type="category" width={82} stroke={axisColor} fontSize={11} />
              <Tooltip contentStyle={tooltipStyle} />
              <Bar dataKey="airstrike" stackId="a" fill="#EF4444" name="Airstrike" />
              <Bar dataKey="village_arson" stackId="a" fill="#F97316" name="Arson" />
              <Bar dataKey="military_column" stackId="a" fill="#EAB308" name="Ground" />
              <Bar dataKey="humanitarian" stackId="a" fill="#14B8A6" name="Humanitarian" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Clustering Matrix Scatter Chart */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Cluster Severity Matrix
          </h3>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            Report count vs severity
          </span>
        </div>
        <div className="h-[240px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={{ top: 8, right: 12, left: -14, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
              <XAxis type="number" dataKey="count" name="Reports" stroke={axisColor} fontSize={11} allowDecimals={false} />
              <YAxis type="number" dataKey="severity" name="Avg Severity" domain={[0, 10]} stroke={axisColor} fontSize={11} />
              <ZAxis type="number" dataKey="z" range={[60, 420]} />
              <Tooltip
                contentStyle={tooltipStyle}
                cursor={{ strokeDasharray: '3 3' }}
                formatter={(val: unknown, name: unknown) => [String(val), String(name)]}
              />
              <Scatter name="Clusters" data={clusterScatter}>
                {clusterScatter.map((entry, idx) => (
                  <Cell key={`cell-${idx}`} fill={entry.color} fillOpacity={0.8} />
                ))}
              </Scatter>
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};
