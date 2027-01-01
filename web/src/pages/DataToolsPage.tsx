import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Database,
  Download,
  Loader2,
  Lock,
  RefreshCw,
  TrendingUp,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { useToast } from '../context/ToastContext';
import { API_PATHS, ApiError, apiRequest, downloadAuthenticatedFile } from '../lib/api';
import { formatIstDateTime } from '../lib/formatters';
import { cn, formatSourceUrlLabel } from '../lib/utils';
import type { CatalogueStatus, DatasetSummary, GmpStatus } from '../types/api';

const DATASET_LABELS: Record<string, string> = {
  features: 'ML Feature Matrix (joined)',
  ipos: 'IPO Master Catalogue',
  subscription: 'Daily Subscription Snapshots',
  prices: 'Post-Listing OHLCV Candles',
  financials: 'Company Financials (FY)',
  regime: 'Market Regime (Nifty 50 / India VIX)',
};

export function DataToolsRestricted() {
  const navigate = useNavigate();
  return (
    <div className="mx-auto mt-10 max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center">
      <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--error-light)] text-[var(--error)]">
        <Lock className="h-5 w-5" />
      </div>
      <h1 className="text-[18px] font-extrabold text-[var(--text-primary)]">Access Restricted</h1>
      <p className="mt-1.5 text-[13px] text-[var(--text-secondary)]">
        Data Status &amp; Exports is limited to authorized accounts.
      </p>
      <button
        type="button"
        onClick={() => navigate('/dashboard', { replace: true })}
        className="mt-5 inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--primary-btn)] px-4 text-[13px] font-bold text-white transition hover:bg-[var(--primary-btn-hover)]"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        <span>Back to Dashboard</span>
      </button>
    </div>
  );
}

