import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  CalendarX2,
  CheckCircle2,
  ChevronDown,
  Clock,
  CloudOff,
  CreditCard,
  Filter,
  HelpCircle,
  LayoutGrid,
  Loader2,
  RefreshCw,
  Table2,
  X,
  XCircle,
} from 'lucide-react';
import { DashboardSkeleton } from '../components/DashboardSkeleton';
import { IpoCard } from '../components/IpoCard';
import { IpoTable, type SortColumn, type SortDirection } from '../components/IpoTable';
import { PanApplicationModal } from '../components/PanApplicationModal';
import { ProfitSummaryCard } from '../components/ProfitSummaryCard';
import { RegistrarModal } from '../components/RegistrarModal';
import { CompanyAvatar } from '../components/StatusBadges';
import { useAppData } from '../context/AppDataContext';
import { useToast } from '../context/ToastContext';
import {
  formatLocalDateTime,
  getEffectiveTotalSubscription,
  getIpoClosesAt,
  getIpoFinancialMetrics,
  getIpoLifecycleAt,
  getIpoOpensAt,
  panShortLabel,
  projectIpoForPan,
} from '../lib/formatters';
import { cn, isPendingStatus } from '../lib/utils';
import type { DashboardTab, IpoItem, IssueTypeFilter, StatusFilter } from '../types/api';

const DASHBOARD_TABS: Array<{ id: DashboardTab; label: string }> = [
  { id: 'open', label: 'Open' },
  { id: 'closed', label: 'Closed' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'applied', label: 'Applied' },
];

const VIEW_MODE_KEY = 'ipo_dashboard_view';

function parseTab(raw: string | null): DashboardTab {
  if (raw === 'open' || raw === 'closed' || raw === 'upcoming' || raw === 'applied') return raw;
  return 'open';
}

function parseBoard(raw: string | null): IssueTypeFilter {
  if (raw === 'ALL' || raw === 'MAINBOARD' || raw === 'SME') return raw;
  return 'MAINBOARD';
}

function parseStatus(raw: string | null): StatusFilter {
  if (raw === 'ALL' || raw === 'ALLOTTED' || raw === 'NOT_ALLOTTED' || raw === 'PENDING') {
    return raw;
  }
  return 'ALL';
}

