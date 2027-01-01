import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  BarChart3,
  Check,
  ChevronDown,
  Clock,
  CloudOff,
  CreditCard,
  ExternalLink,
  FileText,
  Landmark,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  UserCheck,
} from 'lucide-react';
import { CompanyPerformanceCard } from '../components/CompanyPerformanceCard';
import { RegistrarModal } from '../components/RegistrarModal';
import {
  BoardBadge,
  CompanyAvatar,
  LifecycleBadge,
  StatusIcon,
  UrgencyBadge,
} from '../components/StatusBadges';
import { useAppData } from '../context/AppDataContext';
import { useToast } from '../context/ToastContext';
import { API_PATHS, apiRequest } from '../lib/api';
import {
  allotmentStatusLabel,
  formatDateFull,
  formatDateShort,
  formatInr,
  formatIssueSize,
  formatIstDateTime,
  formatLocalDateTime,
  formatRegistrar,
  formatShareCount,
  formatSignedInr,
  formatSubscriptionTimes,
  formatUrgencyCue,
  getEffectiveIssuePrice,
  getIpoClosesAt,
  getIpoLifecycleAt,
  getIpoOpensAt,
  panDisplayName,
  panShortLabel,
  parseScheduleDate,
} from '../lib/formatters';
import { cn, getStatusVisuals } from '../lib/utils';
import type {
  AllotmentStatus,
  IpoDetailResponse,
  IpoItem,
  PanIpoCheck,
  SubscriptionCategory,
} from '../types/api';