export function DataToolsPage() {
  const { fetchIposAndSummary } = useAppData();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [catalogue, setCatalogue] = useState<CatalogueStatus | null>(null);
  const [gmp, setGmp] = useState<GmpStatus | null>(null);
  const [dataset, setDataset] = useState<DatasetSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isForbidden, setIsForbidden] = useState(false);
  const [isSyncingPrices, setIsSyncingPrices] = useState(false);
  const [syncResult, setSyncResult] = useState<string | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    setIsForbidden(false);
    const [catRes, gmpRes, dsRes] = await Promise.allSettled([
      apiRequest<CatalogueStatus>(API_PATHS.catalogueStatus),
      apiRequest<GmpStatus>(API_PATHS.gmpStatus),
      apiRequest<DatasetSummary>(API_PATHS.datasetSummary),
    ]);
    const gotForbidden = [catRes, gmpRes, dsRes].some(
      (res) => res.status === 'rejected' && res.reason instanceof ApiError && res.reason.status === 403,
    );
    if (gotForbidden) {
      setIsForbidden(true);
      setCatalogue(null);
      setGmp(null);
      setDataset(null);
    } else {
      if (catRes.status === 'fulfilled') setCatalogue(catRes.value);
      if (gmpRes.status === 'fulfilled') setGmp(gmpRes.value);
      if (dsRes.status === 'fulfilled') setDataset(dsRes.value);
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSyncPrices = async () => {
    setIsSyncingPrices(true);
    setSyncResult(null);
    try {
      const res = await apiRequest<{ updated?: number; failed?: number }>(
        API_PATHS.syncListingPrices,
        { method: 'POST' },
      );
      const msg = `Synced listing prices: ${res.updated ?? 0} updated${res.failed ? `, ${res.failed} failed` : ''}.`;
      setSyncResult(msg);
      showToast(msg, { variant: 'success' });
      void fetchIposAndSummary({ silent: true });
      void loadAll();
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setIsForbidden(true);
      }
      const msg = err instanceof ApiError ? err.message : 'Failed to sync listing prices.';
      setSyncResult(msg);
      showToast(msg, { variant: 'error' });
    } finally {
      setIsSyncingPrices(false);
    }
  };

  const handleExport = async (dsName: string, format: 'csv' | 'json') => {
    const key = `${dsName}:${format}`;
    setDownloadingKey(key);
    try {
      const filename = await downloadAuthenticatedFile(
        `${API_PATHS.datasetExport}?dataset=${encodeURIComponent(dsName)}&format=${format}`,
        `ipo-${dsName}.${format}`,
      );
      showToast(`Downloaded ${filename}`, { variant: 'success' });
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setIsForbidden(true);
      }
      showToast(err instanceof ApiError ? err.message : 'Export failed.', { variant: 'error' });
    } finally {
      setDownloadingKey(null);
    }
  };

  if (isForbidden) {
    return <DataToolsRestricted />;
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[13px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface)] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back</span>
          </button>
          <div>
            <h1 className="text-[20px] font-extrabold tracking-tight text-[var(--text-primary)]">
              Data Sync &amp; Exports
            </h1>
            <p className="text-[12.5px] text-[var(--text-secondary)]">
              Monitor live NSE / ipos.markets / IPO Guru / Groww / GMP feeds, sync exchange prices, and export archived ML
              datasets.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={isLoading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-[12.5px] font-bold text-[var(--text-primary)] hover:border-[var(--accent)]"
        >
          <RefreshCw className={cn('h-3.5 w-3.5', isLoading && 'animate-spin')} />
          <span>Refresh Status</span>
        </button>
      </div>

      {/* Sync Status Cards */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Catalogue Sync Card */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--info-light)] text-[var(--accent)]">
                <Activity className="h-4.5 w-4.5" />
              </div>
              <div>
                <h2 className="text-[15px] font-bold text-[var(--text-primary)]">
                  IPO Catalogue Sync
                </h2>
                <p className="text-[11.5px] text-[var(--text-secondary)]">
                  Auto-refreshes every 15 minutes from NSE, ipos.markets, IPO Guru &amp; Groww
                </p>
              </div>
            </div>
            {catalogue?.isRefreshing && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--info-light)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--accent)]">
                <Loader2 className="h-3 w-3 animate-spin" /> Syncing
              </span>
            )}
          </div>

          <div className="my-3.5 border-t border-[var(--border-subtle)]" />

          {catalogue ? (
            <div className="space-y-3 text-[13px]">
              <div className="grid grid-cols-2 gap-3">
                <StatBox
                  label="Last Success"
                  value={
                    catalogue.lastSuccessAt
                      ? `${formatIstDateTime(catalogue.lastSuccessAt)} IST`
                      : 'Pending'
                  }
                />
                <StatBox label="Rows Updated" value={String(catalogue.updated)} />
              </div>

              {catalogue.sources.length > 0 && (
                <div>
                  <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                    Active Sources ({catalogue.sources.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {catalogue.sources.map((src) => (
                      <span
                        key={src}
                        className="inline-flex items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--success)_30%,transparent)] bg-[var(--success-light)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--success)]"
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        {formatSourceUrlLabel(src)}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {catalogue.errors.length > 0 && (
                <div className="space-y-1 rounded-xl border border-[color-mix(in_srgb,var(--error)_30%,transparent)] bg-[var(--error-light)] p-3 text-[12px] text-[var(--error)]">
                  <div className="flex items-center gap-1.5 font-bold">
                    <AlertCircle className="h-3.5 w-3.5" /> Source Warnings
                  </div>
                  {catalogue.errors.map((err, i) => (
                    <div key={i} className="break-words">
                      {err}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="py-4 text-[13px] text-[var(--text-secondary)]">
              {isLoading ? 'Loading catalogue status...' : 'Catalogue status unavailable.'}
            </div>
          )}
        </section>

        {/* GMP Aggregator Card */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--success-light)] text-[var(--success)]">
                <TrendingUp className="h-4.5 w-4.5" />
              </div>
              <div>
                <h2 className="text-[15px] font-bold text-[var(--text-primary)]">
                  GMP Aggregator
                </h2>
                <p className="text-[11.5px] text-[var(--text-secondary)]">
                  {gmp ? `${gmp.source} • Window ${gmp.windowIst} IST` : 'Grey Market Premium feeds'}
                </p>
              </div>
            </div>
            {gmp?.isRefreshing && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--info-light)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--accent)]">
                <Loader2 className="h-3 w-3 animate-spin" /> Syncing
              </span>
            )}
          </div>

          <div className="my-3.5 border-t border-[var(--border-subtle)]" />

          {gmp ? (
            <div className="space-y-3 text-[13px]">
              <div className="grid grid-cols-3 gap-2.5">
                <StatBox
                  label="Last Fetch"
                  value={gmp.lastFetchedAt ? formatIstDateTime(gmp.lastFetchedAt) : 'Pending'}
                />
                <StatBox
                  label="Requests Today"
                  value={
                    gmp.dailyLimit != null
                      ? `${gmp.requestsUsedToday}/${gmp.dailyLimit}`
                      : String(gmp.requestsUsedToday)
                  }
                />
                <StatBox label="Status" value={gmp.lastStatus ?? (gmp.enabled ? 'Ready' : 'Off')} />
              </div>

              {gmp.sources && gmp.sources.length > 0 && (
                <div>
                  <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                    Feed Breakdown
                  </div>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {gmp.sources.map((src) => (
                      <div
                        key={src.id}
                        className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-2.5 py-1.5 text-[12px]"
                      >
                        <span className="font-bold text-[var(--text-primary)]">{src.id}</span>
                        <span
                          className={cn(
                            'tabular-nums font-semibold',
                            src.lastStatus === 'ok'
                              ? 'text-[var(--success)]'
                              : src.lastStatus === 'rate_limited'
                                ? 'text-[var(--warning)]'
                                : 'text-[var(--error)]',
                          )}
                        >
                          {src.lastStatus ?? '—'} ({src.count})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {gmp.lastError && (
                <div className="rounded-xl border border-[color-mix(in_srgb,var(--error)_30%,transparent)] bg-[var(--error-light)] p-3 text-[12px] text-[var(--error)]">
                  {gmp.lastError}
                </div>
              )}
            </div>
          ) : (
            <div className="py-4 text-[13px] text-[var(--text-secondary)]">
              {isLoading ? 'Loading GMP status...' : 'GMP status unavailable.'}
            </div>
          )}
        </section>
      </div>

      {/* Sync Listing Prices Action */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <div>
          <h2 className="text-[15.5px] font-bold text-[var(--text-primary)]">
            Exchange Listing Price Sync
          </h2>
          <p className="mt-0.5 text-[12.5px] text-[var(--text-secondary)]">
            Trigger an immediate Yahoo Finance / NSE / BSE sync to update listing open prices and
            CMP for listed IPOs.
          </p>
          {syncResult && (
            <p className="mt-2 text-[12.5px] font-semibold text-[var(--primary-fg)]">
              {syncResult}
            </p>
          )}
        </div>

        <button
          type="button"
          disabled={isSyncingPrices}
          onClick={() => void handleSyncPrices()}
          className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl bg-[var(--primary-btn)] px-4 text-[13px] font-bold text-white transition hover:bg-[var(--primary-btn-hover)] disabled:opacity-60"
        >
          <RefreshCw className={cn('h-4 w-4', isSyncingPrices && 'animate-spin')} />
          <span>{isSyncingPrices ? 'Syncing Prices...' : 'Sync Listing Prices'}</span>
        </button>
      </section>

      {/* ML Dataset Archive & Exports */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--sme-bg)] text-[var(--sme-fg)]">
            <Database className="h-4.5 w-4.5" />
          </div>
          <div>
            <h2 className="text-[15.5px] font-bold text-[var(--text-primary)]">
              Archived ML Dataset Exports
            </h2>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Download normalized historical snapshots in CSV or JSON format.
            </p>
          </div>
        </div>

        {dataset ? (
          <>
            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
              <StatBox label="Active IPOs" value={String(dataset.counts.ipos)} />
              <StatBox
                label="Subscription Days"
                value={String(dataset.counts.subscriptionSnapshots)}
              />
              <StatBox label="Price Candles" value={String(dataset.counts.marketPriceSnapshots)} />
              <StatBox label="Financial Rows" value={String(dataset.counts.financialSnapshots)} />
              <StatBox label="Regime Days" value={String(dataset.counts.marketRegimeSnapshots)} />
            </div>

            <div className="mt-4 divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border)]">
              {dataset.datasets.map((ds) => (
                <div
                  key={ds}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
                >
                  <div>
                    <div className="text-[13.5px] font-bold text-[var(--text-primary)]">
                      {DATASET_LABELS[ds] ?? ds}
                    </div>
                    <div className="font-mono text-[11px] text-[var(--text-tertiary)]">
                      dataset={ds}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {(['csv', 'json'] as const).map((fmt) => {
                      const active = downloadingKey === `${ds}:${fmt}`;
                      return (
                        <button
                          key={fmt}
                          type="button"
                          disabled={Boolean(downloadingKey)}
                          onClick={() => void handleExport(ds, fmt)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-1.5 text-[12px] font-bold uppercase text-[var(--text-primary)] transition hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50"
                        >
                          {active ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Download className="h-3.5 w-3.5" />
                          )}
                          <span>{fmt}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className="py-6 text-[13px] text-[var(--text-secondary)]">
            {isLoading ? 'Loading archive summary...' : 'Dataset archive is unavailable.'}
          </div>
        )}
      </section>
    </div>
  );
}

function StatBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-3 py-2.5">
      <div className="text-[10.5px] font-semibold text-[var(--text-secondary)]">{label}</div>
      <div className="tabular-nums mt-0.5 truncate text-[13.5px] font-extrabold text-[var(--text-primary)]">
        {value}
      </div>
    </div>
  );
}
