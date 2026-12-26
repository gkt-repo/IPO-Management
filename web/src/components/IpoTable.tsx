import { Link } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  ExternalLink,
  PlusCircle,
} from 'lucide-react';
import {
  formatBiddingLabel,
  formatInr,
  formatIssueSize,
  formatRegistrar,
  formatSignedInr,
  formatSubscriptionTimes,
  getEffectiveTotalSubscription,
  getIpoFinancialMetrics,
  getIpoLifecycleAt,
} from '../lib/formatters';
import { cn } from '../lib/utils';
import type { IpoItem } from '../types/api';
import {
  BoardBadge,
  CompanyAvatar,
  GmpBadge,
  LifecycleBadge,
  StatusPill,
} from './StatusBadges';

export type SortColumn = 'default' | 'name' | 'date' | 'issueSize' | 'gmp' | 'subscription' | 'pnl';
export type SortDirection = 'asc' | 'desc';

export function IpoTable({
  ipos,
  now,
  isMultiPanAllMode,
  totalPanCount,
  showBoardBadge,
  sortColumn,
  sortDirection,
  onSortChange,
  onApplyClick,
  onOpenRegistrar,
}: {
  ipos: IpoItem[];
  now: Date;
  isMultiPanAllMode: boolean;
  totalPanCount: number;
  showBoardBadge: boolean;
  sortColumn: SortColumn;
  sortDirection: SortDirection;
  onSortChange: (col: SortColumn) => void;
  onApplyClick: (ipo: IpoItem) => void;
  onOpenRegistrar: (ipo: IpoItem) => void;
}) {
  const renderSortIcon = (col: SortColumn) => {
    if (sortColumn !== col) return <ArrowUpDown className="h-3.5 w-3.5 opacity-45" />;
    return sortDirection === 'asc' ? (
      <ArrowUp className="h-3.5 w-3.5 text-[var(--accent)]" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-[var(--accent)]" />
    );
  };

  const thClass =
    'px-3.5 py-2.5 text-left text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)] whitespace-nowrap';

  return (
    <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[920px] border-collapse text-left text-[13px]">
          <thead>
            <tr className="border-b border-[var(--border)] bg-[var(--surface-subtle)]">
              <th className={thClass}>
                <button
                  type="button"
                  onClick={() => onSortChange('name')}
                  className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                >
                  Company {renderSortIcon('name')}
                </button>
              </th>
              <th className={thClass}>
                <button
                  type="button"
                  onClick={() => onSortChange('date')}
                  className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                >
                  Schedule {renderSortIcon('date')}
                </button>
              </th>
              <th className={thClass}>Price / Lot</th>
              <th className={cn(thClass, 'text-right')}>
                <button
                  type="button"
                  onClick={() => onSortChange('issueSize')}
                  className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                >
                  Issue Size {renderSortIcon('issueSize')}
                </button>
              </th>
              <th className={cn(thClass, 'text-right')}>
                <button
                  type="button"
                  onClick={() => onSortChange('gmp')}
                  className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                >
                  GMP {renderSortIcon('gmp')}
                </button>
              </th>
              <th className={cn(thClass, 'text-right')}>
                <button
                  type="button"
                  onClick={() => onSortChange('subscription')}
                  className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                >
                  Sub {renderSortIcon('subscription')}
                </button>
              </th>
              <th className={thClass}>Allotment</th>
              <th className={cn(thClass, 'text-right')}>
                <button
                  type="button"
                  onClick={() => onSortChange('pnl')}
                  className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                >
                  Listing P&amp;L {renderSortIcon('pnl')}
                </button>
              </th>
              <th className={cn(thClass, 'text-right')}>Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {ipos.map((ipo) => {
              const lifecycle = getIpoLifecycleAt(ipo, now);
              const isAllotted = ipo.status === 'ALLOTTED';
              const isUpcoming = lifecycle === 'UPCOMING';
              const showApplyButton = !isUpcoming && (!isAllotted || isMultiPanAllMode);
              const metrics = getIpoFinancialMetrics(ipo);
              const sub = getEffectiveTotalSubscription(ipo);
              const registrarName = formatRegistrar(ipo.registrar);

              return (
                <tr
                  key={ipo.id}
                  className={cn(
                    'transition-colors hover:bg-[var(--surface-subtle)]',
                    isAllotted && 'bg-[color-mix(in_srgb,var(--success-light)_35%,transparent)]',
                  )}
                >
                  <td className="px-3.5 py-3">
                    <Link
                      to={`/ipo/${ipo.id}`}
                      className="flex items-center gap-2.5 hover:text-[var(--accent)]"
                    >
                      <CompanyAvatar name={ipo.name} size={32} />
                      <div className="min-w-0">
                        <div className="max-w-[240px] truncate font-bold text-[var(--text-primary)]">
                          {ipo.name}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                          {showBoardBadge && <BoardBadge issueType={ipo.issueType} />}
                          <span>{registrarName}</span>
                        </div>
                      </div>
                    </Link>
                  </td>
                  <td className="px-3.5 py-3 whitespace-nowrap">
                    <div className="flex flex-col items-start gap-1">
                      <LifecycleBadge lifecycle={lifecycle} />
                      <span className="tabular-nums text-[11px] text-[var(--text-secondary)]">
                        {formatBiddingLabel(ipo, now)}
                      </span>
                    </div>
                  </td>
                  <td className="tabular-nums px-3.5 py-3 whitespace-nowrap">
                    <div className="font-semibold text-[var(--text-primary)]">
                      {ipo.priceBand ?? '—'}
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      {metrics.minInvestment != null
                        ? `${formatInr(metrics.minInvestment)} (${ipo.lotSize ?? '—'})`
                        : ipo.lotSize != null
                          ? `${ipo.lotSize} sh`
                          : '—'}
                    </div>
                  </td>
                  <td className="tabular-nums px-3.5 py-3 text-right font-semibold whitespace-nowrap text-[var(--text-primary)]">
                    {ipo.issueSize != null ? formatIssueSize(ipo.issueSize) : '—'}
                  </td>
                  <td className="px-3.5 py-3 text-right whitespace-nowrap">
                    {ipo.gmpPercent != null ? (
                      <GmpBadge gmpPrice={ipo.gmpPrice} gmpPercent={ipo.gmpPercent} />
                    ) : (
                      <span className="text-[var(--text-tertiary)]">—</span>
                    )}
                  </td>
                  <td className="tabular-nums px-3.5 py-3 text-right font-bold whitespace-nowrap">
                    {sub != null && sub > 0 ? (
                      <span
                        className={sub >= 1 ? 'text-[var(--info)]' : 'text-[var(--text-secondary)]'}
                      >
                        {formatSubscriptionTimes(sub)}
                      </span>
                    ) : (
                      <span className="text-[var(--text-tertiary)]">—</span>
                    )}
                  </td>
                  <td className="px-3.5 py-3 whitespace-nowrap">
                    {ipo.hasApplied ? (
                      <StatusPill
                        status={ipo.status}
                        shares={ipo.allottedQuantity}
                        allottedPanCount={ipo.allottedPanCount}
                      />
                    ) : (
                      <span className="text-[11.5px] text-[var(--text-tertiary)]">Not applied</span>
                    )}
                  </td>
                  <td className="tabular-nums px-3.5 py-3 text-right whitespace-nowrap">
                    {isAllotted && metrics.totalProfit != null ? (
                      <div>
                        <div
                          className={cn(
                            'font-extrabold',
                            metrics.totalProfit >= 0
                              ? 'text-[var(--success)]'
                              : 'text-[var(--error)]',
                          )}
                        >
                          {formatSignedInr(metrics.totalProfit)}
                        </div>
                        {metrics.gainPercent != null && (
                          <div className="text-[10.5px] font-semibold text-[var(--text-secondary)]">
                            {metrics.gainPercent >= 0 ? '+' : ''}
                            {metrics.gainPercent.toFixed(1)}%
                          </div>
                        )}
                      </div>
                    ) : isAllotted ? (
                      <span className="text-[11px] font-semibold text-[var(--warning)]">
                        Listing Pending
                      </span>
                    ) : (
                      <span className="text-[var(--text-tertiary)]">—</span>
                    )}
                  </td>
                  <td className="px-3.5 py-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      {showApplyButton && (
                        <button
                          type="button"
                          onClick={() => onApplyClick(ipo)}
                          className={cn(
                            'tabular-nums inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] font-bold transition',
                            ipo.hasApplied
                              ? 'border-[color-mix(in_srgb,var(--primary-fg)_55%,transparent)] bg-[color-mix(in_srgb,var(--primary-fg)_12%,transparent)] text-[var(--primary-fg)]'
                              : 'border-[var(--border-strong)] bg-[var(--surface-subtle)] text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)]',
                          )}
                        >
                          {ipo.hasApplied ? (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          ) : (
                            <PlusCircle className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                          )}
                          <span>
                            {isMultiPanAllMode
                              ? ipo.appliedPanCount > 0
                                ? `${ipo.appliedPanCount}/${totalPanCount}`
                                : 'Apply'
                              : ipo.hasApplied
                                ? 'Applied'
                                : 'Apply'}
                          </span>
                        </button>
                      )}
                      {ipo.officialVerificationUrl && (
                        <button
                          type="button"
                          onClick={() => onOpenRegistrar(ipo)}
                          title={`Verify on ${registrarName} portal`}
                          aria-label={`Verify ${ipo.name} on ${registrarName} portal`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-secondary)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
