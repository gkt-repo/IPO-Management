export type IssueType = 'MAINBOARD' | 'SME';
export type IssueTypeFilter = 'ALL' | 'MAINBOARD' | 'SME';
export type DashboardTab = 'open' | 'closed' | 'upcoming' | 'applied';
export type IpoLifecycle = 'OPEN' | 'CLOSED' | 'UPCOMING' | 'UNKNOWN';
export type AllotmentStatus =
  | 'ALLOTTED'
  | 'NOT_ALLOTTED'
  | 'PENDING'
  | 'LOOKUP_FAILED'
  | 'NOT_SUPPORTED'
  | 'NOT_APPLIED';
export type StatusFilter = 'ALL' | 'ALLOTTED' | 'NOT_ALLOTTED' | 'PENDING';

export interface User {
  id: string;
  email: string;
  fullName: string | null;
  role: string;
  canAccessDataTools?: boolean;
  createdAt?: string | null;
}

export interface SavedPan {
  id: string;
  label: string | null;
  panMasked: string;
  consentGiven: boolean;
  consentTimestamp?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  _count?: {
    checks: number;
  };
}

export interface PanIpoCheck {
  panId: string;
  label: string | null;
  panMasked: string;
  hasApplied: boolean;
  status: AllotmentStatus;
  allottedQuantity: number | null;
  latestAttemptStatus?: string | null;
  source?: string | null;
  lastCheckedAt: string | null;
  errorCode?: string | null;
  diagnosticMessage: string | null;
}

export interface SubscriptionCategory {
  key: string;
  label: string;
  times: number;
  sharesOffered?: number | null;
  sharesBid?: number | null;
  applications?: number | null;
}

export interface IpoSubscription {
  source: string;
  totalTimes?: number | null;
  categories: SubscriptionCategory[];
  updatedAt?: string | null;
  checkedAt?: string | null;
  final?: boolean;
}

export interface YearlyFinancial {
  year: string;
  revenue?: number | null;
  profit?: number | null;
  totalAssets?: number | null;
}

export interface IpoFinancials {
  source: string;
  unit: string;
  years: YearlyFinancial[];
  checkedAt?: string | null;
}

export interface IpoItem {
  id: string;
  externalId?: string | null;
  name: string;
  slug: string;
  issueType: IssueType;
  isUpcoming?: boolean;
  lifecycleStatus?: string;
  biddingOpensAt?: string | null;
  biddingClosesAt?: string | null;
  openDate: string | null;
  closeDate: string | null;
  priceBand: string | null;
  issuePrice: number | null;
  listingPrice: number | null;
  currentPrice: number | null;
  symbol?: string | null;
  lotSize: number | null;
  issueSize: number | null;
  gmpPrice: number | null;
  gmpPercent: number | null;
  gmpEstListingPrice: number | null;
  gmpUpdatedAt: string | null;
  gmpSource?: string | null;
  subscription?: IpoSubscription | null;
  financials?: IpoFinancials | null;
  allotmentDate: string | null;
  listingDate: string | null;
  registrar: string;
  officialVerificationUrl: string;
  hasApplied: boolean;
  appliedPanCount: number;
  allottedPanCount: number;
  status: AllotmentStatus;
  allottedQuantity: number | null;
  latestAttemptStatus?: string | null;
  lastCheckedAt: string | null;
  diagnosticMessage: string | null;
  panChecks: PanIpoCheck[];
}

export interface AllotmentHistoryItem {
  id: string;
  savedPanId?: string | null;
  panMasked?: string | null;
  panLabel?: string | null;
  status: AllotmentStatus;
  allottedQuantity: number | null;
  source: string;
  errorCode?: string | null;
  diagnosticMessage: string | null;
  timestamp: string;
}

export interface IpoDetailResponse {
  ipo: IpoItem;
  userPans: Array<{ id: string; label: string | null; masked: string }>;
  panChecks: PanIpoCheck[];
  currentCheck: {
    status: AllotmentStatus;
    hasApplied: boolean;
    allottedQuantity: number | null;
    latestAttemptStatus: string | null;
    checkedAt: string | null;
    diagnosticMessage: string | null;
    appliedPanCount: number;
    allottedPanCount: number;
  } | null;
  hasApplied: boolean;
  appliedPanCount: number;
  allottedPanCount: number;
  history: AllotmentHistoryItem[];
}

