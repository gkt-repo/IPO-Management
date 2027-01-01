import { SubscriptionSnapshot } from './catalogue-parser';
import { istDayKey } from './ipo-lifecycle';

const DAY_MS = 86_400_000;

export type MlDatasetName = 'ipos' | 'subscription' | 'prices' | 'financials' | 'regime' | 'features';
export type MlExportFormat = 'csv' | 'json';

export const ML_DATASETS: readonly MlDatasetName[] = [
  'ipos',
  'subscription',
  'prices',
  'financials',
  'regime',
  'features',
];

export function round2(value: number): number {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

export function istDayDate(date: Date): Date {
  return new Date(`${istDayKey(date)}T00:00:00.000Z`);
}

export function calendarDayDiff(from: Date, to: Date): number {
  return Math.round((istDayDate(to).getTime() - istDayDate(from).getTime()) / DAY_MS);
}

export function computeBiddingDay(
  snapshotDate: Date,
  openDate?: Date | null,
  closeDate?: Date | null,
): number | null {
  if (!openDate || !Number.isFinite(openDate.getTime())) return null;
  const day = calendarDayDiff(openDate, snapshotDate) + 1;
  if (day < 1) return null;
  if (closeDate && Number.isFinite(closeDate.getTime()) && calendarDayDiff(snapshotDate, closeDate) < 0) {
    return null;
  }
  return day;
}

export interface FlattenedSubscription {
  totalTimes: number | null;
  qibTimes: number | null;
  niiTimes: number | null;
  bniiTimes: number | null;
  sniiTimes: number | null;
  retailTimes: number | null;
  employeeTimes: number | null;
  shareholderTimes: number | null;
  totalSharesOffered: number | null;
  totalSharesBid: number | null;
  qibSharesOffered: number | null;
  qibSharesBid: number | null;
  niiSharesOffered: number | null;
  niiSharesBid: number | null;
  bniiSharesOffered: number | null;
  bniiSharesBid: number | null;
  sniiSharesOffered: number | null;
  sniiSharesBid: number | null;
  retailSharesOffered: number | null;
  retailSharesBid: number | null;
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function flattenSubscriptionCategories(snapshot: SubscriptionSnapshot): FlattenedSubscription {
  const byKey = new Map(snapshot.categories.map((c) => [c.key, c]));
  const total = byKey.get('TOTAL');
  const qib = byKey.get('QIB');
  const nii = byKey.get('NII');
  const bnii = byKey.get('BNII');
  const snii = byKey.get('SNII');
  const retail = byKey.get('RETAIL');
  const employee = byKey.get('EMPLOYEE');
  const shareholder = byKey.get('SHAREHOLDER');

  return {
    totalTimes: finiteOrNull(snapshot.totalTimes) ?? finiteOrNull(total?.times),
    qibTimes: finiteOrNull(qib?.times),
    niiTimes: finiteOrNull(nii?.times),
    bniiTimes: finiteOrNull(bnii?.times),
    sniiTimes: finiteOrNull(snii?.times),
    retailTimes: finiteOrNull(retail?.times),
    employeeTimes: finiteOrNull(employee?.times),
    shareholderTimes: finiteOrNull(shareholder?.times),
    totalSharesOffered: finiteOrNull(total?.sharesOffered),
    totalSharesBid: finiteOrNull(total?.sharesBid),
    qibSharesOffered: finiteOrNull(qib?.sharesOffered),
    qibSharesBid: finiteOrNull(qib?.sharesBid),
    niiSharesOffered: finiteOrNull(nii?.sharesOffered),
    niiSharesBid: finiteOrNull(nii?.sharesBid),
    bniiSharesOffered: finiteOrNull(bnii?.sharesOffered),
    bniiSharesBid: finiteOrNull(bnii?.sharesBid),
    sniiSharesOffered: finiteOrNull(snii?.sharesOffered),
    sniiSharesBid: finiteOrNull(snii?.sharesBid),
    retailSharesOffered: finiteOrNull(retail?.sharesOffered),
    retailSharesBid: finiteOrNull(retail?.sharesBid),
  };
}

export function parsePriceBandBounds(
  priceBand?: string | null,
  issuePrice?: number | null,
): { low: number | null; high: number | null } {
  const fallback = typeof issuePrice === 'number' && Number.isFinite(issuePrice) && issuePrice > 0
    ? issuePrice
    : null;
  if (!priceBand) {
    return { low: fallback, high: fallback };
  }
  const matches = priceBand.replace(/,/g, '').match(/\d+(?:\.\d+)?/g);
  if (!matches || matches.length === 0) {
    return { low: fallback, high: fallback };
  }
  const nums = matches
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
  if (nums.length === 0) {
    return { low: fallback, high: fallback };
  }
  return { low: nums[0], high: nums[nums.length - 1] };
}

export function formatDateOnly(date?: Date | null): string | null {
  if (!date || !Number.isFinite(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text: string;
  if (value instanceof Date) {
    const isUtcMidnight =
      value.getUTCHours() === 0 &&
      value.getUTCMinutes() === 0 &&
      value.getUTCSeconds() === 0 &&
      value.getUTCMilliseconds() === 0;
    text = isUtcMidnight ? value.toISOString().slice(0, 10) : value.toISOString();
  } else if (typeof value === 'object') {
    text = JSON.stringify(value);
  } else {
    text = String(value);
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function toCsv(rows: Record<string, unknown>[], columns: readonly string[]): string {
  const lines = [columns.join(',')];
  for (const row of rows) {
    lines.push(columns.map((col) => csvCell(row[col])).join(','));
  }
  return `${lines.join('\n')}\n`;
}

export interface FeatureIpoInput {
  id: string;
  externalId: string | null;
  name: string;
  slug: string;
  symbol: string | null;
  issueType: string;
  registrar: string;
  openDate: Date | null;
  closeDate: Date | null;
  allotmentDate: Date | null;
  listingDate: Date | null;
  priceBand: string | null;
  issuePrice: number | null;
  lotSize: number | null;
  issueSize: number | null;
  listingPrice: number | null;
  currentPrice: number | null;
  metadata?: unknown;
}

export interface FeatureSubInput {
  snapshotDate: Date;
  biddingDay: number | null;
  source: string;
  isFinal: boolean;
  totalTimes: number | null;
  qibTimes: number | null;
  niiTimes: number | null;
  bniiTimes: number | null;
  sniiTimes: number | null;
  retailTimes: number | null;
  employeeTimes: number | null;
  shareholderTimes: number | null;
  totalSharesOffered: number | null;
  totalSharesBid: number | null;
  qibSharesBid?: number | null;
  niiSharesBid?: number | null;
  bniiSharesBid?: number | null;
  sniiSharesBid?: number | null;
  retailSharesBid?: number | null;
  categories?: unknown;
}

export interface RegimePoint {
  tradeDate: Date;
  close: number;
}

export interface MarketRegimeSeries {
  nifty50: RegimePoint[];
  indiaVix: RegimePoint[];
}

export interface FeaturePriceInput {
  tradeDate: Date;
  daysSinceListing: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number | null;
}

export interface FeatureFinancialInput {
  fiscalYear: string;
  revenueCr: number | null;
  profitCr: number | null;
  totalAssetsCr: number | null;
}

export const FEATURE_COLUMNS: readonly string[] = [
  'ipoId',
  'name',
  'symbol',
  'issueType',
  'registrar',
  'openDate',
  'closeDate',
  'allotmentDate',
  'listingDate',
  'openMonth',
  'issueDurationDays',
  'daysCloseToList',
  'priceBandLow',
  'priceBandHigh',
  'priceBandWidthPct',
  'issuePrice',
  'lotSize',
  'minInvestment',
  'issueSizeCr',
  'finLatestYear',
  'finRevenueCr',
  'finProfitCr',
  'finTotalAssetsCr',
  'finPrevRevenueCr',
  'finPrevProfitCr',
  'finPrevTotalAssetsCr',
  'finRevenueGrowthPct',
  'finProfitGrowthPct',
  'finAssetGrowthPct',
  'finProfitMarginPct',
  'finReturnOnAssetsPct',
  'subDay1Total',
  'subDay1Qib',
  'subDay1Nii',
  'subDay1Retail',
  'subDay2Total',
  'subDay2Qib',
  'subDay2Nii',
  'subDay2Retail',
  'subDay3Total',
  'subDay3Qib',
  'subDay3Nii',
  'subDay3Retail',
  'subDay3SurgeRatio',
  'subQibDay3SurgeRatio',
  'subClose3pmCapturedAt',
  'subClose3pmSource',
  'subClose3pmTotal',
  'subClose3pmQib',
  'subClose3pmNii',
  'subClose3pmRetail',
  'subFinalTotal',
  'subFinalQib',
  'subFinalNii',
  'subFinalBnii',
  'subFinalSnii',
  'subFinalRetail',
  'subFinalEmployee',
  'subFinalShareholder',
  'subFinalSharesOffered',
  'subFinalSharesBid',
  'subFinalQibSharesBid',
  'subFinalNiiSharesBid',
  'subFinalBniiSharesBid',
  'subFinalSniiSharesBid',
  'subFinalRetailSharesBid',
  'subFinalQibApps',
  'subFinalNiiApps',
  'subFinalRetailApps',
  'subFinalTotalApps',
  'subFinalBidValueCr',
  'subQibToRetailRatio',
  'subQibShareOfDemand',
  'subNiiShareOfDemand',
  'subRetailShareOfDemand',
  'subFinalSource',
  'subIsFinal',
  'subSnapshotDays',
  'mkt_niftyCloseAtClose',
  'mkt_nifty5dRetPct',
  'mkt_nifty20dRetPct',
  'mkt_vixAtClose',
  'peer_prev5Count',
  'peer_prev5AvgListingGainPct',
  'peer_prev5PosRate',
  'target_listingOpen',
  'target_listingHigh',
  'target_listingLow',
  'target_listingClose',
  'target_listingVolume',
  'target_listingOpenGainPct',
  'target_listingCloseGainPct',
  'target_listingDayIntradayPct',
  'target_isPositiveListing',
  'target_closeD7GainPct',
  'target_closeD30GainPct',
  'target_closeD90GainPct',
  'target_currentPrice',
  'target_currentGainPct',
];

function gainPct(price: number | null | undefined, issuePrice: number | null): number | null {
  if (price == null || !Number.isFinite(price) || issuePrice == null || !Number.isFinite(issuePrice) || issuePrice <= 0) {
    return null;
  }
  return round2(((price - issuePrice) / issuePrice) * 100);
}

function findCloseNearDay(prices: FeaturePriceInput[], targetDay: number): number | null {
  const candidate = prices.find(
    (p) =>
      p.daysSinceListing != null &&
      p.daysSinceListing >= targetDay &&
      p.daysSinceListing <= targetDay + 10 &&
      p.close != null,
  );
  return candidate?.close ?? null;
}

function safeRatio(numerator: number | null | undefined, denominator: number | null | undefined): number | null {
  if (
    numerator == null || !Number.isFinite(numerator) ||
    denominator == null || !Number.isFinite(denominator) ||
    denominator <= 0
  ) {
    return null;
  }
  return round2(numerator / denominator);
}

function growthPct(current: number | null | undefined, previous: number | null | undefined): number | null {
  if (
    current == null || !Number.isFinite(current) ||
    previous == null || !Number.isFinite(previous) ||
    previous <= 0
  ) {
    return null;
  }
  return round2(((current - previous) / previous) * 100);
}

function findRegimeAtOrBefore(series: RegimePoint[], cutoffDate: Date | null): { idx: number; point: RegimePoint } | null {
  if (!cutoffDate || !series.length) return null;
  const cutoffMs = istDayDate(cutoffDate).getTime();
  let bestIdx = -1;
  for (let i = 0; i < series.length; i++) {
    if (series[i].tradeDate.getTime() <= cutoffMs) {
      bestIdx = i;
    } else {
      break;
    }
  }
  return bestIdx >= 0 ? { idx: bestIdx, point: series[bestIdx] } : null;
}

export function buildFeatureRow(
  ipo: FeatureIpoInput,
  subscriptions: FeatureSubInput[],
  prices: FeaturePriceInput[],
  financials: FeatureFinancialInput[],
  regime?: MarketRegimeSeries,
): Record<string, unknown> {
  const bounds = parsePriceBandBounds(ipo.priceBand, ipo.issuePrice);
  const issuePrice = ipo.issuePrice ?? bounds.high;
  const openMonth = ipo.openDate ? istDayDate(ipo.openDate).getUTCMonth() + 1 : null;
  const issueDurationDays =
    ipo.openDate && ipo.closeDate ? calendarDayDiff(ipo.openDate, ipo.closeDate) + 1 : null;
  const daysCloseToList =
    ipo.closeDate && ipo.listingDate ? calendarDayDiff(ipo.closeDate, ipo.listingDate) : null;
  const priceBandWidthPct = growthPct(bounds.high, bounds.low);
  const minInvestment =
    issuePrice != null && ipo.lotSize != null ? round2(issuePrice * ipo.lotSize) : null;
  const issueSizeCr = ipo.issueSize != null ? round2(ipo.issueSize / 1e7) : null;

  const sortedFin = [...financials].sort((a, b) => Number(a.fiscalYear) - Number(b.fiscalYear));
  const latestFin = sortedFin.length ? sortedFin[sortedFin.length - 1] : undefined;
  const prevFin = sortedFin.length >= 2 ? sortedFin[sortedFin.length - 2] : undefined;
  const finRevenueGrowthPct = growthPct(latestFin?.revenueCr, prevFin?.revenueCr);
  const finProfitGrowthPct = growthPct(latestFin?.profitCr, prevFin?.profitCr);
  const finAssetGrowthPct = growthPct(latestFin?.totalAssetsCr, prevFin?.totalAssetsCr);
  const finProfitMarginPct =
    latestFin?.profitCr != null && latestFin?.revenueCr != null && latestFin.revenueCr > 0
      ? round2((latestFin.profitCr / latestFin.revenueCr) * 100)
      : null;
  const finReturnOnAssetsPct =
    latestFin?.profitCr != null && latestFin?.totalAssetsCr != null && latestFin.totalAssetsCr > 0
      ? round2((latestFin.profitCr / latestFin.totalAssetsCr) * 100)
      : null;

  const sortedSubs = [...subscriptions].sort(
    (a, b) => a.snapshotDate.getTime() - b.snapshotDate.getTime(),
  );
  const daySub = (day: number) => sortedSubs.find((s) => s.biddingDay === day);
  const d1 = daySub(1);
  const d2 = daySub(2);
  const d3 = daySub(3);
  const finalSub = [...sortedSubs].reverse().find((s) => s.isFinal) ?? sortedSubs[sortedSubs.length - 1];
  const subFinalBidValueCr =
    finalSub?.totalSharesBid != null && issuePrice != null && issuePrice > 0
      ? round2((finalSub.totalSharesBid * issuePrice) / 1e7)
      : null;

  const metaObj = ipo.metadata && typeof ipo.metadata === 'object' && !Array.isArray(ipo.metadata)
    ? (ipo.metadata as Record<string, any>)
    : undefined;
  const sub3pm = metaObj?.subscriptionAt3pm && typeof metaObj.subscriptionAt3pm === 'object'
    ? (metaObj.subscriptionAt3pm as Record<string, any>)
    : undefined;
  const sub3pmCats = Array.isArray(sub3pm?.categories)
    ? (sub3pm.categories as Array<{ key?: string; times?: unknown }>)
    : [];
  const sub3pmCatTimes = (key: string): number | null => {
    const match = sub3pmCats.find((c) => typeof c?.key === 'string' && c.key.toUpperCase() === key);
    return finiteOrNull(match?.times);
  };

  const finalCats = Array.isArray(finalSub?.categories)
    ? (finalSub.categories as Array<{ key?: string; applications?: unknown }>)
    : [];
  const demandMeta = metaObj?.subscriptionDemand && typeof metaObj.subscriptionDemand === 'object'
    ? (metaObj.subscriptionDemand as Record<string, any>)
    : undefined;
  const demandCats = demandMeta?.categories && typeof demandMeta.categories === 'object'
    ? (demandMeta.categories as Record<string, { applications?: unknown } | undefined>)
    : {};
  const catApps = (key: 'QIB' | 'NII' | 'RETAIL' | 'TOTAL'): number | null => {
    const fromCat = finalCats.find((c) => typeof c?.key === 'string' && c.key.toUpperCase() === key);
    const fromCatVal = finiteOrNull(fromCat?.applications);
    if (fromCatVal !== null) return fromCatVal;
    if (key === 'TOTAL') return finiteOrNull(demandMeta?.totalApplications);
    return finiteOrNull(demandCats[key]?.applications);
  };

  // Strictly as-of closeDate so apply/no-apply listing-gain models have zero future leakage.
  const niftySeries = regime?.nifty50 ?? [];
  const vixSeries = regime?.indiaVix ?? [];
  const niftyHit = findRegimeAtOrBefore(niftySeries, ipo.closeDate);
  const nifty5dRef = niftyHit && niftyHit.idx >= 5 ? niftySeries[niftyHit.idx - 5] : null;
  const nifty20dRef = niftyHit && niftyHit.idx >= 20 ? niftySeries[niftyHit.idx - 20] : null;
  const vixHit = findRegimeAtOrBefore(vixSeries, ipo.closeDate);

  const sortedPrices = [...prices].sort((a, b) => a.tradeDate.getTime() - b.tradeDate.getTime());
  const listingCandle = sortedPrices.find((p) => p.daysSinceListing === 0) ?? sortedPrices[0];
  const listingOpen = listingCandle?.open ?? ipo.listingPrice;
  const listingClose = listingCandle?.close ?? null;
  const target_listingOpenGainPct = gainPct(listingOpen, issuePrice);
  const target_listingCloseGainPct = gainPct(listingClose, issuePrice);
  const target_listingDayIntradayPct = gainPct(listingClose, listingOpen);
  const target_isPositiveListing =
    listingOpen != null && issuePrice != null && issuePrice > 0
      ? (listingOpen > issuePrice ? 1 : 0)
      : null;

  return {
    ipoId: ipo.id,
    name: ipo.name,
    symbol: ipo.symbol,
    issueType: ipo.issueType,
    registrar: ipo.registrar,
    openDate: formatDateOnly(ipo.openDate),
    closeDate: formatDateOnly(ipo.closeDate),
    allotmentDate: formatDateOnly(ipo.allotmentDate),
    listingDate: formatDateOnly(ipo.listingDate),
    openMonth,
    issueDurationDays,
    daysCloseToList,
    priceBandLow: bounds.low,
    priceBandHigh: bounds.high,
    priceBandWidthPct,
    issuePrice,
    lotSize: ipo.lotSize,
    minInvestment,
    issueSizeCr,
    finLatestYear: latestFin?.fiscalYear ?? null,
    finRevenueCr: latestFin?.revenueCr ?? null,
    finProfitCr: latestFin?.profitCr ?? null,
    finTotalAssetsCr: latestFin?.totalAssetsCr ?? null,
    finPrevRevenueCr: prevFin?.revenueCr ?? null,
    finPrevProfitCr: prevFin?.profitCr ?? null,
    finPrevTotalAssetsCr: prevFin?.totalAssetsCr ?? null,
    finRevenueGrowthPct,
    finProfitGrowthPct,
    finAssetGrowthPct,
    finProfitMarginPct,
    finReturnOnAssetsPct,
    subDay1Total: d1?.totalTimes ?? null,
    subDay1Qib: d1?.qibTimes ?? null,
    subDay1Nii: d1?.niiTimes ?? null,
    subDay1Retail: d1?.retailTimes ?? null,
    subDay2Total: d2?.totalTimes ?? null,
    subDay2Qib: d2?.qibTimes ?? null,
    subDay2Nii: d2?.niiTimes ?? null,
    subDay2Retail: d2?.retailTimes ?? null,
    subDay3Total: d3?.totalTimes ?? null,
    subDay3Qib: d3?.qibTimes ?? null,
    subDay3Nii: d3?.niiTimes ?? null,
    subDay3Retail: d3?.retailTimes ?? null,
    subDay3SurgeRatio: safeRatio(d3?.totalTimes, d2?.totalTimes),
    subQibDay3SurgeRatio: safeRatio(d3?.qibTimes, d2?.qibTimes),
    subClose3pmCapturedAt: typeof sub3pm?.capturedAt === 'string' ? sub3pm.capturedAt : null,
    subClose3pmSource: typeof sub3pm?.source === 'string' ? sub3pm.source : null,
    subClose3pmTotal: finiteOrNull(sub3pm?.totalTimes) ?? sub3pmCatTimes('TOTAL'),
    subClose3pmQib: sub3pmCatTimes('QIB'),
    subClose3pmNii: sub3pmCatTimes('NII'),
    subClose3pmRetail: sub3pmCatTimes('RETAIL'),
    subFinalTotal: finalSub?.totalTimes ?? null,
    subFinalQib: finalSub?.qibTimes ?? null,
    subFinalNii: finalSub?.niiTimes ?? null,
    subFinalBnii: finalSub?.bniiTimes ?? null,
    subFinalSnii: finalSub?.sniiTimes ?? null,
    subFinalRetail: finalSub?.retailTimes ?? null,
    subFinalEmployee: finalSub?.employeeTimes ?? null,
    subFinalShareholder: finalSub?.shareholderTimes ?? null,
    subFinalSharesOffered: finalSub?.totalSharesOffered ?? null,
    subFinalSharesBid: finalSub?.totalSharesBid ?? null,
    subFinalQibSharesBid: finalSub?.qibSharesBid ?? null,
    subFinalNiiSharesBid: finalSub?.niiSharesBid ?? null,
    subFinalBniiSharesBid: finalSub?.bniiSharesBid ?? null,
    subFinalSniiSharesBid: finalSub?.sniiSharesBid ?? null,
    subFinalRetailSharesBid: finalSub?.retailSharesBid ?? null,
    subFinalQibApps: catApps('QIB'),
    subFinalNiiApps: catApps('NII'),
    subFinalRetailApps: catApps('RETAIL'),
    subFinalTotalApps: catApps('TOTAL'),
    subFinalBidValueCr,
    subQibToRetailRatio: safeRatio(finalSub?.qibTimes, finalSub?.retailTimes),
    subQibShareOfDemand: safeRatio(finalSub?.qibSharesBid, finalSub?.totalSharesBid),
    subNiiShareOfDemand: safeRatio(finalSub?.niiSharesBid, finalSub?.totalSharesBid),
    subRetailShareOfDemand: safeRatio(finalSub?.retailSharesBid, finalSub?.totalSharesBid),
    subFinalSource: finalSub?.source ?? null,
    subIsFinal: finalSub?.isFinal ?? null,
    subSnapshotDays: sortedSubs.length,
    mkt_niftyCloseAtClose: niftyHit ? round2(niftyHit.point.close) : null,
    mkt_nifty5dRetPct: niftyHit && nifty5dRef ? growthPct(niftyHit.point.close, nifty5dRef.close) : null,
    mkt_nifty20dRetPct: niftyHit && nifty20dRef ? growthPct(niftyHit.point.close, nifty20dRef.close) : null,
    mkt_vixAtClose: vixHit ? round2(vixHit.point.close) : null,
    peer_prev5Count: 0,
    peer_prev5AvgListingGainPct: null,
    peer_prev5PosRate: null,
    target_listingOpen: listingOpen ?? null,
    target_listingHigh: listingCandle?.high ?? null,
    target_listingLow: listingCandle?.low ?? null,
    target_listingClose: listingClose,
    target_listingVolume: listingCandle?.volume ?? null,
    target_listingOpenGainPct,
    target_listingCloseGainPct,
    target_listingDayIntradayPct,
    target_isPositiveListing,
    target_closeD7GainPct: gainPct(findCloseNearDay(sortedPrices, 7), issuePrice),
    target_closeD30GainPct: gainPct(findCloseNearDay(sortedPrices, 30), issuePrice),
    target_closeD90GainPct: gainPct(findCloseNearDay(sortedPrices, 90), issuePrice),
    target_currentPrice: ipo.currentPrice,
    target_currentGainPct: gainPct(ipo.currentPrice, issuePrice),
  };
}

/**
 * Adds leak-free peer momentum using up to the 5 most recent IPOs whose
 * listingDate is strictly before each row's closeDate.
 */
export function attachPeerListingMomentum(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  const peers = rows
    .filter((r) => typeof r.listingDate === 'string' && typeof r.target_listingOpenGainPct === 'number')
    .map((r) => ({
      ipoId: r.ipoId,
      listingDate: r.listingDate as string,
      gain: r.target_listingOpenGainPct as number,
    }))
    .sort((a, b) => a.listingDate.localeCompare(b.listingDate));

  return rows.map((row) => {
    const closeDate = typeof row.closeDate === 'string' ? row.closeDate : null;
    if (!closeDate) {
      return {
        ...row,
        peer_prev5Count: 0,
        peer_prev5AvgListingGainPct: null,
        peer_prev5PosRate: null,
      };
    }
    const eligible = peers.filter((p) => p.ipoId !== row.ipoId && p.listingDate < closeDate);
    const recent = eligible.slice(-5);
    if (!recent.length) {
      return {
        ...row,
        peer_prev5Count: 0,
        peer_prev5AvgListingGainPct: null,
        peer_prev5PosRate: null,
      };
    }
    const avgGain = round2(recent.reduce((sum, p) => sum + p.gain, 0) / recent.length);
    const posRate = round2(recent.filter((p) => p.gain > 0).length / recent.length);
    return {
      ...row,
      peer_prev5Count: recent.length,
      peer_prev5AvgListingGainPct: avgGain,
      peer_prev5PosRate: posRate,
    };
  });
}