export function DashboardPage() {
  const {
    ipos,
    summary,
    pans,
    isLoadingIpos,
    isLoadingPans,
    ipoError,
    refreshState,
    fetchIposAndSummary,
    triggerManualRefresh,
    toggleApplied,
    setAppliedPans,
  } = useAppData();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const tab = parseTab(searchParams.get('tab'));
  const board = parseBoard(searchParams.get('board'));
  const statusFilter = parseStatus(searchParams.get('status'));
  const searchQuery = searchParams.get('q') ?? '';
  const selectedPanParam = searchParams.get('pan');
  const prevBoardParam = searchParams.get('prevBoard');

  // Clear invalid selected PAN once summary/pans are loaded
  const selectedPanId =
    selectedPanParam && (pans.length === 0 || pans.some((p) => p.id === selectedPanParam))
      ? selectedPanParam
      : null;

  const [viewMode, setViewMode] = useState<'grid' | 'table'>(() => {
    try {
      return localStorage.getItem(VIEW_MODE_KEY) === 'table' ? 'table' : 'grid';
    } catch {
      return 'grid';
    }
  });
  const [sortColumn, setSortColumn] = useState<SortColumn>('default');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [now, setNow] = useState(() => new Date());
  const [unscheduledExpanded, setUnscheduledExpanded] = useState(false);

  const [sheetIpo, setSheetIpo] = useState<IpoItem | null>(null);
  const [registrarTarget, setRegistrarTarget] = useState<IpoItem | null>(null);

  const updateParams = (mutate: (next: URLSearchParams) => void, replace = false) => {
    const next = new URLSearchParams(searchParams);
    mutate(next);
    setSearchParams(next, { replace });
  };

  const setView = (nextView: 'grid' | 'table') => {
    setViewMode(nextView);
    try {
      localStorage.setItem(VIEW_MODE_KEY, nextView);
    } catch {
      // ignore
    }
  };

  // Schedule auto-recalculation when the next IPO lifecycle boundary passes (10 AM / 4 PM / 5 PM IST)
  useEffect(() => {
    const nowMs = Date.now();
    const candidates: number[] = [];
    for (const ipo of ipos) {
      const open = getIpoOpensAt(ipo)?.getTime();
      const close = getIpoClosesAt(ipo)?.getTime();
      const listing = ipo.listingDate ? new Date(ipo.listingDate).getTime() : undefined;
      for (const ts of [open, close, listing]) {
        if (ts && Number.isFinite(ts) && ts > nowMs) candidates.push(ts);
      }
    }
    if (candidates.length === 0) return;
    const nextBoundary = Math.min(...candidates);
    const delay = Math.min(nextBoundary - nowMs + 50, 2_147_483_000);
    const timer = window.setTimeout(() => setNow(new Date()), delay);
    return () => window.clearTimeout(timer);
  }, [ipos, now]);

  // Escape key clears search/status filters if no modal is open
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || sheetIpo || registrarTarget) return;
      if (searchQuery) {
        updateParams((p) => p.delete('q'), true);
      } else if (statusFilter !== 'ALL') {
        clearStatusFilter();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleTabChange = (nextTab: DashboardTab) => {
    updateParams((p) => {
      p.set('tab', nextTab);
      if (statusFilter !== 'ALL') {
        p.delete('status');
        if (prevBoardParam === 'MAINBOARD' || prevBoardParam === 'SME') {
          p.set('board', prevBoardParam);
        }
        p.delete('prevBoard');
      }
    });
  };

  const handleBoardChange = (nextBoard: IssueTypeFilter) => {
    updateParams((p) => {
      p.set('board', nextBoard);
      p.delete('prevBoard');
    });
  };

  const clearStatusFilter = () => {
    updateParams((p) => {
      p.delete('status');
      if (prevBoardParam === 'MAINBOARD' || prevBoardParam === 'SME') {
        p.set('board', prevBoardParam);
      }
      p.delete('prevBoard');
    });
  };

  const handleSummaryCardClick = (target: Exclude<StatusFilter, 'ALL'>) => {
    if (statusFilter === target) {
      clearStatusFilter();
      return;
    }
    updateParams((p) => {
      if (board !== 'ALL' && !prevBoardParam) {
        p.set('prevBoard', board);
      }
      p.set('status', target);
      p.set('tab', 'applied');
      p.set('board', 'ALL');
    });
  };

  const projectedIpos = useMemo(
    () => ipos.map((ipo) => projectIpoForPan(ipo, selectedPanId)),
    [ipos, selectedPanId],
  );

  const matchesBoard = (ipo: IpoItem) => board === 'ALL' || ipo.issueType === board;
  const matchesSearch = (ipo: IpoItem) => {
    const q = searchQuery.trim().toLowerCase();
    return (
      !q ||
      ipo.name.toLowerCase().includes(q) ||
      ipo.registrar.toLowerCase().includes(q)
    );
  };
  const matchesStatus = (ipo: IpoItem) => {
    if (statusFilter === 'ALL') return true;
    if (statusFilter === 'PENDING') {
      if (!selectedPanId && ipo.panChecks.length > 0) {
        return ipo.panChecks.some((c) => c.hasApplied && isPendingStatus(c.status));
      }
      return ipo.hasApplied && isPendingStatus(ipo.status);
    }
    if (statusFilter === 'NOT_ALLOTTED') {
      if (!selectedPanId && ipo.panChecks.length > 0) {
        return ipo.panChecks.some((c) => c.hasApplied && c.status === 'NOT_ALLOTTED');
      }
      return ipo.hasApplied && ipo.status === 'NOT_ALLOTTED';
    }
    return ipo.status === 'ALLOTTED';
  };

  const getTabIpos = (targetTab: DashboardTab) => {
    const list = projectedIpos.filter((ipo) => {
      if (!matchesBoard(ipo) || !matchesSearch(ipo) || !matchesStatus(ipo)) return false;
      if (targetTab === 'applied') return ipo.hasApplied;
      const lifecycle = getIpoLifecycleAt(ipo, now);
      return (
        (targetTab === 'open' && lifecycle === 'OPEN') ||
        (targetTab === 'closed' && lifecycle === 'CLOSED') ||
        (targetTab === 'upcoming' && lifecycle === 'UPCOMING')
      );
    });

    list.sort((a, b) => {
      if (targetTab === 'applied') {
        const aTime =
          getIpoClosesAt(a)?.getTime() ??
          (a.listingDate ? new Date(a.listingDate).getTime() : undefined) ??
          getIpoOpensAt(a)?.getTime() ??
          0;
        const bTime =
          getIpoClosesAt(b)?.getTime() ??
          (b.listingDate ? new Date(b.listingDate).getTime() : undefined) ??
          getIpoOpensAt(b)?.getTime() ??
          0;
        return bTime - aTime || a.name.localeCompare(b.name);
      }
      const aDate =
        targetTab === 'upcoming'
          ? getIpoOpensAt(a)?.getTime()
          : (getIpoClosesAt(a)?.getTime() ??
            (a.listingDate ? new Date(a.listingDate).getTime() : undefined));
      const bDate =
        targetTab === 'upcoming'
          ? getIpoOpensAt(b)?.getTime()
          : (getIpoClosesAt(b)?.getTime() ??
            (b.listingDate ? new Date(b.listingDate).getTime() : undefined));
      if (aDate == null && bDate != null) return 1;
      if (aDate != null && bDate == null) return -1;
      const cmp = (aDate ?? 0) - (bDate ?? 0);
      const signed = targetTab === 'closed' ? -cmp : cmp;
      return signed !== 0 ? signed : a.name.localeCompare(b.name);
    });

    return list;
  };

  const tabCounts: Record<DashboardTab, number> = useMemo(
    () => ({
      open: getTabIpos('open').length,
      closed: getTabIpos('closed').length,
      upcoming: getTabIpos('upcoming').length,
      applied: getTabIpos('applied').length,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projectedIpos, board, statusFilter, searchQuery, selectedPanId, now],
  );

  const visibleIpos = useMemo(() => {
    const base = getTabIpos(tab);
    if (sortColumn === 'default') return base;
    const factor = sortDirection === 'asc' ? 1 : -1;
    return [...base].sort((a, b) => {
      switch (sortColumn) {
        case 'name':
          return a.name.localeCompare(b.name) * factor;
        case 'date': {
          const av = (tab === 'upcoming' ? getIpoOpensAt(a) : getIpoClosesAt(a))?.getTime() ?? 0;
          const bv = (tab === 'upcoming' ? getIpoOpensAt(b) : getIpoClosesAt(b))?.getTime() ?? 0;
          return (av - bv) * factor;
        }
        case 'issueSize':
          return ((a.issueSize ?? -1) - (b.issueSize ?? -1)) * factor;
        case 'gmp':
          return ((a.gmpPercent ?? -9999) - (b.gmpPercent ?? -9999)) * factor;
        case 'subscription':
          return (
            ((getEffectiveTotalSubscription(a) ?? -1) - (getEffectiveTotalSubscription(b) ?? -1)) *
            factor
          );
        case 'pnl':
          return (
            ((getIpoFinancialMetrics(a).totalProfit ?? -9999999) -
              (getIpoFinancialMetrics(b).totalProfit ?? -9999999)) *
            factor
          );
        default:
          return 0;
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectedIpos, tab, board, statusFilter, searchQuery, selectedPanId, now, sortColumn, sortDirection]);

  const unscheduledIpos = useMemo(() => {
    if (tab === 'applied') return [];
    return projectedIpos
      .filter(
        (ipo) =>
          matchesBoard(ipo) &&
          matchesSearch(ipo) &&
          matchesStatus(ipo) &&
          getIpoLifecycleAt(ipo, now) === 'UNKNOWN',
      )
      .sort((a, b) => a.name.localeCompare(b.name));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectedIpos, tab, board, statusFilter, searchQuery, selectedPanId, now]);

  const allottedIposForProfitCard = useMemo(
    () =>
      projectedIpos
        .filter((ipo) => matchesBoard(ipo) && matchesSearch(ipo) && ipo.status === 'ALLOTTED')
        .sort((a, b) => {
          const ad = a.listingDate ?? a.allotmentDate ?? a.closeDate ?? a.openDate ?? '';
          const bd = b.listingDate ?? b.allotmentDate ?? b.closeDate ?? b.openDate ?? '';
          return bd.localeCompare(ad);
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projectedIpos, board, searchQuery],
  );

  // Align active filter bar check counts with summary cards in multi-PAN All PANs mode
  const filteredCheckCount = useMemo(() => {
    if (statusFilter === 'ALL') return visibleIpos.length;
    let total = 0;
    for (const ipo of visibleIpos) {
      if (!selectedPanId && ipo.panChecks.length > 0) {
        total += ipo.panChecks.filter((c) => {
          if (statusFilter === 'PENDING') return c.hasApplied && isPendingStatus(c.status);
          if (statusFilter === 'NOT_ALLOTTED') return c.hasApplied && c.status === 'NOT_ALLOTTED';
          return c.status === 'ALLOTTED';
        }).length;
      } else {
        total += 1;
      }
    }
    return total;
  }, [visibleIpos, statusFilter, selectedPanId]);

  const panSummary = selectedPanId
    ? summary?.panSummaries.find((s) => s.panId === selectedPanId)
    : null;
  const effectiveAllotted = selectedPanId
    ? (panSummary?.allottedCount ?? 0)
    : (summary?.counts.allotted ?? 0);
  const effectiveNotAllotted = selectedPanId
    ? (panSummary?.notAllottedCount ?? 0)
    : (summary?.counts.notAllotted ?? 0);
  const effectivePending = selectedPanId
    ? (panSummary?.pendingCount ?? 0)
    : (summary?.counts.pending ?? 0);
  const effectiveLastScanAt = selectedPanId
    ? panSummary?.lastScanAt
    : summary?.lastScanAt;
  const selectedPan = selectedPanId ? (pans.find((p) => p.id === selectedPanId) ?? null) : null;
  const isMultiPanAllMode = !selectedPanId && pans.length > 1;

  const handleSortChange = (col: SortColumn) => {
    if (sortColumn === col) {
      setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortColumn(col);
      setSortDirection(col === 'name' ? 'asc' : 'desc');
    }
  };

  const handleApplyClick = (viewIpo: IpoItem) => {
    if (pans.length === 0) {
      showToast('Please add a PAN card first to track applications.', {
        variant: 'info',
        action: {
          label: 'Add PAN',
          onClick: () => navigate('/pan-settings'),
        },
      });
      return;
    }

    if (selectedPanId) {
      void toggleApplied(viewIpo.id, selectedPanId);
      return;
    }

    if (pans.length === 1) {
      void toggleApplied(viewIpo.id, pans[0].id);
      return;
    }

    const rawIpo = ipos.find((i) => i.id === viewIpo.id) ?? viewIpo;
    setSheetIpo(rawIpo);
  };

  const boardLabel = board === 'SME' ? 'SME ' : board === 'MAINBOARD' ? 'mainboard ' : '';
  const showingLabel =
    filteredCheckCount !== visibleIpos.length
      ? `Showing: ${statusFilter.replace('_', ' ')} (${visibleIpos.length} IPO${visibleIpos.length === 1 ? '' : 's'} • ${filteredCheckCount} PAN${filteredCheckCount === 1 ? '' : 's'})`
      : `Showing: ${statusFilter.replace('_', ' ')} (${visibleIpos.length})`;

  return (
    <div className="space-y-4">
      {/* No PAN Onboarding Banner */}
      {pans.length === 0 && !isLoadingPans && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[color-mix(in_srgb,var(--warning-bright)_38%,transparent)] bg-[var(--warning-light)] p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--surface)] text-[var(--warning)]">
              <CreditCard className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-[14px] font-bold text-[var(--text-primary)]">
                Link your PAN to get started
              </h2>
              <p className="text-[12.5px] text-[var(--text-secondary)]">
                Add one or more PAN cards to check allotments automatically.
              </p>
            </div>
          </div>
          <Link
            to="/pan-settings"
            className="inline-flex items-center rounded-xl bg-[var(--primary-btn)] px-4 py-2 text-[12.5px] font-bold text-white transition hover:bg-[var(--primary-btn-hover)]"
          >
            Add PAN
          </Link>
        </div>
      )}

      {/* Live refresh progress banner */}
      {refreshState.isRefreshing && (
        <div className="rounded-2xl border border-[color-mix(in_srgb,var(--accent)_28%,transparent)] bg-[var(--info-light)] p-3.5">
          <div className="flex items-center gap-2.5">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--accent)]" />
            <span className="flex-1 text-[13px] font-semibold text-[var(--primary-fg)]">
              {refreshState.statusMessage ?? 'Refreshing allotment data...'}
            </span>
            {refreshState.totalIpos > 0 && (
              <span className="tabular-nums text-xs font-bold text-[var(--accent)]">
                {refreshState.processedIpos}/{refreshState.totalIpos}
              </span>
            )}
          </div>
          {refreshState.totalIpos > 0 && (
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface)]">
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                style={{
                  width: `${Math.min(100, Math.round((refreshState.processedIpos / refreshState.totalIpos) * 100))}%`,
                }}
              />
            </div>
          )}
        </div>
      )}

      {/* Top status bar: Last checked + PAN quick filter + manual refresh */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
          <span
            className={cn(
              'h-2 w-2 rounded-full',
              refreshState.isRefreshing ? 'animate-pulse bg-[var(--accent)]' : 'bg-emerald-500',
            )}
          />
          {effectiveLastScanAt ? (
            <span className="tabular-nums">
              Last checked: {formatLocalDateTime(effectiveLastScanAt)}
            </span>
          ) : (
            <span>India time (IST)</span>
          )}
          {selectedPan && (
            <button
              type="button"
              onClick={() => updateParams((p) => p.delete('pan'))}
              className="inline-flex items-center gap-1 rounded-full bg-[color-mix(in_srgb,var(--primary-fg)_12%,transparent)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--primary-fg)] hover:bg-[color-mix(in_srgb,var(--primary-fg)_18%,transparent)]"
            >
              <span>{panShortLabel(selectedPan)}</span>
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {pans.length > 1 && (
            <select
              aria-label="Filter by PAN"
              value={selectedPanId ?? ''}
              onChange={(e) =>
                updateParams((p) => {
                  if (e.target.value) p.set('pan', e.target.value);
                  else p.delete('pan');
                })
              }
              className="h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12px] font-semibold text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            >
              <option value="">All PANs ({pans.length})</option>
              {pans.map((pan) => (
                <option key={pan.id} value={pan.id}>
                  {panShortLabel(pan)} • {pan.panMasked}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            disabled={refreshState.isRefreshing}
            onClick={() => {
              void fetchIposAndSummary();
              void triggerManualRefresh(selectedPanId);
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-[12px] font-bold text-[var(--text-primary)] transition hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-60"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', refreshState.isRefreshing && 'animate-spin')} />
            <span>{refreshState.isRefreshing ? 'Scanning...' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* 3 Summary Metric Cards */}
      <div className="grid grid-cols-3 gap-2.5 sm:gap-3.5">
        <SummaryCard
          title="Allotted"
          count={effectiveAllotted}
          color="var(--success)"
          tint="var(--success-light)"
          icon={CheckCircle2}
          selected={statusFilter === 'ALLOTTED'}
          onClick={() => handleSummaryCardClick('ALLOTTED')}
        />
        <SummaryCard
          title="Not Allotted"
          count={effectiveNotAllotted}
          color="var(--neutral)"
          tint="var(--neutral-light)"
          icon={XCircle}
          selected={statusFilter === 'NOT_ALLOTTED'}
          onClick={() => handleSummaryCardClick('NOT_ALLOTTED')}
        />
        <SummaryCard
          title="Pending"
          count={effectivePending}
          color="var(--warning)"
          tint="var(--warning-light)"
          icon={Clock}
          selected={statusFilter === 'PENDING'}
          onClick={() => handleSummaryCardClick('PENDING')}
        />
      </div>

      {/* Total Listing P&L Summary Card (when Allotted filter active) */}
      {statusFilter === 'ALLOTTED' && (
        <ProfitSummaryCard
          allottedIpos={allottedIposForProfitCard}
          selectedPan={selectedPan}
          totalPanCount={pans.length}
        />
      )}

      {/* Active status filter bar */}
      {statusFilter !== 'ALL' && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-[12.5px]">
          <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
            <Filter
              className="h-4 w-4 shrink-0"
              style={{
                color:
                  statusFilter === 'ALLOTTED'
                    ? 'var(--success)'
                    : statusFilter === 'NOT_ALLOTTED'
                      ? 'var(--neutral)'
                      : 'var(--warning)',
              }}
            />
            <span className="tabular-nums">{showingLabel}</span>
          </div>
          <button
            type="button"
            onClick={clearStatusFilter}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-[var(--accent)] hover:bg-[var(--surface-subtle)]"
          >
            <X className="h-3.5 w-3.5" />
            Clear Filter
          </button>
        </div>
      )}

      {/* Error banner */}
      {ipoError && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[color-mix(in_srgb,var(--error)_30%,transparent)] bg-[var(--error-light)] px-3.5 py-2.5 text-[12.5px] font-medium text-[var(--error)]">
          <div className="flex items-center gap-2">
            <CloudOff className="h-4 w-4 shrink-0" />
            <span>{ipoError}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchIposAndSummary()}
            className="shrink-0 font-bold underline"
          >
            Retry
          </button>
        </div>
      )}

      {/* Desktop Controls Row: Tabs + Board selector + View Toggle */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        {/* Segmented tabs */}
        <div className="grid grid-cols-4 gap-1 rounded-xl bg-[var(--segmented-track)] p-1 lg:w-[460px]">
          {DASHBOARD_TABS.map((t) => {
            const selected = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => handleTabChange(t.id)}
                className={cn(
                  'tabular-nums rounded-[9px] px-2 py-2 text-[12.5px] transition',
                  selected
                    ? 'border border-[var(--border)] bg-[var(--surface)] font-bold text-[var(--primary-fg)] shadow-sm'
                    : 'font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                )}
              >
                {t.label} ({tabCounts[t.id]})
              </button>
            );
          })}
        </div>

        {/* Right controls: Board selector + Sort (table/grid) + Grid/Table toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2 lg:justify-end">
          <div className="inline-flex items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] p-0.5">
            {(['ALL', 'MAINBOARD', 'SME'] as const).map((b) => {
              const label = b === 'ALL' ? 'All' : b === 'MAINBOARD' ? 'Mainboard' : 'SME';
              const active = board === b;
              return (
                <button
                  key={b}
                  type="button"
                  onClick={() => handleBoardChange(b)}
                  className={cn(
                    'rounded-[9px] px-3 py-1.5 text-[12.5px] font-semibold transition',
                    active
                      ? 'bg-[var(--primary-btn)] text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <select
            aria-label="Sort IPOs"
            value={sortColumn === 'default' ? 'default' : `${sortColumn}:${sortDirection}`}
            onChange={(e) => {
              const v = e.target.value;
              if (v === 'default') {
                setSortColumn('default');
                return;
              }
              const [col, dir] = v.split(':') as [SortColumn, SortDirection];
              setSortColumn(col);
              setSortDirection(dir);
            }}
            className="h-9 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12.5px] font-semibold text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          >
            <option value="default">Sort: Default</option>
            <option value="gmp:desc">GMP % (High → Low)</option>
            <option value="subscription:desc">Subscription (High → Low)</option>
            <option value="issueSize:desc">Issue Size (Large → Small)</option>
            <option value="date:asc">Date (Earliest)</option>
            <option value="date:desc">Date (Latest)</option>
            <option value="pnl:desc">Listing P&amp;L (High → Low)</option>
            <option value="name:asc">Name (A → Z)</option>
          </select>

          <div
            className="inline-flex items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] p-0.5"
            role="group"
            aria-label="View mode"
          >
            <button
              type="button"
              onClick={() => setView('grid')}
              title="Card Grid View"
              aria-label="Card Grid View"
              className={cn(
                'flex h-8 w-8 items-center justify-center rounded-[9px] transition',
                viewMode === 'grid'
                  ? 'bg-[var(--segmented-track)] text-[var(--primary-fg)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              )}
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setView('table')}
              title="Table View"
              aria-label="Table View"
              className={cn(
                'flex h-8 w-8 items-center justify-center rounded-[9px] transition',
                viewMode === 'table'
                  ? 'bg-[var(--segmented-track)] text-[var(--primary-fg)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              )}
            >
              <Table2 className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      {isLoadingIpos && visibleIpos.length === 0 ? (
        <DashboardSkeleton view={viewMode} />
      ) : visibleIpos.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--neutral-light)] text-[var(--text-secondary)]">
            <CalendarX2 className="h-7 w-7" />
          </div>
          <h3 className="mt-3.5 text-[16px] font-bold text-[var(--text-primary)]">
            No {tab} {boardLabel}IPOs
          </h3>
          <p className="mt-1 max-w-md text-[13px] text-[var(--text-secondary)]">
            {searchQuery.trim() || statusFilter !== 'ALL'
              ? 'Try clearing your search or allotment filter.'
              : tab === 'applied'
                ? 'Mark an IPO as applied to track its allotment status here.'
                : 'Switch tabs, or toggle between All, Mainboard, and SME.'}
          </p>
          {(searchQuery.trim() || statusFilter !== 'ALL') && (
            <button
              type="button"
              onClick={() =>
                updateParams((p) => {
                  p.delete('q');
                  p.delete('status');
                  if (prevBoardParam === 'MAINBOARD' || prevBoardParam === 'SME') {
                    p.set('board', prevBoardParam);
                  }
                  p.delete('prevBoard');
                })
              }
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] px-4 py-2 text-[13px] font-semibold text-[var(--primary-fg)] hover:bg-[var(--surface-subtle)]"
            >
              <X className="h-4 w-4" />
              Clear filters
            </button>
          )}
        </div>
      ) : viewMode === 'table' ? (
        <IpoTable
          ipos={visibleIpos}
          now={now}
          isMultiPanAllMode={isMultiPanAllMode}
          totalPanCount={pans.length}
          showBoardBadge={board === 'ALL'}
          sortColumn={sortColumn}
          sortDirection={sortDirection}
          onSortChange={handleSortChange}
          onApplyClick={handleApplyClick}
          onOpenRegistrar={(ipo) => setRegistrarTarget(ipo)}
        />
      ) : (
        <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">
          {visibleIpos.map((ipo) => (
            <IpoCard
              key={ipo.id}
              ipo={ipo}
              now={now}
              isMultiPanAllMode={isMultiPanAllMode}
              totalPanCount={pans.length}
              showBoardBadge={board === 'ALL'}
              onApplyClick={handleApplyClick}
              onOpenRegistrar={(item) => setRegistrarTarget(item)}
            />
          ))}
        </div>
      )}

      {/* Expandable Dates Unavailable section */}
      {unscheduledIpos.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
          <button
            type="button"
            onClick={() => setUnscheduledExpanded((v) => !v)}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-[var(--surface-subtle)]"
          >
            <div className="flex items-center gap-3">
              <HelpCircle className="h-5 w-5 shrink-0 text-[var(--text-secondary)]" />
              <div>
                <div className="tabular-nums text-[13.5px] font-semibold text-[var(--text-primary)]">
                  Dates unavailable ({unscheduledIpos.length})
                </div>
                <div className="text-[11.5px] text-[var(--text-secondary)]">
                  IPOs without a complete bidding schedule
                </div>
              </div>
            </div>
            <ChevronDown
              className={cn(
                'h-4 w-4 shrink-0 text-[var(--text-secondary)] transition-transform',
                unscheduledExpanded && 'rotate-180',
              )}
            />
          </button>
          {unscheduledExpanded && (
            <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
              {unscheduledIpos.map((ipo) => (
                <Link
                  key={ipo.id}
                  to={`/ipo/${ipo.id}`}
                  className="flex items-center gap-3 px-4 py-2.5 transition hover:bg-[var(--surface-subtle)]"
                >
                  <CompanyAvatar name={ipo.name} size={32} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-semibold text-[var(--text-primary)]">
                      {ipo.name}
                    </div>
                    <div className="text-[11.5px] text-[var(--text-secondary)]">
                      Dates unavailable
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Multi-PAN Application Modal */}
      {sheetIpo && (
        <PanApplicationModal
          ipo={sheetIpo}
          pans={pans}
          onClose={() => setSheetIpo(null)}
          onSave={async (selectedIds) => {
            const ok = await setAppliedPans(sheetIpo.id, selectedIds);
            if (!ok) {
              showToast('Could not update applied PANs. Please try again.', {
                variant: 'error',
              });
            }
            return ok;
          }}
        />
      )}

      {/* Official Registrar Verification Modal */}
      {registrarTarget && (
        <RegistrarModal
          url={registrarTarget.officialVerificationUrl}
          registrar={registrarTarget.registrar}
          ipoName={registrarTarget.name}
          onClose={() => setRegistrarTarget(null)}
        />
      )}
    </div>
  );
}

function SummaryCard({
  title,
  count,
  color,
  tint,
  icon: Icon,
  selected,
  onClick,
}: {
  title: string;
  count: number;
  color: string;
  tint: string;
  icon: typeof CheckCircle2;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        backgroundColor: selected ? tint : 'var(--surface)',
        borderColor: selected ? color : 'var(--border)',
        boxShadow: selected ? `0 4px 14px color-mix(in srgb, ${color} 18%, transparent)` : undefined,
      }}
      className={cn(
        'overflow-hidden rounded-[14px] border text-left transition-all hover:border-[var(--border-strong)]',
        selected && 'border-[1.6px]',
      )}
    >
      <div
        className="h-[3px] w-full transition-colors"
        style={{
          backgroundColor: selected ? color : `color-mix(in srgb, ${color} 30%, transparent)`,
        }}
      />
      <div className="px-3 py-2.5 sm:px-4 sm:py-3">
        <div className="flex items-center justify-between gap-1">
          <span
            style={{ color: selected ? color : 'var(--text-secondary)' }}
            className={cn('truncate text-[11px] sm:text-[12px]', selected ? 'font-bold' : 'font-semibold')}
          >
            {title}
          </span>
          {selected ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" style={{ color }} />
          ) : (
            <Icon className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" style={{ color }} />
          )}
        </div>
        <div
          style={{ color: selected ? color : 'var(--text-primary)' }}
          className="tabular-nums mt-1 text-[22px] font-extrabold leading-none tracking-tight sm:text-[26px]"
        >
          {count}
        </div>
      </div>
    </button>
  );
}