export interface PanSummary {
  panId: string;
  label: string | null;
  panMasked: string;
  allottedCount: number;
  notAllottedCount: number;
  pendingCount: number;
  lastScanAt: string | null;
}

export interface ActiveJob {
  id: string;
  status: string;
  totalIpos: number;
  processedIpos: number;
  startedAt: string | null;
}

export interface DashboardSummary {
  hasPan: boolean;
  panCount: number;
  selectedPanId: string | null;
  maskedPan: string | null;
  pans: SavedPan[];
  panSummaries: PanSummary[];
  counts: {
    allotted: number;
    notAllotted: number;
    pending: number;
    lookupFailed: number;
    notSupported: number;
    total: number;
  };
  lastScanAt: string | null;
  activeJob: ActiveJob | null;
}

export type NotificationType =
  | 'ALLOTMENT_ALLOTTED'
  | 'ALLOTMENT_NOT_ALLOTTED'
  | 'ALLOTMENT_MIXED'
  | 'TEST';

export interface NotificationItem {
  id: string;
  ipoId: string | null;
  type: NotificationType;
  title: string;
  body: string;
  data?: Record<string, unknown> | null;
  readAt: string | null;
  pushStatus: string;
  emailStatus: string;
  createdAt: string;
}

export interface NotificationPreferences {
  pushNotificationsEnabled: boolean;
  emailNotificationsEnabled: boolean;
  pushConfigured: boolean;
  emailConfigured: boolean;
  activeDeviceCount?: number;
}

export interface ToggleAppliedResponse {
  success: boolean;
  panId?: string;
  hasApplied?: boolean;
  status?: AllotmentStatus;
  aggregatedHasApplied?: boolean;
  aggregatedStatus?: AllotmentStatus;
  appliedPanCount?: number;
  allottedPanCount?: number;
  panChecks?: PanIpoCheck[];
  message?: string;
}

export interface RefreshTriggerResponse {
  jobId?: string;
  status?: string;
  totalIpos?: number;
  message?: string;
  isDuplicate?: boolean;
  cooldownRemainingSeconds?: number;
}

export interface RefreshJobProgress {
  id: string;
  status: string;
  totalIpos: number;
  processedIpos: number;
  allottedCount?: number;
  notAllottedCount?: number;
  pendingCount?: number;
  failedCount?: number;
  errorSummary?: string | null;
}

export interface CatalogueStatus {
  lastSuccessAt: string | null;
  sources: string[];
  errors: string[];
  updated: number;
  isRefreshing: boolean;
}

export interface GmpSourceStatus {
  id: string;
  lastStatus: 'ok' | 'error' | 'rate_limited' | null;
  count: number;
  error: string | null;
}

export interface GmpStatus {
  enabled: boolean;
  source: string;
  sources: GmpSourceStatus[];
  dayKey: string;
  requestsUsedToday: number;
  dailyLimit: number | null;
  lastFetchedAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
  isRefreshing: boolean;
  windowIst: string;
}

export interface DatasetSummary {
  datasets: string[];
  formats: string[];
  counts: {
    ipos: number;
    subscriptionSnapshots: number;
    marketPriceSnapshots: number;
    financialSnapshots: number;
    marketRegimeSnapshots: number;
  };
}

export interface IpoArchiveHistory {
  ipo: {
    id: string;
    name: string;
    symbol: string | null;
    issueType: string;
    openDate: string | null;
    closeDate: string | null;
    listingDate: string | null;
  };
  counts: {
    subscriptionDays: number;
    priceDays: number;
    financialYears: number;
  };
  subscriptionSnapshots: Array<{
    snapshotDate: string;
    biddingDay: number | null;
    source: string;
    isFinal: boolean;
    totalTimes: number | null;
    qibTimes: number | null;
    niiTimes: number | null;
    retailTimes: number | null;
  }>;
  marketPriceSnapshots: Array<{
    tradeDate: string;
    daysSinceListing: number | null;
    open: number | null;
    high: number | null;
    low: number | null;
    close: number | null;
    volume: number | null;
  }>;
  financialSnapshots: Array<{
    fiscalYear: string;
    revenueCr: number | null;
    profitCr: number | null;
    totalAssetsCr: number | null;
  }>;
}
