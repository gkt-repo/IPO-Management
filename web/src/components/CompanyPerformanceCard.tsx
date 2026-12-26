import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3 } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { formatCrores } from '../lib/formatters';
import { cn } from '../lib/utils';
import type { IpoFinancials } from '../types/api';

type MetricFilter = 'all' | 'revenue' | 'profit' | 'totalAssets';

function yoyChange(current?: number | null, prev?: number | null): number | null {
  if (current == null || prev == null || prev === 0) return null;
  return ((current - prev) / Math.abs(prev)) * 100;
}

function formatYoY(pct: number): string {
  const sign = pct > 0 ? '+' : pct < 0 ? '-' : '';
  const abs = Math.abs(pct);
  if (abs >= 1000) return `${sign}>999%`;
  return `${sign}${abs.toFixed(abs >= 100 ? 0 : 1)}%`;
}

export function CompanyPerformanceCard({ financials }: { financials: IpoFinancials }) {
  const { resolved } = useTheme();
  const isDark = resolved === 'dark';

  const years = useMemo(
    () =>
      [...financials.years]
        .filter(
          (y) =>
            y.year.trim().length > 0 &&
            (y.revenue != null || y.profit != null || y.totalAssets != null),
        )
        .sort((a, b) => (Number.parseInt(a.year, 10) || 0) - (Number.parseInt(b.year, 10) || 0)),
    [financials.years],
  );

  const hasRevenue = years.some((y) => y.revenue != null);
  const hasProfit = years.some((y) => y.profit != null);
  const hasTotalAssets = years.some((y) => y.totalAssets != null);
  const hasNegativeProfit = years.some((y) => (y.profit ?? 0) < 0);

  const availableFilters: MetricFilter[] = useMemo(() => {
    const count = (hasRevenue ? 1 : 0) + (hasProfit ? 1 : 0) + (hasTotalAssets ? 1 : 0);
    return [
      ...(count > 1 ? (['all'] as const) : []),
      ...(hasRevenue ? (['revenue'] as const) : []),
      ...(hasProfit ? (['profit'] as const) : []),
      ...(hasTotalAssets ? (['totalAssets'] as const) : []),
    ];
  }, [hasRevenue, hasProfit, hasTotalAssets]);

  const [filter, setFilter] = useState<MetricFilter>(() => availableFilters[0] ?? 'all');
  const [selectedYearIdx, setSelectedYearIdx] = useState<number>(() => Math.max(0, years.length - 1));

  if (years.length === 0) return null;

  const activeFilter = availableFilters.includes(filter) ? filter : availableFilters[0];
  const safeIdx = Math.min(Math.max(0, selectedYearIdx), years.length - 1);
  const current = years[safeIdx];
  const previous = safeIdx > 0 ? years[safeIdx - 1] : null;
  const margin =
    current.profit != null && current.revenue != null && current.revenue > 0
      ? (current.profit / current.revenue) * 100
      : null;

  const colors = {
    revenue: isDark ? '#60a5fa' : '#2563eb',
    profit: isDark ? '#4ade80' : '#15803d',
    loss: isDark ? '#f87171' : '#dc2626',
    assets: isDark ? '#c4b5fd' : '#6d28d9',
    grid: isDark ? '#2e2e2e' : '#edf2f7',
    zero: isDark ? '#525252' : '#cbd5e1',
    axis: isDark ? '#a3a3a3' : '#64748b',
    tooltipBg: isDark ? '#1e1e1e' : '#ffffff',
    tooltipBorder: isDark ? '#404040' : '#e2e8f0',
  };

  const chartData = years.map((y) => ({
    year: y.year,
    revenue: y.revenue ?? null,
    profit: y.profit ?? null,
    totalAssets: y.totalAssets ?? null,
  }));

  const filterLabels: Record<MetricFilter, string> = {
    all: 'All',
    revenue: 'Revenue',
    profit: 'Profit',
    totalAssets: 'Assets',
  };

  const dotColors: Partial<Record<MetricFilter, string>> = {
    revenue: colors.revenue,
    profit: colors.profit,
    totalAssets: colors.assets,
  };

  return (
    <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-[18px] w-[18px] text-[var(--primary-fg)]" />
          <h3 className="text-[15px] font-bold text-[var(--text-primary)]">
            Company Performance
          </h3>
        </div>
        <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-2.5 py-0.5 text-[10.5px] font-semibold text-[var(--text-secondary)]">
          ₹ Crores • {financials.source === 'NSE' ? 'NSE' : 'Groww'}
        </span>
      </div>

      <div className="my-3 border-t border-[var(--border-subtle)]" />

      {availableFilters.length > 1 && (
        <div className="mb-3.5 grid grid-flow-col auto-cols-fr gap-1 rounded-[10px] bg-[var(--segmented-track)] p-1">
          {availableFilters.map((key) => {
            const selected = activeFilter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={cn(
                  'inline-flex items-center justify-center gap-1.5 rounded-[7px] px-2 py-1.5 text-[12px] transition',
                  selected
                    ? 'border border-[var(--border)] bg-[var(--surface)] font-bold text-[var(--text-primary)] shadow-sm'
                    : 'font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                )}
              >
                {dotColors[key] && (
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: dotColors[key], opacity: selected ? 1 : 0.6 }}
                  />
                )}
                <span>{filterLabels[key]}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="h-[220px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={chartData}
            margin={{ top: 10, right: 8, left: 0, bottom: 4 }}
            onClick={(state) => {
              if (state && typeof state.activeTooltipIndex === 'number') {
                setSelectedYearIdx(state.activeTooltipIndex);
              }
            }}
          >
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={colors.grid} />
            <XAxis
              dataKey="year"
              tick={{ fill: colors.axis, fontSize: 11.5, fontWeight: 600 }}
              axisLine={{ stroke: colors.zero }}
              tickLine={false}
            />
            <YAxis
              width={56}
              tick={{ fill: colors.axis, fontSize: 10.5 }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(v) => formatCrores(Number(v), true)}
            />
            <ReferenceLine y={0} stroke={colors.zero} strokeWidth={1.2} />
            <Tooltip
              cursor={{ fill: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(16,42,99,0.04)' }}
              contentStyle={{
                backgroundColor: colors.tooltipBg,
                borderColor: colors.tooltipBorder,
                borderRadius: 12,
                fontSize: 12,
                color: 'var(--text-primary)',
                boxShadow: '0 10px 24px rgba(0,0,0,0.16)',
              }}
              formatter={(value: unknown, name: string) => {
                if (typeof value !== 'number') return ['—', name];
                return [formatCrores(value), name];
              }}
            />

            {(activeFilter === 'all' || activeFilter === 'revenue') && hasRevenue && (
              <Bar
                dataKey="revenue"
                name="Revenue"
                fill={colors.revenue}
                radius={[4, 4, 0, 0]}
                maxBarSize={activeFilter === 'all' ? 18 : 38}
              />
            )}

            {(activeFilter === 'all' || activeFilter === 'profit') && hasProfit && (
              <Bar
                dataKey="profit"
                name="Profit"
                radius={[4, 4, 0, 0]}
                maxBarSize={activeFilter === 'all' ? 18 : 38}
              >
                {chartData.map((entry, idx) => (
                  <Cell
                    key={`profit-${idx}`}
                    fill={(entry.profit ?? 0) < 0 ? colors.loss : colors.profit}
                  />
                ))}
              </Bar>
            )}

            {(activeFilter === 'all' || activeFilter === 'totalAssets') && hasTotalAssets && (
              <Bar
                dataKey="totalAssets"
                name="Total Assets"
                fill={colors.assets}
                radius={[4, 4, 0, 0]}
                maxBarSize={activeFilter === 'all' ? 18 : 38}
              />
            )}
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Legend + Year selector pills */}
      <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">
        {hasRevenue && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: colors.revenue }} />
            Revenue
          </span>
        )}
        {hasProfit && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: colors.profit }} />
            Profit
          </span>
        )}
        {hasNegativeProfit && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: colors.loss }} />
            Loss
          </span>
        )}
        {hasTotalAssets && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: colors.assets }} />
            Total Assets
          </span>
        )}
      </div>

      {/* Selected Year Breakdown */}
      <div className="mt-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
          <div className="flex items-center gap-1.5">
            {years.map((y, idx) => (
              <button
                key={y.year}
                type="button"
                onClick={() => setSelectedYearIdx(idx)}
                className={cn(
                  'tabular-nums rounded-lg px-2 py-0.5 text-[11.5px] font-bold transition',
                  idx === safeIdx
                    ? 'bg-[var(--primary-btn)] text-white'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface)] hover:text-[var(--text-primary)]',
                )}
              >
                {y.year}
              </button>
            ))}
          </div>
          {previous && (
            <span className="tabular-nums text-[10.5px] font-medium text-[var(--text-tertiary)]">
              YoY vs {previous.year}
            </span>
          )}
        </div>

        <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
          {hasRevenue && (
            <BreakdownRow
              label="Revenue"
              dotColor={colors.revenue}
              value={current.revenue ?? null}
              yoy={yoyChange(current.revenue, previous?.revenue)}
            />
          )}
          {hasProfit && (
            <BreakdownRow
              label={(current.profit ?? 0) < 0 ? 'Profit (Loss)' : 'Profit'}
              dotColor={(current.profit ?? 0) < 0 ? colors.loss : colors.profit}
              value={current.profit ?? null}
              yoy={yoyChange(current.profit, previous?.profit)}
              subtitle={margin != null ? `Net margin ${margin.toFixed(1)}%` : undefined}
              asLoss={(current.profit ?? 0) < 0}
            />
          )}
          {hasTotalAssets && (
            <BreakdownRow
              label="Total Assets"
              dotColor={colors.assets}
              value={current.totalAssets ?? null}
              yoy={yoyChange(current.totalAssets, previous?.totalAssets)}
            />
          )}
        </div>
      </div>
    </section>
  );
}

