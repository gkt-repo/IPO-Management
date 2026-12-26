import type { AllotmentStatus, IpoItem, IpoLifecycle, PanIpoCheck, SavedPan } from '../types/api';

const IST_OFFSET_MS = 330 * 60_000;

export const INDIAN_PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;

const inr0 = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
  minimumFractionDigits: 0,
});

const inr2 = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
  minimumFractionDigits: 2,
});

const inNum0 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const inNum2 = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatInr(value: number, decimals = 0): string {
  return decimals === 0 ? inr0.format(value) : inr2.format(value);
}

export function formatSignedInr(value: number, decimals = 0): string {
  const prefix = value >= 0 ? '+' : '-';
  return `${prefix}${formatInr(Math.abs(value), decimals)}`;
}

export function formatIssueSize(rupees: number): string {
  if (rupees >= 10_000_000) {
    const crores = rupees / 10_000_000;
    const formatted =
      crores % 1 === 0 ? inNum0.format(Math.round(crores)) : inNum2.format(crores);
    return `₹${formatted} Cr`;
  }
  if (rupees >= 100_000) {
    const lakhs = rupees / 100_000;
    const formatted =
      lakhs % 1 === 0 ? inNum0.format(Math.round(lakhs)) : inNum2.format(lakhs);
    return `₹${formatted} L`;
  }
  return formatInr(rupees);
}

export function formatSubscriptionTimes(times: number): string {
  if (!Number.isFinite(times)) return '0.00x';
  return times >= 100 ? `${times.toFixed(1)}x` : `${times.toFixed(2)}x`;
}

export function formatShareCount(count: number): string {
  return inNum0.format(Math.round(count));
}

function trimTrailingZeros(value: number, maxDecimals: number): string {
  return value.toFixed(maxDecimals).replace(/\.?0+$/, '');
}

export function formatCrores(value: number, compact = false): string {
  const isNeg = value < 0;
  const absVal = Math.abs(value);
  const sign = isNeg ? '-' : '';

  if (compact) {
    if (absVal === 0) return '₹0';
    if (absVal >= 100_000) return `${sign}₹${trimTrailingZeros(absVal / 100_000, 1)}L`;
    if (absVal >= 1_000) return `${sign}₹${trimTrailingZeros(absVal / 1_000, 1)}K`;
    if (absVal >= 100) return `${sign}₹${Math.round(absVal)}`;
    return `${sign}₹${trimTrailingZeros(absVal, absVal < 1 ? 2 : 1)}`;
  }

  const formatted =
    absVal % 1 === 0 ? inNum0.format(Math.round(absVal)) : inNum2.format(absVal);
  return `${sign}₹${formatted} Cr`;
}

export function formatRegistrar(raw?: string | null): string {
  const value = (raw ?? '').trim();
  if (!value) return 'Registrar';
  switch (value.toUpperCase()) {
    case 'KFINTECH':
    case 'KFIN':
    case 'KARVY':
      return 'KFintech';
    case 'MUFG_INTIME':
    case 'MUFG':
    case 'LINKINTIME':
    case 'LINK_INTIME':
      return 'MUFG Intime';
    case 'BIGSHARE':
      return 'Bigshare';
    case 'MAASHITLA':
      return 'Maashitla';
    case 'SKYLINE':
      return 'Skyline';
    case 'CAMEO':
      return 'Cameo';
    case 'PURVA':
      return 'Purva';
    case 'CDSL':
      return 'CDSL';
    case 'NSDL':
      return 'NSDL';
    case 'UNKNOWN':
      return 'Unknown';
    default:
      return value
        .split(/[_\s-]+/)
        .filter(Boolean)
        .map((part) => part[0].toUpperCase() + part.slice(1).toLowerCase())
        .join(' ');
  }
}

export function allotmentStatusLabel(status: AllotmentStatus | string): string {
  switch ((status ?? '').toUpperCase()) {
    case 'ALLOTTED':
      return 'Allotted';
    case 'NOT_ALLOTTED':
      return 'Not Allotted';
    case 'PENDING':
      return 'Pending';
    case 'LOOKUP_FAILED':
      return 'Lookup Failed';
    case 'NOT_SUPPORTED':
      return 'Not Supported';
    case 'NOT_APPLIED':
      return 'Not Applied';
    default:
      return 'Pending';
  }
}

export function panShortLabel(pan: Pick<SavedPan | PanIpoCheck, 'label' | 'panMasked'>): string {
  const lbl = pan.label?.trim();
  return lbl && lbl.length > 0 ? lbl : pan.panMasked;
}

export function panDisplayName(pan: Pick<SavedPan | PanIpoCheck, 'label' | 'panMasked'>): string {
  const lbl = pan.label?.trim();
  return lbl && lbl.length > 0 ? `${lbl} (${pan.panMasked})` : pan.panMasked;
}

