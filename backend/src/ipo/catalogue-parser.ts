import { IssueType } from '@prisma/client';

export type SubscriptionCategoryKey =
  | 'QIB'
  | 'NII'
  | 'BNII'
  | 'SNII'
  | 'RETAIL'
  | 'EMPLOYEE'
  | 'SHAREHOLDER'
  | 'OTHER'
  | 'TOTAL';

export interface SubscriptionCategory {
  key: SubscriptionCategoryKey;
  label: string;
  times: number;
  sharesOffered?: number;
  sharesBid?: number;
}

export interface SubscriptionSnapshot {
  source: 'NSE' | 'GROWW';
  totalTimes: number | null;
  categories: SubscriptionCategory[];
  updatedAt: string | null;
  checkedAt: string;
  final?: boolean;
}

export type FinancialMetricKey = 'revenue' | 'profit' | 'totalAssets';

export interface YearlyFinancial {
  year: string;
  revenue: number | null;
  profit: number | null;
  totalAssets: number | null;
}

export interface CompanyFinancials {
  source: 'GROWW';
  unit: 'CR';
  years: YearlyFinancial[];
  checkedAt: string;
}

export interface CatalogueIssue {
  name: string;
  exchangeSymbol: string;
  issueType: IssueType;
  openDate: Date;
  closeDate: Date;
  listingDate?: Date;
  allotmentDate?: Date;
  priceBand?: string;
  issuePrice?: number;
  lotSize?: number;
  issueSize?: number;
  registrar?: string;
  officialVerificationUrl?: string;
  searchId?: string;
  source: string;
  exchangeVerified?: boolean;
  detailsCheckedAt?: string;
  issueSizeChecked?: boolean;
  financialsChecked?: boolean;
  subscription?: SubscriptionSnapshot;
  financials?: CompanyFinancials;
}

const REGISTRAR_ISSUE_SUFFIX = /\s*-\s*(?:(?:sme|invit|reit)\s+)?ipo(?:\s*[-/\s]\s*(?:19|20)\d{2})?\s*$/i;

export function cleanRegistrarIssueName(name: string): string {
  return name.trim().replace(REGISTRAR_ISSUE_SUFFIX, '').trim();
}

export function companyKey(name: string): string {
  return cleanRegistrarIssueName(name).toLowerCase().replace(/&/g, 'and')
    .replace(/\b(limited|ltd|private|pvt|sme|ipo)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export function calendarDate(value: unknown): Date | undefined {
  if (typeof value !== 'string') return undefined;
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00)?$/.exec(value.trim());
  const text = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(value.trim());
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const year = iso ? +iso[1] : text ? +text[3] : 0;
  const month = iso ? +iso[2] - 1 : text ? months.indexOf(text[2].toUpperCase()) : -1;
  const day = iso ? +iso[3] : text ? +text[1] : 0;
  if (year < 2000 || month < 0 || month > 11 || day < 1) return undefined;
  const date = new Date(Date.UTC(year, month, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month && date.getUTCDate() === day ? date : undefined;
}

function timestampDate(value: unknown): Date | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 946684800000) return undefined;
  // Feed timestamps are instants. Store their India calendar day, then apply
  // the shared exchange bidding cutoff, not a broker-specific pre-apply state.
  return calendarDate(new Date(value + 330 * 60_000).toISOString().slice(0, 10));
}

function positive(value: unknown): number | undefined {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim()) : NaN;
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function priceBand(min: unknown, max: unknown): string | undefined {
  const low = positive(min), high = positive(max);
  return low && high && high >= low ? `₹${low} - ₹${high}` : undefined;
}

export function registrarFromUrl(value: unknown): { registrar?: string; officialVerificationUrl?: string } {
  if (typeof value !== 'string') return {};
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return {};
    const hosts: Record<string, string> = {
      'ipostatus.kfintech.com': 'KFINTECH', 'ris.kfintech.com': 'KFINTECH',
      'in.mpms.mufg.com': 'MUFG_INTIME', 'linkintime.co.in': 'MUFG_INTIME',
      'ipo.bigshareonline.com': 'BIGSHARE', 'www.bigshareonline.com': 'BIGSHARE',
      'maashitla.com': 'MAASHITLA', 'www.skylinerta.com': 'SKYLINE',
      'www.masserv.com': 'MAS_SERVICES', 'www.purvashare.com': 'PURVA',
      'www.integratedregistry.in': 'INTEGRATED', 'www.cameoindia.com': 'CAMEO',
    };
    const registrar = hosts[url.hostname];
    return registrar ? { registrar, officialVerificationUrl: value } : {};
  } catch { return {}; }
}