function BreakdownRow({
  label,
  dotColor,
  value,
  yoy,
  subtitle,
  asLoss = false,
}: {
  label: string;
  dotColor: string;
  value: number | null;
  yoy: number | null;
  subtitle?: string;
  asLoss?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2 py-2">
      <div className="flex min-w-0 items-center gap-2">
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: dotColor }} />
        <div className="min-w-0">
          <div className="truncate text-[12.5px] font-semibold text-[var(--text-secondary)]">
            {label}
          </div>
          {subtitle && (
            <div className="tabular-nums text-[10.5px] text-[var(--text-tertiary)]">{subtitle}</div>
          )}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span
          className={cn(
            'tabular-nums text-[13px] font-bold',
            value == null
              ? 'text-[var(--text-tertiary)]'
              : asLoss
                ? 'text-[var(--error)]'
                : 'text-[var(--text-primary)]',
          )}
        >
          {value != null ? formatCrores(value) : '—'}
        </span>
        {yoy != null && (
          <span
            className={cn(
              'tabular-nums rounded-md px-1.5 py-0.5 text-[10px] font-bold',
              yoy >= 0
                ? 'bg-[var(--success-light)] text-[var(--success)]'
                : 'bg-[var(--error-light)] text-[var(--error)]',
            )}
          >
            {formatYoY(yoy)}
          </span>
        )}
      </div>
    </div>
  );
}