export function parseScheduleDate(value?: string | null): Date | null {
  if (!value) return null;
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** UTC-midnight values represent Indian calendar dates in the legacy API. */
export function biddingTime(date: Date | null, hourIst: number): Date | null {
  if (!date) return null;
  const isUtcMidnight =
    date.getUTCHours() === 0 &&
    date.getUTCMinutes() === 0 &&
    date.getUTCSeconds() === 0 &&
    date.getUTCMilliseconds() === 0;
  if (!isUtcMidnight) return date;
  return new Date(date.getTime() + (hourIst * 60 - 330) * 60_000);
}

export function getIpoOpensAt(ipo: IpoItem): Date | null {
  return parseScheduleDate(ipo.biddingOpensAt) ?? biddingTime(parseScheduleDate(ipo.openDate), 10);
}

export function getIpoClosesAt(ipo: IpoItem): Date | null {
  return (
    parseScheduleDate(ipo.biddingClosesAt) ??
    biddingTime(parseScheduleDate(ipo.closeDate), ipo.issueType === 'SME' ? 16 : 17)
  );
}

export function getIpoLifecycleAt(ipo: IpoItem, now = new Date()): IpoLifecycle {
  const opens = getIpoOpensAt(ipo);
  const closes = getIpoClosesAt(ipo);
  const listingDate = parseScheduleDate(ipo.listingDate);
  const nowMs = now.getTime();

  if (opens && closes && closes.getTime() <= opens.getTime()) return 'UNKNOWN';
  if (closes && nowMs >= closes.getTime()) return 'CLOSED';
  if (ipo.listingPrice != null || (listingDate && nowMs >= listingDate.getTime())) {
    return 'CLOSED';
  }
  if (opens && nowMs < opens.getTime()) return 'UPCOMING';
  if (opens && closes && nowMs >= opens.getTime() && nowMs < closes.getTime()) return 'OPEN';
  return 'UNKNOWN';
}

function istDayStartUtcMs(date: Date): number {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  return Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate());
}

export function formatIstDateTime(dateInput: Date | string, includeYear = false): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    ...(includeYear ? { year: 'numeric' } : {}),
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

export function formatLocalDateTime(dateInput: Date | string, includeYear = false): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    ...(includeYear ? { year: 'numeric' } : {}),
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

export function formatDateShort(dateInput: Date | string): string {
  const d = typeof dateInput === 'string' ? parseScheduleDate(dateInput) : dateInput;
  if (!d || Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
  }).format(d);
}

export function formatDateFull(dateInput: Date | string): string {
  const d = typeof dateInput === 'string' ? parseScheduleDate(dateInput) : dateInput;
  if (!d || Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function formatRelativeTime(dateInput: Date | string): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) return '—';
  const diffMs = Date.now() - d.getTime();
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return formatLocalDateTime(d);
}

export function formatBiddingLabel(ipo: IpoItem, now = new Date()): string {
  const lifecycle = getIpoLifecycleAt(ipo, now);
  const date = lifecycle === 'UPCOMING' ? getIpoOpensAt(ipo) : getIpoClosesAt(ipo);
  if (!date) {
    return lifecycle === 'CLOSED' ? 'Bidding closed' : 'Dates unavailable';
  }
  const dayDiff = Math.round((istDayStartUtcMs(date) - istDayStartUtcMs(now)) / 86_400_000);
  const timeStr = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
    .format(date)
    .toUpperCase();

  if (lifecycle === 'CLOSED') {
    return `Closed ${formatDateFull(date)}`;
  }
  const verb = lifecycle === 'UPCOMING' ? 'Opens' : 'Closes';
  if (dayDiff === 0) return `${verb} today, ${timeStr} IST`;
  if (dayDiff === 1) return `${verb} tomorrow, ${timeStr} IST`;
  return `${verb} ${formatIstDateTime(date)} IST`;
}

export function formatUrgencyCue(ipo: IpoItem, now = new Date()): string | null {
  const lifecycle = getIpoLifecycleAt(ipo, now);
  if (lifecycle === 'OPEN') {
    const closes = getIpoClosesAt(ipo);
    if (!closes) return null;
    const dayDiff = Math.round((istDayStartUtcMs(closes) - istDayStartUtcMs(now)) / 86_400_000);
    if (dayDiff === 0) return 'Last day';
    if (dayDiff === 1) return '1d left';
    if (dayDiff > 1 && dayDiff <= 7) return `${dayDiff}d left`;
  }
  if (lifecycle === 'UPCOMING') {
    const opens = getIpoOpensAt(ipo);
    if (!opens) return null;
    const dayDiff = Math.round((istDayStartUtcMs(opens) - istDayStartUtcMs(now)) / 86_400_000);
    if (dayDiff === 0) return 'Today';
    if (dayDiff === 1) return 'Tomorrow';
    if (dayDiff > 1 && dayDiff <= 14) return `In ${dayDiff}d`;
  }
  return null;
}