export function parseNse(payload: unknown, source: string): CatalogueIssue[] {
  if (!Array.isArray(payload)) throw new Error('NSE catalogue must be an array');
  return payload.flatMap((row) => {
    const board = String(row.series ?? row.securityType ?? '').toUpperCase();
    if (!['EQ', 'BE', 'EQUITY', 'SME', 'SM', 'ST', 'INVIT'].includes(board)) return []; // Exclude debt, rights, REITs, etc.
    const name = row.companyName ?? row.company;
    const symbol = row.symbol;
    const openDate = calendarDate(row.issueStartDate ?? row.ipoStartDate);
    const closeDate = calendarDate(row.issueEndDate ?? row.ipoEndDate);
    if (typeof name !== 'string' || typeof symbol !== 'string' || !openDate || !closeDate || closeDate < openDate) return [];
    const band = row.priceRange ?? row.priceBand ?? row.issuePrice;
    return [{
      name: name.trim(), exchangeSymbol: symbol, issueType: ['SME', 'SM', 'ST'].includes(board) ? IssueType.SME : IssueType.MAINBOARD,
      openDate, closeDate, listingDate: calendarDate(row.listingDate),
      priceBand: typeof band === 'string' && /\d/.test(band) ? band.trim().replace(/Rs\.?\s*/g, '₹').replace(/\s+to\s+/gi, ' - ') : undefined,
      issuePrice: positive(row.issuePrice), lotSize: positive(row.lotSize), source, exchangeVerified: true,
    }];
  });
}

export function nextPageProps(html: string): any {
  const match = /<script\b(?=[^>]*\bid=["']__NEXT_DATA__["'])[^>]*>([\s\S]*?)<\/script>/i.exec(html);
  if (!match) throw new Error('Catalogue page is missing structured data');
  const props = JSON.parse(match[1])?.props?.pageProps;
  if (!props || typeof props !== 'object') throw new Error('Catalogue page props are invalid');
  return props;
}

export function parseGroww(html: string, source: string): CatalogueIssue[] {
  const props = nextPageProps(html);
  if (![props.openDataList, props.closedDataList, props.upcomingDataList].some(Array.isArray)) {
    throw new Error('Catalogue page has no IPO lists');
  }
  return [props.closedDataList, props.upcomingDataList, props.openDataList].flatMap((rows) =>
    (Array.isArray(rows) ? rows : []).flatMap((row) => {
      const openDate = calendarDate(row.openingDate) ?? timestampDate(row.bidStartTimestamp);
      const closeDate = calendarDate(row.closingDate) ?? timestampDate(row.bidEndTimestamp);
      if (typeof row.companyName !== 'string' || typeof row.symbol !== 'string' || typeof row.isSme !== 'boolean' || !openDate || !closeDate || closeDate < openDate) return [];
      const category = row.categories?.find((c) => c.category === 'IND') ?? row.categories?.[0];
      return [{
        name: row.companyName, exchangeSymbol: row.symbol, issueType: row.isSme ? IssueType.SME : IssueType.MAINBOARD,
        openDate, closeDate, listingDate: timestampDate(row.listingTimestamp), allotmentDate: calendarDate(row.allotmentDate),
        issuePrice: positive(row.issuePrice), priceBand: priceBand(category?.minPrice, category?.maxPrice),
        lotSize: positive(category?.lotSize), searchId: typeof row.searchId === 'string' ? row.searchId : undefined,
        ...registrarFromUrl(row.rtaLink), source,
      }];
    }),
  );
}

function nonNegative(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : undefined;
  }
  if (typeof value === 'string') {
    const cleaned = value.trim().replace(/,/g, '');
    if (!cleaned) return undefined;
    const n = Number(cleaned);
    return Number.isFinite(n) && n >= 0 ? n : undefined;
  }
  return undefined;
}

function parseIstTimestamp(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  // Already ISO with timezone
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(trimmed)) {
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
  }
  // Groww naive IST timestamp e.g. "2026-12-21T16:56:28"
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(trimmed)) {
    const parsed = Date.parse(`${trimmed}+05:30`);
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
  }
  // NSE label e.g. "Updated as on 21-Dec-2026 19:00:00"
  const nse = /(\d{1,2})-([A-Za-z]{3})-(\d{4})\s+(\d{2}):(\d{2}):(\d{2})/.exec(trimmed);
  if (nse) {
    const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    const monthIdx = months.indexOf(nse[2].toUpperCase());
    if (monthIdx >= 0) {
      const mm = String(monthIdx + 1).padStart(2, '0');
      const dd = nse[1].padStart(2, '0');
      const parsed = Date.parse(`${nse[3]}-${mm}-${dd}T${nse[4]}:${nse[5]}:${nse[6]}+05:30`);
      return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
    }
  }
  return null;
}

