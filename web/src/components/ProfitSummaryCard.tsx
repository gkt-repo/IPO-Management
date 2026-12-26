import { Clock, TrendingDown, TrendingUp } from 'lucide-react';
import {
  formatInr,
  formatSignedInr,
  getIpoFinancialMetrics,
  panDisplayName,
} from '../lib/formatters';
import type { IpoItem, SavedPan } from '../types/api';

export function ProfitSummaryCard({
  allottedIpos,
  selectedPan,
  totalPanCount,
}: {
  allottedIpos: IpoItem[];
  selectedPan: SavedPan | null;
  totalPanCount: number;
}) {
  const listedIpos = allottedIpos.filter((i) => getIpoFinancialMetrics(i).totalProfit != null);
  const awaitingIpos = allottedIpos.filter((i) => i.listingPrice == null);

  const hasListedPnl = listedIpos.length > 0;
  const totalProfit = listedIpos.reduce(
    (sum, i) => sum + (getIpoFinancialMetrics(i).totalProfit ?? 0),
    0,
  );
  const totalInvested = listedIpos.reduce(
    (sum, i) => sum + (getIpoFinancialMetrics(i).totalInvested ?? 0),
    0,
  );
  const totalValue = listedIpos.reduce(
    (sum, i) => sum + (getIpoFinancialMetrics(i).totalListingValue ?? 0),
    0,
  );
  const listedShares = listedIpos.reduce((sum, i) => sum + (i.allottedQuantity ?? 0), 0);
  const totalShares = allottedIpos.reduce((sum, i) => sum + (i.allottedQuantity ?? 0), 0);
  const awaitingInvested = awaitingIpos.reduce(
    (sum, i) => sum + (getIpoFinancialMetrics(i).totalInvested ?? 0),
    0,
  );
  const awaitingShares = awaitingIpos.reduce((sum, i) => sum + (i.allottedQuantity ?? 0), 0);
  const totalAllottedApplications = allottedIpos.reduce(
    (sum, i) => sum + (i.allottedPanCount > 0 ? i.allottedPanCount : 1),
    0,
  );

  const returnPct = totalInvested > 0 ? (totalProfit / totalInvested) * 100 : null;
  const isPositive = totalProfit >= 0;

  const scopeParts: string[] = [];
  if (selectedPan) {
    scopeParts.push(panDisplayName(selectedPan));
  } else if (totalPanCount > 1) {
    scopeParts.push(
      `${totalAllottedApplications} allotment${totalAllottedApplications === 1 ? '' : 's'}`,
    );
  }
  if (hasListedPnl && awaitingIpos.length > 0) {
    scopeParts.push(
      `${listedShares} share${listedShares === 1 ? '' : 's'} • ${listedIpos.length} listed`,
    );
  } else {
    scopeParts.push(
      `${totalShares} share${totalShares === 1 ? '' : 's'} • ${allottedIpos.length} issue${allottedIpos.length === 1 ? '' : 's'}`,
    );
  }

  const background = !hasListedPnl
    ? 'linear-gradient(135deg, #1e293b 0%, #334155 55%, #475569 100%)'
    : isPositive
      ? 'linear-gradient(135deg, #062c22 0%, #065f46 55%, #059669 100%)'
      : 'linear-gradient(135deg, #450a0a 0%, #7f1d1d 55%, #b91c1c 100%)';

  const shadow = !hasListedPnl
    ? '0 8px 24px rgba(51,65,85,0.24)'
    : isPositive
      ? '0 8px 24px rgba(5,150,105,0.24)'
      : '0 8px 24px rgba(220,38,38,0.24)';

  return (
    <div
      style={{ background, boxShadow: shadow }}
      className="rounded-[18px] p-5 text-white"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/15">
            {!hasListedPnl ? (
              <Clock className="h-4 w-4" />
            ) : isPositive ? (
              <TrendingUp className="h-4 w-4" />
            ) : (
              <TrendingDown className="h-4 w-4" />
            )}
          </span>
          <span className="text-[11px] font-bold tracking-[0.09em]">TOTAL LISTING P&amp;L</span>
        </div>

        {returnPct != null ? (
          <span className="tabular-nums rounded-full border border-white/25 bg-white/18 px-2.5 py-0.5 text-xs font-extrabold">
            {isPositive ? '+' : ''}
            {returnPct.toFixed(1)}%
          </span>
        ) : awaitingIpos.length > 0 ? (
          <span className="rounded-full border border-white/20 bg-white/16 px-2.5 py-0.5 text-[11.5px] font-bold">
            Pending
          </span>
        ) : null}
      </div>

      <div className="mt-3 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="tabular-nums text-[28px] font-extrabold leading-tight tracking-tight sm:text-[32px]">
            {hasListedPnl
              ? formatSignedInr(totalProfit)
              : awaitingIpos.length > 0
                ? 'Awaiting Listing'
                : 'Price Unavailable'}
          </div>
          <p className="mt-1 text-xs font-medium text-white/80">{scopeParts.join(' • ')}</p>
        </div>

        <div className="grid grid-cols-3 divide-x divide-white/18 rounded-xl border border-white/12 bg-black/20 px-2 py-2.5 sm:min-w-[340px]">
          <div className="px-3 text-center">
            <div className="text-[10.5px] font-medium text-white/70">Invested</div>
            <div className="tabular-nums mt-0.5 text-[13.5px] font-bold">
              {hasListedPnl
                ? formatInr(totalInvested)
                : awaitingInvested > 0
                  ? formatInr(awaitingInvested)
                  : '—'}
            </div>
          </div>
          <div className="px-3 text-center">
            <div className="text-[10.5px] font-medium text-white/70">Listed Value</div>
            <div className="tabular-nums mt-0.5 text-[13.5px] font-bold">
              {hasListedPnl
                ? formatInr(totalValue)
                : awaitingIpos.length > 0
                  ? 'Pending'
                  : '—'}
            </div>
          </div>
          <div className="px-3 text-center">
            <div className="text-[10.5px] font-medium text-white/70">Shares</div>
            <div className="tabular-nums mt-0.5 text-[13.5px] font-bold">
              {hasListedPnl ? listedShares : totalShares}
            </div>
          </div>
        </div>
      </div>

      {hasListedPnl && awaitingIpos.length > 0 && (
        <p className="tabular-nums mt-3 text-[11.5px] font-semibold text-white/85">
          +{awaitingIpos.length} awaiting listing
          {awaitingInvested > 0 ? ` • ${formatInr(awaitingInvested)} invested` : ''}
          {awaitingShares > 0 ? ` • ${awaitingShares} sh` : ''}
        </p>
      )}
    </div>
  );
}