export function extractUpperPrice(priceBand?: string | null): number | null {
  if (!priceBand) return null;
  const matches = priceBand.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/g);
  if (!matches || matches.length === 0) return null;
  const maxVal = Math.max(...matches.map(Number));
  return Number.isFinite(maxVal) && maxVal > 0 ? maxVal : null;
}

export function getEffectiveIssuePrice(ipo: IpoItem): number | null {
  return ipo.issuePrice ?? extractUpperPrice(ipo.priceBand);
}

export function getEffectiveTotalSubscription(ipo: IpoItem): number | null {
  const sub = ipo.subscription;
  if (!sub) return null;
  if (typeof sub.totalTimes === 'number') return sub.totalTimes;
  const totalCat = sub.categories.find((c) => c.key.toUpperCase() === 'TOTAL');
  return totalCat ? totalCat.times : null;
}

export function getIpoFinancialMetrics(ipo: IpoItem) {
  const issuePrice = getEffectiveIssuePrice(ipo);
  const listingPrice = ipo.listingPrice;
  const qty = ipo.allottedQuantity;
  const minInvestment =
    ipo.lotSize != null && issuePrice != null ? ipo.lotSize * issuePrice : null;
  const gainPerShare =
    listingPrice != null && issuePrice != null ? listingPrice - issuePrice : null;
  const gainPercent =
    gainPerShare != null && issuePrice != null && issuePrice > 0
      ? (gainPerShare / issuePrice) * 100
      : null;
  const totalProfit = gainPerShare != null && qty != null && qty > 0 ? gainPerShare * qty : null;
  const totalInvested = issuePrice != null && qty != null && qty > 0 ? issuePrice * qty : null;
  const totalListingValue =
    listingPrice != null && qty != null && qty > 0 ? listingPrice * qty : null;
  return {
    issuePrice,
    listingPrice,
    minInvestment,
    gainPerShare,
    gainPercent,
    totalProfit,
    totalInvested,
    totalListingValue,
  };
}

export function projectIpoForPan(ipo: IpoItem, panId: string | null): IpoItem {
  if (!panId) return ipo;
  const check = ipo.panChecks.find((c) => c.panId === panId);
  if (!check) {
    return {
      ...ipo,
      status: 'NOT_APPLIED',
      hasApplied: false,
      allottedQuantity: null,
      lastCheckedAt: null,
      diagnosticMessage: null,
      appliedPanCount: 0,
      allottedPanCount: 0,
      panChecks: [],
    };
  }
  const isAllotted = check.status === 'ALLOTTED';
  return {
    ...ipo,
    status: check.status,
    hasApplied: isAllotted || check.hasApplied,
    allottedQuantity: check.allottedQuantity ?? null,
    lastCheckedAt: check.lastCheckedAt ?? null,
    diagnosticMessage: check.diagnosticMessage ?? null,
    appliedPanCount: isAllotted || check.hasApplied ? 1 : 0,
    allottedPanCount: isAllotted ? 1 : 0,
    panChecks: [check],
  };
}

const SKIP_WORDS = new Set([
  'LIMITED',
  'LTD',
  'PRIVATE',
  'PVT',
  'INDIA',
  'INDIAN',
  'OF',
  'AND',
  'THE',
  '&',
  'CO',
  'COMPANY',
  'CORP',
  'CORPORATION',
  'PLC',
  'LLP',
]);

export function companyMonogram(name: string): string {
  const words = name
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0 && !SKIP_WORDS.has(w));
  if (words.length === 0) {
    const clean = name.trim();
    return clean ? clean.slice(0, 2).toUpperCase() : 'IP';
  }
  if (words.length === 1) return words[0].slice(0, 2);
  return `${words[0][0]}${words[1][0]}`;
}

const AVATAR_PALETTE_LIGHT = [
  '#1E3A8A',
  '#0F766E',
  '#4338CA',
  '#0369A1',
  '#1D4ED8',
  '#6D28D9',
  '#047857',
  '#334155',
];

const AVATAR_PALETTE_DARK = [
  '#60A5FA',
  '#2DD4BF',
  '#818CF8',
  '#38BDF8',
  '#93C5FD',
  '#A78BFA',
  '#34D399',
  '#94A3B8',
];

export function companyAvatarColor(seed: string, dark = false): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = ((hash * 31) + seed.charCodeAt(i)) & 0x7fffffff;
  }
  const palette = dark ? AVATAR_PALETTE_DARK : AVATAR_PALETTE_LIGHT;
  return palette[hash % palette.length];
}

export function extractHost(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

export function isValidPanFormat(value: string): boolean {
  return INDIAN_PAN_REGEX.test(value.trim().toUpperCase());
}