const SUBSCRIPTION_ORDER: Record<SubscriptionCategoryKey, number> = {
  QIB: 1,
  NII: 2,
  BNII: 3,
  SNII: 4,
  RETAIL: 5,
  EMPLOYEE: 6,
  SHAREHOLDER: 7,
  OTHER: 8,
  TOTAL: 9,
};

function sortSubscriptionCategories(categories: SubscriptionCategory[]): SubscriptionCategory[] {
  return categories.sort((a, b) => SUBSCRIPTION_ORDER[a.key] - SUBSCRIPTION_ORDER[b.key]);
}

function mapNseSubscriptionCategory(srNo: string, label: string): { key: SubscriptionCategoryKey; label: string } | null {
  const sr = srNo.trim();
  const text = label.trim().toLowerCase();
  if (!text || text === 'category' || sr.toLowerCase() === 'sr.no.') return null;
  // Skip sub-breakdowns like 1(a), 1 (a), 2.1(b), 3(a), 4(b)
  if (sr.includes('(')) return null;

  if (text === 'total') return { key: 'TOTAL', label: 'Total' };
  if (sr === '1' || text.includes('qualified institutional')) return { key: 'QIB', label: 'QIB' };
  if (sr === '2.1' || text.includes('more than ten lakh')) return { key: 'BNII', label: 'bNII (>₹10L)' };
  if (sr === '2.2' || (text.includes('two lakh') && text.includes('ten lakh'))) return { key: 'SNII', label: 'sNII (₹2L–₹10L)' };
  if (sr === '2' || text.includes('non institutional')) return { key: 'NII', label: 'NII' };
  if (sr === '3' || text.includes('retail individual')) return { key: 'RETAIL', label: 'Retail' };
  if (text.includes('employee')) return { key: 'EMPLOYEE', label: 'Employee' };
  if (text.includes('shareholder')) return { key: 'SHAREHOLDER', label: 'Shareholder' };
  if (/^\d+(?:\.\d+)?$/.test(sr)) return { key: 'OTHER', label: label.trim() };
  return null;
}

