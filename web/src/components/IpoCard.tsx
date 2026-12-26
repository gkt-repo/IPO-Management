import { Link } from 'react-router-dom';
import { CheckCircle2, ExternalLink, PlusCircle } from 'lucide-react';
import {
  allotmentStatusLabel,
  formatBiddingLabel,
  formatInr,
  formatIssueSize,
  formatRegistrar,
  formatSignedInr,
  formatUrgencyCue,
  getEffectiveTotalSubscription,
  getIpoFinancialMetrics,
  getIpoLifecycleAt,
  panShortLabel,
} from '../lib/formatters';
import { cn, getStatusVisuals } from '../lib/utils';
import type { IpoItem } from '../types/api';
import {
  BoardBadge,
  CompanyAvatar,
  GmpBadge,
  LifecycleBadge,
  StatusIcon,
  StatusPill,
  SubscriptionBadge,
  UrgencyBadge,
} from './StatusBadges';

export function IpoCard({
  ipo,
  now,
  isMultiPanAllMode,
  totalPanCount,
  showBoardBadge = false,
  onApplyClick,
  onOpenRegistrar,
}: {
  ipo: IpoItem;
  now: Date;
  isMultiPanAllMode: boolean;
  totalPanCount: number;
  showBoardBadge?: boolean;
  onApplyClick: (ipo: IpoItem) => void;
  onOpenRegistrar?: (ipo: IpoItem) => void;
}) {
  const lifecycle = getIpoLifecycleAt(ipo, now);
  const isAllotted = ipo.status === 'ALLOTTED';
  const isUpcoming = lifecycle === 'UPCOMING';
  const showApplyButton = !isUpcoming && (!isAllotted || isMultiPanAllMode);
  const totalSubscription = getEffectiveTotalSubscription(ipo);
  const showSubBadge = totalSubscription != null && totalSubscription > 0;
  const urgencyCue = formatUrgencyCue(ipo, now);
  const registrarName = formatRegistrar(ipo.registrar);

  const metrics = getIpoFinancialMetrics(ipo);
  const hasIssueMetrics =
    ipo.issueSize != null ||
    ipo.priceBand != null ||
    ipo.lotSize != null ||
    metrics.minInvestment != null;

  const minLotValue =
    metrics.minInvestment != null && ipo.lotSize != null
      ? `${formatInr(metrics.minInvestment)} (${ipo.lotSize})`
      : metrics.minInvestment != null
        ? formatInr(metrics.minInvestment)
        : ipo.lotSize != null
          ? `${ipo.lotSize} sh`
          : '—';

  const appliedChecks = isMultiPanAllMode ? ipo.panChecks.filter((c) => c.hasApplied) : [];

  const isProfit = (metrics.totalProfit ?? 0) >= 0;
  const profitColor = isProfit ? 'var(--success)' : 'var(--error)';
  const accentColor = metrics.listingPrice != null ? profitColor : 'var(--primary-fg)';

  return (
    <article
      className={cn(
        'group flex h-full flex-col overflow-hidden rounded-2xl border bg-[var(--surface)] transition-all hover:shadow-[0_6px_20px_rgba(15,23,42,0.06)] dark:hover:shadow-[0_6px_24px_rgba(0,0,0,0.45)]',
        isAllotted
          ? 'border-[color-mix(in_srgb,var(--success)_40%,transparent)]'
          : 'border-[var(--border)] hover:border-[var(--border-strong)]',
      )}
    >
      {isAllotted && (
        <div
          className="h-[3px] w-full"
          style={{ background: 'linear-gradient(90deg, #10b981 0%, #15803d 100%)' }}
        />
      )}

      <div className="flex flex-1 flex-col p-3.5">
        {/* Clickable main body links to IPO detail */}
        <Link to={`/ipo/${ipo.id}`} className="flex flex-1 flex-col focus:outline-none">
          {/* Header */}
          <div className="flex items-start gap-2.5">
            <CompanyAvatar name={ipo.name} size={38} />
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-[15px] font-bold leading-snug tracking-tight text-[var(--text-primary)] group-hover:text-[var(--accent)]">
                  {ipo.name}
                </h3>
                {ipo.gmpPercent != null && (
                  <GmpBadge gmpPrice={ipo.gmpPrice} gmpPercent={ipo.gmpPercent} />
                )}
              </div>
              <p className="mt-0.5 truncate text-[11.5px] font-medium text-[var(--text-secondary)]">
                {registrarName}
              </p>
            </div>
          </div>

          {/* Badges + Bidding Schedule */}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {showBoardBadge && <BoardBadge issueType={ipo.issueType} />}
            <LifecycleBadge lifecycle={lifecycle} />
            {urgencyCue && <UrgencyBadge cue={urgencyCue} lifecycle={lifecycle} />}
            <span className="tabular-nums text-[11.5px] text-[var(--text-secondary)]">
              {formatBiddingLabel(ipo, now)}
            </span>
          </div>

          {/* Metrics strip */}
          {hasIssueMetrics && (
            <div className="mt-2.5 grid grid-cols-3 gap-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-2.5 py-2">
              <div className="min-w-0">
                <div className="text-[10px] font-medium text-[var(--text-secondary)]">Issue Size</div>
                <div className="tabular-nums truncate text-[12px] font-bold text-[var(--text-primary)]">
                  {ipo.issueSize != null ? formatIssueSize(ipo.issueSize) : '—'}
                </div>
              </div>
              <div className="min-w-0 text-center">
                <div className="text-[10px] font-medium text-[var(--text-secondary)]">Price Band</div>
                <div className="tabular-nums truncate text-[12px] font-bold text-[var(--text-primary)]">
                  {ipo.priceBand ?? '—'}
                </div>
              </div>
              <div className="min-w-0 text-right">
                <div className="text-[10px] font-medium text-[var(--text-secondary)]">Min / Lot</div>
                <div className="tabular-nums truncate text-[12px] font-bold text-[var(--text-primary)]">
                  {minLotValue}
                </div>
              </div>
            </div>
          )}

          {/* Allotment Status Pill */}
          {ipo.hasApplied && (
            <div className="mt-2.5">
              <StatusPill
                status={ipo.status}
                shares={ipo.allottedQuantity}
                allottedPanCount={ipo.allottedPanCount}
              />
            </div>
          )}

          {/* Per-PAN Breakdown Pills */}
          {appliedChecks.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {appliedChecks.map((check) => {
                const visuals = getStatusVisuals(check.status);
                const suffix =
                  check.status === 'ALLOTTED' && check.allottedQuantity && check.allottedQuantity > 0
                    ? `${check.allottedQuantity} sh`
                    : allotmentStatusLabel(check.status);
                return (
                  <span
                    key={check.panId}
                    style={{
                      color: visuals.fg,
                      backgroundColor: visuals.bg,
                      borderColor: visuals.border,
                    }}
                    className="tabular-nums inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold"
                  >
                    <StatusIcon status={check.status} className="h-3 w-3 shrink-0" />
                    <span>
                      {panShortLabel(check)}: {suffix}
                    </span>
                  </span>
                );
              })}
            </div>
          )}

          {/* Profit breakdown box when allotted */}
          {isAllotted && (
            <div
              style={{
                backgroundColor: `color-mix(in srgb, ${accentColor} 6%, transparent)`,
                borderColor: `color-mix(in srgb, ${accentColor} 24%, transparent)`,
              }}
              className="mt-2.5 rounded-xl border px-2.5 py-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[10px] font-medium text-[var(--text-secondary)]">Issued</div>
                  <div className="tabular-nums text-[12px] font-bold text-[var(--text-primary)]">
                    {metrics.issuePrice != null ? formatInr(metrics.issuePrice) : 'N/A'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-medium text-[var(--text-secondary)]">Listed</div>
                  <div
                    className={cn(
                      'tabular-nums text-[12px] font-bold',
                      metrics.listingPrice != null
                        ? 'text-[var(--text-primary)]'
                        : 'text-[var(--warning)]',
                    )}
                  >
                    {metrics.listingPrice != null ? formatInr(metrics.listingPrice) : 'Awaiting'}
                  </div>
                </div>
                {metrics.gainPerShare != null && metrics.gainPercent != null && (
                  <div
                    style={{
                      backgroundColor: `color-mix(in srgb, ${profitColor} 12%, transparent)`,
                      color: profitColor,
                    }}
                    className="tabular-nums rounded-lg px-2 py-1 text-right"
                  >
                    <div className="text-[11px] font-bold leading-tight">
                      {isProfit ? '+' : ''}
                      {formatInr(metrics.gainPerShare)}/sh
                    </div>
                    <div className="text-[10px] font-semibold leading-tight">
                      {isProfit ? '+' : ''}
                      {metrics.gainPercent.toFixed(1)}%
                    </div>
                  </div>
                )}
              </div>

              <div className="my-1.5 border-t border-[var(--border-subtle)]" />

              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="tabular-nums text-[12px] font-bold text-[var(--text-primary)]">
                    {ipo.allottedQuantity ?? 0} Shares Allotted
                  </div>
                  {metrics.totalInvested != null && (
                    <div className="tabular-nums truncate text-[10.5px] text-[var(--text-secondary)]">
                      Invested {formatInr(metrics.totalInvested)}
                      {metrics.totalListingValue != null
                        ? ` • Listed ${formatInr(metrics.totalListingValue)}`
                        : ''}
                    </div>
                  )}
                </div>
                {metrics.totalProfit != null ? (
                  <div
                    style={{
                      backgroundColor: isProfit ? '#15803d' : '#dc2626',
                    }}
                    className="shrink-0 rounded-[10px] px-2.5 py-1 text-right text-white"
                  >
                    <div className="text-[8.5px] font-bold tracking-wider text-white/75">
                      LISTING P&amp;L
                    </div>
                    <div className="tabular-nums text-[13px] font-extrabold leading-tight">
                      {formatSignedInr(metrics.totalProfit)}
                    </div>
                  </div>
                ) : (
                  <span className="shrink-0 rounded-lg border border-amber-500/30 bg-[var(--warning-light)] px-2 py-1 text-[10.5px] font-bold text-[var(--warning)]">
                    Listing Pending
                  </span>
                )}
              </div>
            </div>
          )}
        </Link>

        {/* Bottom action row */}
        {(showApplyButton || showSubBadge || (onOpenRegistrar && ipo.officialVerificationUrl)) && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {showApplyButton && (
                <button
                  type="button"
                  onClick={() => onApplyClick(ipo)}
                  className={cn(
                    'tabular-nums inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-bold transition',
                    ipo.hasApplied
                      ? 'border-[color-mix(in_srgb,var(--primary-fg)_55%,transparent)] bg-[color-mix(in_srgb,var(--primary-fg)_12%,transparent)] text-[var(--primary-fg)] hover:bg-[color-mix(in_srgb,var(--primary-fg)_18%,transparent)]'
                      : 'border-[var(--border-strong)] bg-[var(--surface-subtle)] text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)]',
                  )}
                >
                  {ipo.hasApplied ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <PlusCircle className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                  )}
                  <span>
                    {isMultiPanAllMode
                      ? ipo.appliedPanCount > 0
                        ? `Applied (${ipo.appliedPanCount}/${totalPanCount} PANs)`
                        : '+ I have applied'
                      : ipo.hasApplied
                        ? 'Applied ✓'
                        : '+ I have applied'}
                  </span>
                </button>
              )}

              {onOpenRegistrar && ipo.officialVerificationUrl && (
                <button
                  type="button"
                  onClick={() => onOpenRegistrar(ipo)}
                  title={`Verify on ${registrarName} portal`}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text-secondary)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                >
                  <ExternalLink className="h-3 w-3" />
                  <span className="hidden sm:inline">Verify</span>
                </button>
              )}
            </div>

            {showSubBadge && totalSubscription != null && (
              <SubscriptionBadge times={totalSubscription} />
            )}
          </div>
        )}
      </div>
    </article>
  );
}
