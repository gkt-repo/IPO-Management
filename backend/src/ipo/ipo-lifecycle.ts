export type IpoLifecycle = 'OPEN' | 'CLOSED' | 'UPCOMING' | 'UNKNOWN';

interface Schedule {
  openDate?: Date | null;
  closeDate?: Date | null;
  listingDate?: Date | null;
  listingPrice?: number | null;
  issueType?: string;
}

// Legacy date-only values are stored at UTC midnight. Interpret those as
// Indian calendar dates; preserve an explicitly supplied intraday timestamp.
export function biddingTime(date: Date | null | undefined, hour: number): Date | null {
  if (!date || !Number.isFinite(date.getTime())) return null;
  if (date.getUTCHours() || date.getUTCMinutes() || date.getUTCSeconds() || date.getUTCMilliseconds()) {
    return date;
  }
  return new Date(date.getTime() + (hour * 60 - 330) * 60_000);
}

export type AllotmentReadiness =
  | { ready: true }
  | {
      ready: false;
      reason: 'NOT_OPEN_YET' | 'BIDDING_OPEN' | 'AWAITING_ALLOTMENT_DATE';
      message: string;
    };

export function allotmentReadiness(
  ipo: Schedule & { allotmentDate?: Date | null },
  now = new Date(),
): AllotmentReadiness {
  const lifecycle = ipoLifecycle(ipo, now);
  if (lifecycle === 'UPCOMING') {
    return {
      ready: false,
      reason: 'NOT_OPEN_YET',
      message: 'Bidding has not started yet. Allotment will be checked after the issue closes.',
    };
  }
  if (lifecycle === 'OPEN') {
    return {
      ready: false,
      reason: 'BIDDING_OPEN',
      message: 'Bidding is still open. Allotment results are published after the issue closes.',
    };
  }
  if (ipo.listingPrice != null || (ipo.listingDate && ipo.listingDate <= now)) {
    return { ready: true };
  }
  const allotmentStart = biddingTime(ipo.allotmentDate, 0);
  if (allotmentStart && now < allotmentStart) {
    return {
      ready: false,
      reason: 'AWAITING_ALLOTMENT_DATE',
      message: 'Allotment date has not arrived yet. Status will be checked once allotment opens.',
    };
  }
  return { ready: true };
}

export function ipoLifecycle(ipo: Schedule, now = new Date()): IpoLifecycle {
  const opens = biddingTime(ipo.openDate, 10);
  const closes = biddingTime(ipo.closeDate, ipo.issueType === 'SME' ? 16 : 17);
  if (opens && closes && closes <= opens) return 'UNKNOWN';
  // Closing takes precedence over a later allotment or listing date.
  if (closes && now >= closes) return 'CLOSED';
  if (ipo.listingPrice != null || (ipo.listingDate && ipo.listingDate <= now)) return 'CLOSED';
  if (opens && now < opens) return 'UPCOMING';
  if (opens && closes && now >= opens && now < closes) return 'OPEN';
  return 'UNKNOWN';
}