export function parseNseCategorySubscription(payload: unknown, now = new Date()): SubscriptionSnapshot | undefined {
  const dataList = (payload as any)?.dataList;
  if (!Array.isArray(dataList)) return undefined;

  const byKey = new Map<string, SubscriptionCategory>();
  for (const row of dataList) {
    if (!row || typeof row !== 'object') continue;
    const mapped = mapNseSubscriptionCategory(String(row.srNo ?? ''), String(row.category ?? ''));
    if (!mapped) continue;
    const times = nonNegative(row.noOfTotalMeant);
    if (times === undefined) continue;
    const sharesOffered = nonNegative(row.noOfShareOffered);
    const sharesBid = nonNegative(row.noOfSharesBid);
    const dedupeKey = mapped.key === 'OTHER' ? `OTHER:${mapped.label}` : mapped.key;
    byKey.set(dedupeKey, {
      key: mapped.key,
      label: mapped.label,
      times,
      ...(sharesOffered !== undefined ? { sharesOffered } : {}),
      ...(sharesBid !== undefined ? { sharesBid } : {}),
    });
  }

  const categories = sortSubscriptionCategories([...byKey.values()]);
  // Ignore empty or all-zero-rate payloads (e.g. NSE SME rows return 0.00 across all categories
  // even when noOfSharesBid is non-zero).
  if (!categories.length || !categories.some((c) => c.times > 0)) {
    return undefined;
  }

  const totalCat = categories.find((c) => c.key === 'TOTAL');
  return {
    source: 'NSE',
    totalTimes: totalCat?.times ?? null,
    categories,
    updatedAt: parseIstTimestamp((payload as any)?.updateTime),
    checkedAt: now.toISOString(),
  };
}

function mapGrowwSubscriptionCategory(category: unknown, categoryName: unknown): { key: SubscriptionCategoryKey; label: string } | null {
  const code = typeof category === 'string' ? category.trim().toUpperCase() : '';
  const name = typeof categoryName === 'string' ? categoryName.trim() : '';
  if (!code && !name) return null;

  if (code === 'TOTAL' || name.toLowerCase() === 'total') return { key: 'TOTAL', label: 'Total' };
  if (code === 'QIB' || name.toLowerCase().includes('qualified institutional')) return { key: 'QIB', label: 'QIB' };
  if (code === 'BNII' || code === 'BHNI') return { key: 'BNII', label: 'bNII (>₹10L)' };
  if (code === 'SNII' || code === 'SHNI') return { key: 'SNII', label: 'sNII (₹2L–₹10L)' };
  if (code === 'NII' || code === 'HNI' || name.toLowerCase().includes('non-institutional')) return { key: 'NII', label: 'NII' };
  if (code === 'RETAIL' || code === 'RII' || code === 'IND' || name.toLowerCase().includes('retail')) return { key: 'RETAIL', label: 'Retail' };
  if (code === 'EMPLOYEE' || code === 'EMP' || name.toLowerCase().includes('employee')) return { key: 'EMPLOYEE', label: 'Employee' };
  if (code === 'SHAREHOLDER' || code === 'SHA' || name.toLowerCase().includes('shareholder')) return { key: 'SHAREHOLDER', label: 'Shareholder' };
  return { key: 'OTHER', label: name || code };
}

export function parseGrowwSubscription(data: any, now = new Date()): SubscriptionSnapshot | undefined {
  const rates = data?.subscriptionRates;
  if (!Array.isArray(rates)) return undefined;

  const byKey = new Map<string, SubscriptionCategory>();
  for (const row of rates) {
    if (!row || typeof row !== 'object') continue;
    const mapped = mapGrowwSubscriptionCategory(row.category, row.categoryName);
    if (!mapped) continue;
    const times = nonNegative(row.subscriptionRate);
    if (times === undefined) continue;
    const dedupeKey = mapped.key === 'OTHER' ? `OTHER:${mapped.label}` : mapped.key;
    byKey.set(dedupeKey, {
      key: mapped.key,
      label: mapped.label,
      times,
    });
  }

  const categories = sortSubscriptionCategories([...byKey.values()]);
  if (!categories.length || !categories.some((c) => c.times > 0)) {
    return undefined;
  }

  const totalCat = categories.find((c) => c.key === 'TOTAL');
  return {
    source: 'GROWW',
    totalTimes: totalCat?.times ?? null,
    categories,
    updatedAt: parseIstTimestamp(data?.subscriptionUpdatedAt),
    checkedAt: now.toISOString(),
  };
}