export function IpoDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { refreshState, toggleApplied, triggerManualRefresh } = useAppData();
  const { showToast } = useToast();

  const [detail, setDetail] = useState<IpoDetailResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mobileSection, setMobileSection] = useState<'details' | 'application'>('details');
  const [isNiiExpanded, setIsNiiExpanded] = useState(false);
  const [togglingPanIds, setTogglingPanIds] = useState<Set<string>>(new Set());
  const [selectedPanId, setSelectedPanId] = useState<string | null>(null);
  const [showRegistrarModal, setShowRegistrarModal] = useState(false);

  const loadDetails = useCallback(
    async (silent = false) => {
      if (!id) return;
      if (!silent) {
        setIsLoading(true);
        setError(null);
      }
      try {
        const res = await apiRequest<IpoDetailResponse>(`${API_PATHS.ipoList}/${id}`);
        setDetail(res);
        setError(null);
      } catch {
        if (!silent) {
          setError('Failed to load IPO details.');
        }
      } finally {
        setIsLoading(false);
      }
    },
    [id],
  );

  useEffect(() => {
    void loadDetails();
  }, [loadDetails]);

  // Re-fetch silently when a background refresh scan finishes
  useEffect(() => {
    if (refreshState.completionTick > 0) {
      void loadDetails(true);
    }
  }, [refreshState.completionTick, loadDetails]);

  const handleTogglePan = async (check: PanIpoCheck) => {
    if (!id || check.status === 'ALLOTTED') return;
    setTogglingPanIds((prev) => new Set(prev).add(check.panId));
    const ok = await toggleApplied(id, check.panId);
    setTogglingPanIds((prev) => {
      const next = new Set(prev);
      next.delete(check.panId);
      return next;
    });
    if (!ok) {
      showToast('Could not update application status. Please try again.', { variant: 'error' });
    }
    await loadDetails(true);
  };

  const ipo = detail?.ipo ?? null;
  const panChecks = detail?.panChecks ?? [];
  const filteredPanCheck =
    selectedPanId ? (panChecks.find((c) => c.panId === selectedPanId) ?? null) : null;

  const effectiveStatus: AllotmentStatus =
    filteredPanCheck?.status ?? detail?.currentCheck?.status ?? 'NOT_APPLIED';
  const effectiveQty = filteredPanCheck
    ? filteredPanCheck.allottedQuantity
    : (detail?.currentCheck?.allottedQuantity ?? null);
  const effectiveLastCheckedAt = filteredPanCheck
    ? filteredPanCheck.lastCheckedAt
    : (detail?.currentCheck?.checkedAt ?? null);
  const effectiveDiagnostic = filteredPanCheck
    ? filteredPanCheck.diagnosticMessage
    : (detail?.currentCheck?.diagnosticMessage ?? null);
  const effectiveAppliedCount = filteredPanCheck
    ? filteredPanCheck.hasApplied
      ? 1
      : 0
    : (detail?.appliedPanCount ?? 0);
  const effectiveAllottedCount = filteredPanCheck
    ? filteredPanCheck.status === 'ALLOTTED'
      ? 1
      : 0
    : (detail?.allottedPanCount ?? 0);
  const effectiveHistory = useMemo(() => {
    const h = detail?.history ?? [];
    return filteredPanCheck ? h.filter((item) => item.savedPanId === filteredPanCheck.panId) : h;
  }, [detail?.history, filteredPanCheck]);

  if (isLoading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-[var(--accent)]" />
      </div>
    );
  }

  if (error || !ipo) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--error-light)] text-[var(--error)]">
          <CloudOff className="h-7 w-7" />
        </div>
        <h2 className="mt-3 text-base font-bold text-[var(--text-primary)]">
          {error ?? 'IPO not found'}
        </h2>
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="rounded-xl border border-[var(--border)] px-4 py-2 text-[13px] font-semibold text-[var(--text-primary)]"
          >
            Back to Dashboard
          </button>
          <button
            type="button"
            onClick={() => void loadDetails()}
            className="rounded-xl bg-[var(--primary-btn)] px-4 py-2 text-[13px] font-bold text-white"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const registrarName = formatRegistrar(ipo.registrar);
  const lifecycle = getIpoLifecycleAt(ipo);
  const urgencyCue = formatUrgencyCue(ipo);
  const issuePrice = getEffectiveIssuePrice(ipo);
  const minInvestment = ipo.lotSize != null && issuePrice != null ? ipo.lotSize * issuePrice : null;

  const detailsColumn = (
    <div className="space-y-4">
      {/* Hero Header Card */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
        <div className="flex items-start gap-3.5">
          <CompanyAvatar name={ipo.name} size={52} />
          <div className="min-w-0 flex-1">
            <h1 className="text-[19px] font-extrabold leading-snug tracking-tight text-[var(--text-primary)] sm:text-[21px]">
              {ipo.name}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <BoardBadge issueType={ipo.issueType} />
              <LifecycleBadge lifecycle={lifecycle} />
              {urgencyCue && <UrgencyBadge cue={urgencyCue} lifecycle={lifecycle} />}
            </div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-3 py-2.5">
          <div>
            <div className="text-[10.5px] font-medium text-[var(--text-secondary)]">Price Band</div>
            <div className="tabular-nums text-[13.5px] font-bold text-[var(--text-primary)]">
              {ipo.priceBand ?? '—'}
            </div>
          </div>
          <div className="text-center">
            <div className="text-[10.5px] font-medium text-[var(--text-secondary)]">Lot Size</div>
            <div className="tabular-nums text-[13.5px] font-bold text-[var(--text-primary)]">
              {ipo.lotSize != null ? `${ipo.lotSize} sh` : '—'}
            </div>
          </div>
          <div className="text-right">
            <div className="text-[10.5px] font-medium text-[var(--text-secondary)]">Min / Lot</div>
            <div className="tabular-nums text-[13.5px] font-bold text-[var(--text-primary)]">
              {minInvestment != null ? formatInr(minInvestment) : '—'}
            </div>
          </div>
        </div>

        <div className="mt-3 flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-secondary)]">
          <Landmark className="h-3.5 w-3.5" />
          <span>Registrar: {registrarName}</span>
          {ipo.symbol && <span className="ml-auto font-mono text-[11px]">{ipo.symbol}</span>}
        </div>
      </section>

      {/* IPO Timeline Stepper */}
      <TimelineCard ipo={ipo} />

      {/* Subscription Status Card */}
      <SubscriptionCard
        ipo={ipo}
        isNiiExpanded={isNiiExpanded}
        onToggleNii={() => setIsNiiExpanded((v) => !v)}
      />

      {/* Company Financial Performance Card */}
      {ipo.financials && ipo.financials.years.length > 0 && (
        <CompanyPerformanceCard financials={ipo.financials} />
      )}

      {/* Issue Details Table */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
        <h3 className="text-[15px] font-bold text-[var(--text-primary)]">Issue Details</h3>
        <div className="my-3 border-t border-[var(--border-subtle)]" />
        <dl className="divide-y divide-[var(--border-subtle)] text-[13px]">
          <DetailRow label="Issue Type" value={ipo.issueType} />
          {ipo.issueSize != null && (
            <DetailRow label="Issue Size" value={formatIssueSize(ipo.issueSize)} />
          )}
          {ipo.priceBand && <DetailRow label="Price Band" value={ipo.priceBand} />}
          {issuePrice != null && <DetailRow label="Issued Price" value={formatInr(issuePrice)} />}
          {ipo.listingPrice != null && (
            <DetailRow label="Listed Price" value={formatInr(ipo.listingPrice)} />
          )}
          {ipo.lotSize != null && <DetailRow label="Lot Size" value={`${ipo.lotSize} Shares`} />}
          {ipo.openDate && <DetailRow label="Issue Open" value={formatDateFull(ipo.openDate)} />}
          {ipo.closeDate && <DetailRow label="Issue Close" value={formatDateFull(ipo.closeDate)} />}
          {ipo.allotmentDate && (
            <DetailRow label="Basis of Allotment" value={formatDateFull(ipo.allotmentDate)} />
          )}
          {ipo.listingDate && (
            <DetailRow label="Listing Date" value={formatDateFull(ipo.listingDate)} />
          )}
          <DetailRow label="Registrar" value={registrarName} />
        </dl>
      </section>
    </div>
  );

  const applicationColumn = (
    <div className="space-y-4">
      {/* Status Banner */}
      <StatusBanner
        status={effectiveStatus}
        allottedQuantity={effectiveQty}
        appliedPanCount={effectiveAppliedCount}
        allottedPanCount={effectiveAllottedCount}
        totalPanCount={panChecks.length}
        lastCheckedAt={effectiveLastCheckedAt}
        diagnosticMessage={effectiveDiagnostic}
        filteredPanCheck={filteredPanCheck}
      />

      {/* Allotment Profit Calculation Card */}
      {effectiveStatus === 'ALLOTTED' && effectiveQty != null && effectiveQty > 0 && (
        <AllotmentProfitCard
          ipo={ipo}
          shares={effectiveQty}
          panChecks={panChecks}
          isFilteredToSinglePan={filteredPanCheck != null}
        />
      )}

      {/* Track by PAN Card */}
      <section
        className={cn(
          'rounded-2xl border bg-[var(--surface)] p-4 sm:p-5',
          (detail?.appliedPanCount ?? 0) > 0
            ? 'border-[color-mix(in_srgb,var(--primary-fg)_40%,transparent)]'
            : 'border-[var(--border)]',
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CreditCard className="h-[18px] w-[18px] text-[var(--primary-fg)]" />
            <h3 className="tabular-nums text-[15px] font-bold text-[var(--text-primary)]">
              Track by PAN ({detail?.appliedPanCount ?? 0}/{panChecks.length})
            </h3>
          </div>
          <Link
            to="/pan-settings"
            className="text-[12.5px] font-bold text-[var(--accent)] hover:underline"
          >
            Manage PANs
          </Link>
        </div>

        <div className="my-3 border-t border-[var(--border-subtle)]" />

        {panChecks.length === 0 ? (
          <div className="space-y-3 text-[13px] text-[var(--text-secondary)]">
            <p>No PAN cards added yet. Add one or more PANs to mark this IPO as applied.</p>
            <Link
              to="/pan-settings"
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--primary-btn)] px-4 py-2.5 text-[13px] font-bold text-white"
            >
              Add PAN Card
            </Link>
          </div>
        ) : (
          <div className="space-y-2.5">
            {panChecks.length > 1 && (
              <div className="flex flex-wrap gap-1.5 pb-1">
                <button
                  type="button"
                  onClick={() => setSelectedPanId(null)}
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-[11px] font-bold transition',
                    selectedPanId == null
                      ? 'border-[var(--primary-btn)] bg-[var(--primary-btn)] text-white'
                      : 'border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  All PANs
                </button>
                {panChecks.map((check) => (
                  <button
                    key={`filter-${check.panId}`}
                    type="button"
                    onClick={() =>
                      setSelectedPanId((prev) => (prev === check.panId ? null : check.panId))
                    }
                    className={cn(
                      'rounded-full border px-2.5 py-1 text-[11px] font-bold transition',
                      selectedPanId === check.panId
                        ? 'border-[var(--primary-btn)] bg-[var(--primary-btn)] text-white'
                        : 'border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                    )}
                  >
                    {panShortLabel(check)}
                  </button>
                ))}
              </div>
            )}

            {panChecks.map((check) => {
              const isAllotted = check.status === 'ALLOTTED';
              const isToggling = togglingPanIds.has(check.panId);
              const visuals = getStatusVisuals(check.status);
              const statusText =
                isAllotted && check.allottedQuantity && check.allottedQuantity > 0
                  ? `${check.allottedQuantity} Shares Allotted`
                  : allotmentStatusLabel(check.status);

              return (
                <div
                  key={check.panId}
                  style={{
                    backgroundColor: isAllotted
                      ? 'color-mix(in srgb, var(--success-light) 55%, transparent)'
                      : check.hasApplied
                        ? 'color-mix(in srgb, var(--primary-fg) 4%, transparent)'
                        : 'var(--surface-subtle)',
                    borderColor: isAllotted
                      ? 'color-mix(in srgb, var(--success) 38%, transparent)'
                      : check.panId === selectedPanId
                        ? 'color-mix(in srgb, var(--primary-fg) 45%, transparent)'
                        : 'var(--border)',
                  }}
                  className="flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="tabular-nums truncate text-[13.5px] font-bold text-[var(--text-primary)]">
                        {panDisplayName(check)}
                      </span>
                      {isAllotted && (
                        <span
                          title="Confirmed allotment cannot be unmarked"
                          className="text-[var(--success)]"
                        >
                          <Lock className="h-3.5 w-3.5" />
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <span
                        style={{ color: visuals.fg, backgroundColor: visuals.bg }}
                        className="tabular-nums rounded-md px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide"
                      >
                        {statusText}
                      </span>
                      {check.lastCheckedAt && (
                        <span className="tabular-nums text-[11px] text-[var(--text-secondary)]">
                          {formatLocalDateTime(check.lastCheckedAt)}
                        </span>
                      )}
                    </div>
                    {check.diagnosticMessage &&
                      (check.status === 'LOOKUP_FAILED' || check.status === 'PENDING') && (
                        <p
                          className={cn(
                            'mt-1 text-[11px]',
                            check.status === 'LOOKUP_FAILED'
                              ? 'text-[var(--error)]'
                              : 'text-[var(--text-secondary)]',
                          )}
                        >
                          {check.diagnosticMessage}
                        </p>
                      )}
                  </div>

                  <div className="shrink-0">
                    {isToggling ? (
                      <Loader2 className="h-5 w-5 animate-spin text-[var(--primary-fg)]" />
                    ) : (
                      <button
                        type="button"
                        role="switch"
                        aria-checked={check.hasApplied}
                        aria-label={`Toggle applied for ${panDisplayName(check)}`}
                        disabled={isAllotted}
                        onClick={() => void handleTogglePan(check)}
                        className={cn(
                          'relative inline-flex h-6 w-11 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-70',
                          check.hasApplied ? 'bg-[var(--primary-btn)]' : 'bg-[var(--border-strong)]',
                        )}
                      >
                        <span
                          className={cn(
                            'inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow transition-transform',
                            check.hasApplied ? 'translate-x-5.5' : 'translate-x-1',
                          )}
                        />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Official Registrar Verification Card */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--info-light)] text-[var(--accent)]">
            <ShieldCheck className="h-4.5 w-4.5" />
          </div>
          <h3 className="text-[15px] font-bold text-[var(--text-primary)]">
            Official Registrar Verification
          </h3>
        </div>
        <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
          PEEK is an automated aggregator, not the final authority. Open the official registrar
          allotment portal to verify independently with your full PAN.
        </p>
        <button
          type="button"
          disabled={!ipo.officialVerificationUrl}
          onClick={() => setShowRegistrarModal(true)}
          className="mt-3.5 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#2563eb] text-[13.5px] font-bold text-white transition hover:bg-[#1d4ed8] disabled:opacity-50"
        >
          <span>Verify on {registrarName} Portal</span>
          <ExternalLink className="h-4 w-4" />
        </button>
      </section>

      {/* Allotment Check History */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[15px] font-bold text-[var(--text-primary)]">
            Allotment Check History
          </h3>
          <button
            type="button"
            onClick={() => {
              if (refreshState.isRefreshing) {
                void loadDetails(true);
              } else {
                void triggerManualRefresh();
              }
            }}
            title="Refresh allotment checks"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--primary-fg)] hover:bg-[var(--surface-subtle)]"
          >
            <RefreshCw
              className={cn('h-4 w-4', refreshState.isRefreshing && 'animate-spin')}
            />
          </button>
        </div>
        <div className="my-2.5 border-t border-[var(--border-subtle)]" />

        {effectiveHistory.length === 0 ? (
          <p className="py-3 text-[13px] text-[var(--text-secondary)]">
            No previous check logs for this IPO.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)]">
            {effectiveHistory.map((item) => {
              const visuals = getStatusVisuals(item.status);
              const panTag =
                item.panLabel?.trim() && item.panMasked
                  ? `${item.panLabel.trim()} (${item.panMasked})`
                  : item.panLabel?.trim() || item.panMasked;
              return (
                <li key={item.id} className="flex items-start gap-3 py-2.5">
                  <span
                    className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: visuals.fg }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-x-2">
                      <span className="text-[13px] font-bold text-[var(--text-primary)]">
                        {allotmentStatusLabel(item.status)}
                        {panTag ? ` • ${panTag}` : ''}
                      </span>
                      <span className="tabular-nums text-[11px] text-[var(--text-secondary)]">
                        {formatLocalDateTime(item.timestamp)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                      Source: {item.source}
                      {item.diagnosticMessage ? ` • ${item.diagnosticMessage}` : ''}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Breadcrumb / Back */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/dashboard'))}
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[13px] font-semibold text-[var(--text-secondary)] transition hover:bg-[var(--surface)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to IPOs</span>
        </button>
        <button
          type="button"
          onClick={() => void loadDetails(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-[12px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Reload</span>
        </button>
      </div>

      {/* Mobile section switcher (< lg) */}
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--segmented-track)] p-1 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileSection('details')}
          className={cn(
            'inline-flex items-center justify-center gap-1.5 rounded-[9px] py-2 text-[12.5px] transition',
            mobileSection === 'details'
              ? 'border border-[var(--border)] bg-[var(--surface)] font-bold text-[var(--primary-fg)] shadow-sm'
              : 'font-semibold text-[var(--text-secondary)]',
          )}
        >
          <FileText className="h-3.5 w-3.5" />
          IPO Details
        </button>
        <button
          type="button"
          onClick={() => setMobileSection('application')}
          className={cn(
            'inline-flex items-center justify-center gap-1.5 rounded-[9px] py-2 text-[12.5px] transition',
            mobileSection === 'application'
              ? 'border border-[var(--border)] bg-[var(--surface)] font-bold text-[var(--primary-fg)] shadow-sm'
              : 'font-semibold text-[var(--text-secondary)]',
          )}
        >
          <UserCheck className="h-3.5 w-3.5" />
          <span>Application &amp; Status</span>
          {effectiveAppliedCount > 0 && (
            <span
              className="h-2 w-2 rounded-full"
              style={{
                backgroundColor:
                  effectiveStatus === 'ALLOTTED' ? 'var(--success)' : 'var(--primary-fg)',
              }}
            />
          )}
        </button>
      </div>

      {/* Desktop 2-column split view */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className={cn('lg:col-span-7', mobileSection !== 'details' && 'hidden lg:block')}>
          {detailsColumn}
        </div>
        <div className={cn('lg:col-span-5', mobileSection !== 'application' && 'hidden lg:block')}>
          {applicationColumn}
        </div>
      </div>

      {showRegistrarModal && (
        <RegistrarModal
          url={ipo.officialVerificationUrl}
          registrar={ipo.registrar}
          ipoName={ipo.name}
          onClose={() => setShowRegistrarModal(false)}
        />
      )}
    </div>
  );
}

function DetailRow({
  label,
  value,
  valueColor,
}: {
  label: string;
  value: string;
  valueColor?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <dt className="text-[var(--text-secondary)]">{label}</dt>
      <dd
        style={valueColor ? { color: valueColor } : undefined}
        className="tabular-nums text-right font-bold text-[var(--text-primary)]"
      >
        {value}
      </dd>
    </div>
  );
}

function TimelineCard({ ipo }: { ipo: IpoItem }) {
  const milestones = [
    { label: 'Open', raw: ipo.openDate, reach: getIpoOpensAt(ipo) },
    { label: 'Close', raw: ipo.closeDate, reach: getIpoClosesAt(ipo) },
    { label: 'Allotment', raw: ipo.allotmentDate, reach: parseScheduleDate(ipo.allotmentDate) },
    { label: 'Listing', raw: ipo.listingDate, reach: parseScheduleDate(ipo.listingDate) },
  ];
  if (milestones.every((m) => !m.raw)) return null;

  const nowMs = Date.now();
  const reached = milestones.map((m) => (m.reach ? nowMs >= m.reach.getTime() : false));

  return (
    <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
      <div className="flex items-center gap-2">
        <Clock className="h-[18px] w-[18px] text-[var(--primary-fg)]" />
        <h3 className="text-[15px] font-bold text-[var(--text-primary)]">IPO Timeline</h3>
      </div>

      <div className="mt-4 grid grid-cols-4">
        {milestones.map((m, i) => {
          const done = reached[i];
          const prevDone = i > 0 && reached[i - 1];
          const nextDone = i < milestones.length - 1 && reached[i + 1];
          return (
            <div key={m.label} className="flex flex-col items-center">
              <div className="flex w-full items-center">
                <div
                  className={cn(
                    'h-[2.5px] flex-1',
                    i === 0 ? 'bg-transparent' : prevDone && done ? 'bg-emerald-500' : 'bg-[var(--border)]',
                  )}
                />
                <div
                  className={cn(
                    'flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-2',
                    done
                      ? 'border-emerald-500 bg-emerald-500 text-white'
                      : m.raw
                        ? 'border-[var(--accent)] bg-[var(--surface)]'
                        : 'border-[var(--border-strong)] bg-[var(--surface)]',
                  )}
                >
                  {done && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                </div>
                <div
                  className={cn(
                    'h-[2.5px] flex-1',
                    i === milestones.length - 1
                      ? 'bg-transparent'
                      : done && nextDone
                        ? 'bg-emerald-500'
                        : 'bg-[var(--border)]',
                  )}
                />
              </div>
              <div
                className={cn(
                  'mt-2 text-[11px]',
                  done ? 'font-bold text-[var(--text-primary)]' : 'font-semibold text-[var(--text-secondary)]',
                )}
              >
                {m.label}
              </div>
              <div className="tabular-nums mt-0.5 text-[10.5px] text-[var(--text-secondary)]">
                {m.raw ? formatDateShort(m.raw) : 'TBA'}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function SubscriptionCard({
  ipo,
  isNiiExpanded,
  onToggleNii,
}: {
  ipo: IpoItem;
  isNiiExpanded: boolean;
  onToggleNii: () => void;
}) {
  const sub = ipo.subscription;
  if (!sub || sub.categories.length === 0) return null;

  const visible = sub.categories.filter((c) => c.key.toUpperCase() !== 'TOTAL');
  let retail: SubscriptionCategory | undefined;
  let nii: SubscriptionCategory | undefined;
  const niiSubs: SubscriptionCategory[] = [];
  const qibs: SubscriptionCategory[] = [];
  const others: SubscriptionCategory[] = [];

  for (const cat of visible) {
    const key = cat.key.toUpperCase();
    if (key === 'RETAIL') retail ??= cat;
    else if (key === 'NII') nii ??= cat;
    else if (key === 'BNII' || key === 'SNII') niiSubs.push(cat);
    else if (key === 'QIB') qibs.push(cat);
    else others.push(cat);
  }

  let syntheticNiiMissing = false;
  if (!nii && niiSubs.length > 0) {
    if (niiSubs.length === 1) {
      nii = { ...niiSubs[0], key: 'NII', label: 'NII' };
    } else {
      const allHaveShares = niiSubs.every(
        (c) => c.sharesOffered != null && c.sharesOffered > 0 && c.sharesBid != null,
      );
      if (allHaveShares) {
        const offered = niiSubs.reduce((s, c) => s + (c.sharesOffered ?? 0), 0);
        const bid = niiSubs.reduce((s, c) => s + (c.sharesBid ?? 0), 0);
        nii = {
          key: 'NII',
          label: 'NII',
          times: offered > 0 ? bid / offered : 0,
          sharesOffered: offered,
          sharesBid: bid,
        };
      } else {
        syntheticNiiMissing = true;
        nii = { key: 'NII', label: 'NII', times: 0 };
      }
    }
  }

  const total =
    typeof sub.totalTimes === 'number'
      ? sub.totalTimes
      : sub.categories.find((c) => c.key.toUpperCase() === 'TOTAL')?.times;
  const timestamp = sub.updatedAt ?? sub.checkedAt;
  const rawSource = sub.source.toUpperCase();
  const sourceLabel =
    rawSource === 'NSE'
      ? 'NSE (BSE+NSE)'
      : rawSource === 'IPOGURU'
        ? 'IPO Guru'
        : rawSource === 'IPOS_MARKETS'
          ? 'ipos.markets'
          : rawSource === 'GROWW'
            ? 'Groww'
            : sub.source;

  return (
    <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-[18px] w-[18px] text-[var(--primary-fg)]" />
          <h3 className="text-[15px] font-bold text-[var(--text-primary)]">Subscription Status</h3>
        </div>
        <div className="flex items-center gap-1.5">
          {sub.final && (
            <span className="rounded-full border border-[var(--border)] bg-[var(--neutral-light)] px-2 py-0.5 text-[10.5px] font-bold text-[var(--text-secondary)]">
              Final
            </span>
          )}
          <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-2.5 py-0.5 text-[10.5px] font-semibold text-[var(--text-secondary)]">
            {sourceLabel}
          </span>
        </div>
      </div>

      <div className="my-3 border-t border-[var(--border-subtle)]" />

      {/* Retail Spotlight */}
      {retail && (
        <div
          style={{
            backgroundColor:
              retail.times >= 1 ? 'var(--success-light)' : 'var(--mainboard-bg)',
            borderColor:
              retail.times >= 1
                ? 'color-mix(in srgb, var(--success) 50%, transparent)'
                : 'color-mix(in srgb, var(--accent) 45%, transparent)',
          }}
          className="mb-3 rounded-xl border p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[14px] font-extrabold text-[var(--text-primary)]">
              {retail.label}
            </span>
            <span
              className="tabular-nums text-[20px] font-extrabold"
              style={{ color: retail.times >= 1 ? 'var(--success)' : 'var(--accent)' }}
            >
              {formatSubscriptionTimes(retail.times)}
            </span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/15">
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${Math.min(100, Math.max(0, retail.times * 100))}%`,
                backgroundColor: retail.times >= 1 ? 'var(--success)' : 'var(--accent)',
              }}
            />
          </div>
          {retail.sharesBid != null && retail.sharesOffered != null && retail.sharesOffered > 0 && (
            <div className="tabular-nums mt-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">
              {formatShareCount(retail.sharesBid)} / {formatShareCount(retail.sharesOffered)} shares
            </div>
          )}
        </div>
      )}

      <div className="space-y-1">
        {qibs.map((cat) => (
          <SubCategoryRow key={cat.key} cat={cat} />
        ))}

        {nii && (
          <div>
            <button
              type="button"
              onClick={niiSubs.length > 0 ? onToggleNii : undefined}
              className={cn(
                'w-full rounded-xl px-1.5 py-1.5 text-left',
                niiSubs.length > 0 && 'hover:bg-[var(--surface-subtle)]',
              )}
            >
              <SubCategoryRow
                cat={nii}
                overrideLabel={syntheticNiiMissing ? 'Tap for split' : undefined}
                showChevron={niiSubs.length > 0}
                expanded={isNiiExpanded}
                inline
              />
            </button>
            {niiSubs.length > 0 && isNiiExpanded && (
              <div className="mx-2 mb-1 mt-1 space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-2.5">
                {niiSubs.map((subCat) => (
                  <SubCategoryRow key={subCat.key} cat={subCat} sub />
                ))}
              </div>
            )}
          </div>
        )}

        {others.map((cat) => (
          <SubCategoryRow key={cat.key} cat={cat} />
        ))}
      </div>

      {total != null && (
        <div className="mt-2.5 flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-3 py-2 text-[13px]">
          <span className="font-semibold text-[var(--text-secondary)]">Total Subscription</span>
          <span className="tabular-nums font-bold text-[var(--text-secondary)]">
            {formatSubscriptionTimes(total)}
          </span>
        </div>
      )}

      {timestamp && (
        <p className="tabular-nums mt-2 text-[11px] text-[var(--text-tertiary)]">
          {sub.final ? 'Final snapshot • ' : 'Updated '}
          {formatIstDateTime(timestamp, true)} IST
        </p>
      )}
    </section>
  );
}

function SubCategoryRow({
  cat,
  sub = false,
  overrideLabel,
  showChevron = false,
  expanded = false,
  inline = false,
}: {
  cat: SubscriptionCategory;
  sub?: boolean;
  overrideLabel?: string;
  showChevron?: boolean;
  expanded?: boolean;
  inline?: boolean;
}) {
  const barPct = overrideLabel ? 0 : Math.min(100, Math.max(0, cat.times * 100));
  return (
    <div className={cn(!inline && (sub ? 'py-1' : 'px-1.5 py-1.5'))}>
      <div className="flex items-center justify-between gap-2">
        <span
          className={cn(
            'inline-flex items-center gap-1',
            sub
              ? 'text-[12px] font-medium text-[var(--text-tertiary)]'
              : 'text-[13px] font-semibold text-[var(--text-secondary)]',
          )}
        >
          <span>{cat.label}</span>
          {showChevron && (
            <ChevronDown
              className={cn(
                'h-4 w-4 text-[var(--text-tertiary)] transition-transform',
                expanded && 'rotate-180',
              )}
            />
          )}
        </span>
        <span
          className={cn(
            'tabular-nums font-semibold',
            overrideLabel
              ? 'text-[11.5px] text-[var(--text-tertiary)]'
              : sub
                ? 'text-[12px] text-[var(--text-tertiary)]'
                : 'text-[13px] text-[var(--text-secondary)]',
          )}
        >
          {overrideLabel ?? formatSubscriptionTimes(cat.times)}
        </span>
      </div>
      {!overrideLabel && (
        <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
          <div
            className="h-full rounded-full bg-[var(--text-tertiary)]/60"
            style={{ width: `${barPct}%` }}
          />
        </div>
      )}
      {!overrideLabel &&
        cat.sharesBid != null &&
        cat.sharesOffered != null &&
        cat.sharesOffered > 0 && (
          <div className="tabular-nums mt-0.5 text-[10.5px] text-[var(--text-tertiary)]">
            {formatShareCount(cat.sharesBid)} / {formatShareCount(cat.sharesOffered)} shares
          </div>
        )}
    </div>
  );
}

function StatusBanner({
  status,
  allottedQuantity,
  appliedPanCount,
  allottedPanCount,
  totalPanCount,
  lastCheckedAt,
  diagnosticMessage,
  filteredPanCheck,
}: {
  status: AllotmentStatus;
  allottedQuantity: number | null;
  appliedPanCount: number;
  allottedPanCount: number;
  totalPanCount: number;
  lastCheckedAt: string | null;
  diagnosticMessage: string | null;
  filteredPanCheck: PanIpoCheck | null;
}) {
  const visuals = getStatusVisuals(status);
  let title = '';
  let sub = '';

  switch (status) {
    case 'ALLOTTED': {
      const suffix = allottedPanCount > 1 ? ` across ${allottedPanCount} PANs` : '';
      title =
        allottedQuantity && allottedQuantity > 0
          ? `${allottedQuantity} Shares Allotted${suffix}!`
          : `Allotment Confirmed${suffix}`;
      sub = 'Automated check verified against registrar records.';
      break;
    }
    case 'NOT_ALLOTTED':
      title = 'No Shares Allotted';
      sub = `A conclusive check confirmed zero shares allotted for the applied PAN${appliedPanCount > 1 ? 's' : ''}.`;
      break;
    case 'PENDING':
      title = 'Allotment Pending';
      sub =
        diagnosticMessage?.trim() ||
        'Allotment result is not confirmed yet. Verify it on the registrar portal.';
      break;
    case 'LOOKUP_FAILED':
      title = 'Automated Lookup Inconclusive';
      sub =
        diagnosticMessage ||
        'A technical failure or anti-automation barrier prevented lookup. Never assumed non-allotted.';
      break;
    case 'NOT_SUPPORTED':
      title = 'Registrar Not Supported';
      sub =
        'Automated check is not supported for this registrar. Please verify via the official registrar page below.';
      break;
    case 'NOT_APPLIED':
    default:
      title = 'Not Applied';
      sub = filteredPanCheck
        ? `${panShortLabel(filteredPanCheck)} is not marked as applied for this IPO yet.`
        : 'No PAN is marked as applied for this IPO yet. Toggle any PAN below to track allotment.';
      break;
  }

  return (
    <section
      style={{
        backgroundColor: visuals.bg,
        borderColor: visuals.border,
      }}
      className="rounded-2xl border p-4"
    >
      <div className="flex items-start gap-3">
        <div
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--surface)]"
          style={{ color: visuals.fg }}
        >
          <StatusIcon status={status} className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[15.5px] font-extrabold" style={{ color: visuals.fg }}>
              {title}
            </h2>
            {!filteredPanCheck && appliedPanCount > 0 && totalPanCount > 0 && (
              <span className="tabular-nums rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[10px] font-bold text-[var(--text-primary)]">
                Applied ({appliedPanCount}/{totalPanCount})
              </span>
            )}
          </div>
          <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text-primary)]">{sub}</p>
          {lastCheckedAt && (
            <div className="tabular-nums mt-2 flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)]">
              <Clock className="h-3 w-3" />
              <span>Checked {formatLocalDateTime(lastCheckedAt, true)}</span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function AllotmentProfitCard({
  ipo,
  shares,
  panChecks,
  isFilteredToSinglePan,
}: {
  ipo: IpoItem;
  shares: number;
  panChecks: PanIpoCheck[];
  isFilteredToSinglePan: boolean;
}) {
  const issuePrice = getEffectiveIssuePrice(ipo);
  const listingPrice = ipo.listingPrice;
  const cmp = ipo.currentPrice;
  const gainPerShare = listingPrice != null && issuePrice != null ? listingPrice - issuePrice : null;
  const gainPct =
    gainPerShare != null && issuePrice != null && issuePrice > 0
      ? (gainPerShare / issuePrice) * 100
      : null;
  const profit = gainPerShare != null ? gainPerShare * shares : null;
  const invested = issuePrice != null ? issuePrice * shares : null;
  const listingValue = listingPrice != null ? listingPrice * shares : null;
  const cmpValue = cmp != null ? cmp * shares : null;
  const cmpProfit = cmp != null && issuePrice != null ? (cmp - issuePrice) * shares : null;
  const cmpPct =
    cmp != null && issuePrice != null && issuePrice > 0 ? ((cmp - issuePrice) / issuePrice) * 100 : null;

  const isProfit = (profit ?? 0) >= 0;
  const profitColor = isProfit ? 'var(--success)' : 'var(--error)';
  const accentColor = profit != null ? profitColor : 'var(--primary-fg)';
  const allottedPans = panChecks.filter((c) => c.status === 'ALLOTTED');

  return (
    <section
      style={{ borderColor: `color-mix(in srgb, ${accentColor} 35%, transparent)` }}
      className="rounded-2xl border bg-[var(--surface)] p-4 sm:p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {profit == null ? (
            <Clock className="h-5 w-5" style={{ color: accentColor }} />
          ) : isProfit ? (
            <TrendingUp className="h-5 w-5" style={{ color: accentColor }} />
          ) : (
            <TrendingDown className="h-5 w-5" style={{ color: accentColor }} />
          )}
          <h3 className="text-[15px] font-bold text-[var(--text-primary)]">
            Allotment Profit Calculation
          </h3>
        </div>
        {gainPct != null && (
          <span
            style={{
              color: profitColor,
              backgroundColor: `color-mix(in srgb, ${profitColor} 12%, transparent)`,
            }}
            className="tabular-nums rounded-lg px-2 py-0.5 text-[12px] font-extrabold"
          >
            {isProfit ? '+' : ''}
            {gainPct.toFixed(1)}%
          </span>
        )}
      </div>

      <div className="my-3 border-t border-[var(--border-subtle)]" />

      {profit != null && (
        <div
          style={{
            backgroundColor: `color-mix(in srgb, ${profitColor} 8%, transparent)`,
            borderColor: `color-mix(in srgb, ${profitColor} 24%, transparent)`,
          }}
          className="mb-3 rounded-xl border p-3.5"
        >
          <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
            Listing Day Profit
          </div>
          <div
            style={{ color: profitColor }}
            className="tabular-nums mt-0.5 text-[26px] font-extrabold tracking-tight"
          >
            {formatSignedInr(profit)}
          </div>
          <div className="tabular-nums text-[12px] text-[var(--text-secondary)]">
            {shares} shares × {formatInr(Math.abs(gainPerShare ?? 0))}{' '}
            {isProfit ? 'gain' : 'loss'} per share
          </div>
        </div>
      )}

      <dl className="divide-y divide-[var(--border-subtle)] text-[13px]">
        <DetailRow label="Total Shares Allotted" value={`${shares} Shares`} />
        {!isFilteredToSinglePan &&
          allottedPans.length > 1 &&
          allottedPans.map((p) => (
            <DetailRow
              key={p.panId}
              label={`  • ${panShortLabel(p)}`}
              value={`${p.allottedQuantity ?? 0} Shares`}
            />
          ))}
        <DetailRow label="Issued Price" value={issuePrice != null ? formatInr(issuePrice) : 'N/A'} />
        <DetailRow
          label="Listed Price"
          value={listingPrice != null ? formatInr(listingPrice) : 'Awaiting Listing'}
          valueColor={listingPrice == null ? 'var(--warning)' : undefined}
        />
        {invested != null && <DetailRow label="Total Invested Amount" value={formatInr(invested)} />}
        {listingValue != null && (
          <DetailRow label="Listing Day Value" value={formatInr(listingValue)} />
        )}
        {cmp != null && (
          <>
            <DetailRow label="Current Market Price (CMP)" value={formatInr(cmp, 2)} />
            {cmpValue != null && (
              <DetailRow label="Current Holding Value" value={formatInr(cmpValue)} />
            )}
            {cmpProfit != null && (
              <DetailRow
                label="Current P&L vs Issue"
                value={`${formatSignedInr(cmpProfit)}${cmpPct != null ? ` (${cmpProfit >= 0 ? '+' : ''}${cmpPct.toFixed(1)}%)` : ''}`}
                valueColor={cmpProfit >= 0 ? 'var(--success)' : 'var(--error)'}
              />
            )}
          </>
        )}
      </dl>
    </section>
  );
}
