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
  if (ipo.listingPrice != null) {
    return { ready: true };
  }
  const allotmentStart = biddingTime(ipo.allotmentDate, 0);
  if (allotmentStart && now < allotmentStart) {
    return {
      ready: false,
      reason: 'AWAITING_ALLOTMENT_DATE',
      message: 'Allotment date has not arrived yet. Status will be checked on or after the allotment date.',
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

const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;
export const WATCH_PEAK_INTERVAL_MS = 10 * 60_000;
export const WATCH_SPILLOVER_INTERVAL_MS = 30 * 60_000;
export const WATCH_DISCOVERY_INTERVAL_MS = 10 * 60_000;
// Keep fast polling from 5:00 PM IST on allotment day through 6:00 AM IST the next morning
// so late-night registrar publications (e.g. 12:00 AM - 2:00 AM IST) are not slowed down.
export const WATCH_PEAK_DURATION_MS = 13 * 3_600_000;
export const WATCH_FALLBACK_DURATION_MS = 72 * 3_600_000;

export function istDayKey(date: Date): string {
  return new Date(date.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function isAutoCheckableRegistrar(registrar?: string | null): boolean {
  const reg = (registrar || '').toUpperCase();
  return reg.includes('KFIN') || reg.includes('MUFG') || reg.includes('LINK');
}

export function isNumericRegistrarClientId(externalId?: string | null): boolean {
  return !!externalId && /^\d+$/.test(externalId);
}

export type AllotmentWatchWindow =
  | {
      active: true;
      startAt: Date;
      stopAt: Date;
      intervalMs: number;
      isPeak: boolean;
    }
  | {
      active: false;
      reason: 'NO_SCHEDULE' | 'BEFORE_WINDOW' | 'AFTER_WINDOW';
      startAt: Date | null;
      stopAt: Date | null;
    };

/**
 * Automatic allotment notification polling window in IST.
 *
 * Starts at 5:00 PM IST on allotmentDate (or closeDate + 1 IST calendar day
 * when the exchange feed omits allotmentDate), polls every 10 min for 13 hours
 * (5:00 PM IST through 6:00 AM IST next morning) and every 30 min afterwards,
 * and stops after listingDate + 1 IST day (or 72 hours after start, whichever is later).
 */
export function allotmentWatchWindow(
  ipo: Schedule & { allotmentDate?: Date | null },
  now = new Date(),
): AllotmentWatchWindow {
  let startAt: Date | null = null;
  if (ipo.allotmentDate && Number.isFinite(ipo.allotmentDate.getTime())) {
    const istDay = istDayKey(ipo.allotmentDate);
    startAt = biddingTime(new Date(`${istDay}T00:00:00Z`), 17);
  } else if (ipo.closeDate && Number.isFinite(ipo.closeDate.getTime())) {
    const closeDay = istDayKey(ipo.closeDate);
    const nextDay = new Date(Date.parse(`${closeDay}T00:00:00Z`) + DAY_MS);
    startAt = biddingTime(nextDay, 17);
  }

  if (!startAt) {
    return { active: false, reason: 'NO_SCHEDULE', startAt: null, stopAt: null };
  }

  let listingStopMs = 0;
  if (ipo.listingDate && Number.isFinite(ipo.listingDate.getTime())) {
    const listingDay = istDayKey(ipo.listingDate);
    const listingStart = biddingTime(new Date(`${listingDay}T00:00:00Z`), 0);
    if (listingStart) {
      // End of (listingDate + 1 IST calendar day)
      listingStopMs = listingStart.getTime() + 2 * DAY_MS;
    }
  }

  const stopAt = new Date(Math.max(startAt.getTime() + WATCH_FALLBACK_DURATION_MS, listingStopMs));

  if (now < startAt) {
    return { active: false, reason: 'BEFORE_WINDOW', startAt, stopAt };
  }
  if (now > stopAt) {
    return { active: false, reason: 'AFTER_WINDOW', startAt, stopAt };
  }

  const isPeak = now.getTime() < startAt.getTime() + WATCH_PEAK_DURATION_MS;
  return {
    active: true,
    startAt,
    stopAt,
    intervalMs: isPeak ? WATCH_PEAK_INTERVAL_MS : WATCH_SPILLOVER_INTERVAL_MS,
    isPeak,
  };
}