function finiteNumber(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value === 'string') {
    const cleaned = value.trim().replace(/,/g, '');
    if (!cleaned) return undefined;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function mapGrowwFinancialMetric(title: unknown): FinancialMetricKey | null {
  if (typeof title !== 'string') return null;
  const normalized = title.trim().toLowerCase();
  if (normalized === 'revenue' || normalized === 'total revenue') return 'revenue';
  if (
    normalized === 'profit' ||
    normalized === 'profit after tax' ||
    normalized === 'net profit' ||
    normalized === 'pat'
  ) {
    return 'profit';
  }
  if (normalized === 'total assets' || normalized === 'assets') return 'totalAssets';
  return null;
}

export function parseGrowwFinancials(data: any, now = new Date()): CompanyFinancials | undefined {
  const rows = data?.financials;
  if (!Array.isArray(rows)) return undefined;

  const byYear = new Map<string, YearlyFinancial>();
  let hasNonZero = false;

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const metric = mapGrowwFinancialMetric(row.title);
    if (!metric) continue;
    const yearly = row.yearly;
    if (!yearly || typeof yearly !== 'object' || Array.isArray(yearly)) continue;

    for (const [rawYear, rawValue] of Object.entries(yearly)) {
      const year = rawYear.trim();
      if (!/^\d{4}$/.test(year)) continue;
      const yearNum = Number(year);
      if (yearNum < 2000 || yearNum > 2100) continue;
      const value = finiteNumber(rawValue);
      if (value === undefined) continue;

      if (value !== 0) hasNonZero = true;
      const existing = byYear.get(year) ?? {
        year,
        revenue: null,
        profit: null,
        totalAssets: null,
      };
      existing[metric] = value;
      byYear.set(year, existing);
    }
  }

  if (!byYear.size || !hasNonZero) return undefined;

  const years = [...byYear.values()].sort((a, b) => Number(a.year) - Number(b.year));
  return {
    source: 'GROWW',
    unit: 'CR',
    years,
    checkedAt: now.toISOString(),
  };
}

export function enrichGroww(issue: CatalogueIssue, html: string, now = new Date()): CatalogueIssue {
  const data = nextPageProps(html).ipoData;
  if (!data || data.symbol !== issue.exchangeSymbol) throw new Error('IPO detail identity mismatch');
  const subscription = parseGrowwSubscription(data, now);
  const financials = parseGrowwFinancials(data, now);
  // Schedule remains authoritative from the exchange when available.
  return {
    ...issue,
    name: !issue.exchangeVerified && typeof data.companyName === 'string' ? data.companyName : issue.name,
    lotSize: positive(data.lotSize) ?? issue.lotSize,
    issueSize: positive(data.issueSize) ?? issue.issueSize,
    priceBand: issue.priceBand ?? priceBand(data.minPrice, data.maxPrice),
    issuePrice: issue.issuePrice ?? positive(data.issuePrice),
    allotmentDate: calendarDate(data.allotmentDate) ?? issue.allotmentDate,
    listingDate: issue.listingDate ?? calendarDate(data.listingDate),
    ...registrarFromUrl(data.rtaLink),
    detailsCheckedAt: now.toISOString(),
    issueSizeChecked: true,
    financialsChecked: true,
    ...(subscription ? { subscription } : {}),
    ...(financials ? { financials } : {}),
  };
}

export function mergeIssues(issues: CatalogueIssue[]): CatalogueIssue[] {
  const merged = new Map<string, CatalogueIssue>();
  for (const issue of issues) {
    const old = merged.get(issue.exchangeSymbol);
    if (!old) { merged.set(issue.exchangeSymbol, issue); continue; }
    const preferred = issue.exchangeVerified ? issue : old;
    const other = issue.exchangeVerified ? old : issue;
    const defined = Object.fromEntries(Object.entries(preferred).filter(([, value]) => value !== undefined));
    merged.set(issue.exchangeSymbol, { ...other, ...defined } as CatalogueIssue);
  }
  return [...merged.values()];
}
