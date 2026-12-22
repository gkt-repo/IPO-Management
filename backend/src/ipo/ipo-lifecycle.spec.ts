import {
  allotmentReadiness,
  allotmentWatchWindow,
  biddingTime,
  isAutoCheckableRegistrar,
  isNumericRegistrarClientId,
  ipoLifecycle,
  WATCH_PEAK_INTERVAL_MS,
  WATCH_SPILLOVER_INTERVAL_MS,
} from './ipo-lifecycle';

const schedule = {
  openDate: new Date('2026-10-26'),
  closeDate: new Date('2026-10-28'),
  issueType: 'MAINBOARD',
};

describe('IPO bidding lifecycle in IST', () => {
  it.each([
    ['2026-10-26T04:29:59.999Z', 'UPCOMING'],
    ['2026-10-26T04:30:00.000Z', 'OPEN'],
    ['2026-10-27T20:00:00.000Z', 'OPEN'],
    ['2026-10-28T11:29:59.999Z', 'OPEN'],
    ['2026-10-28T11:30:00.000Z', 'CLOSED'],
    ['2026-10-29T00:00:00.000Z', 'CLOSED'],
  ])('classifies %s as %s', (now, expected) => {
    expect(ipoLifecycle(schedule, new Date(now))).toBe(expected);
  });

  it('closes SME bidding at 4 PM IST', () => {
    const sme = { ...schedule, issueType: 'SME' };
    expect(ipoLifecycle(sme, new Date('2026-10-28T10:29:59Z'))).toBe('OPEN');
    expect(ipoLifecycle(sme, new Date('2026-10-28T10:30:00Z'))).toBe('CLOSED');
  });

  it('honors explicit issue timestamps, including extended bidding', () => {
    const extended = { ...schedule, closeDate: new Date('2026-10-28T19:00:00+05:30') };
    expect(ipoLifecycle(extended, new Date('2026-10-28T12:30:00Z'))).toBe('OPEN');
    expect(ipoLifecycle(extended, new Date('2026-10-28T13:30:00Z'))).toBe('CLOSED');
  });

  it('never infers open or upcoming from absent or invalid dates', () => {
    const now = new Date('2026-10-28T08:00:00Z');
    expect(ipoLifecycle({}, now)).toBe('UNKNOWN');
    expect(ipoLifecycle({ closeDate: schedule.closeDate }, now)).toBe('UNKNOWN');
    expect(ipoLifecycle({ openDate: schedule.openDate }, now)).toBe('UNKNOWN');
    expect(ipoLifecycle({ ...schedule, closeDate: new Date('2026-10-25') }, now)).toBe('UNKNOWN');
    expect(biddingTime(new Date('invalid'), 10)).toBeNull();
  });

  it('keeps listed issues and closed issues out of Upcoming', () => {
    const now = new Date('2026-10-29T08:00:00Z');
    expect(ipoLifecycle(schedule, now)).toBe('CLOSED');
    expect(ipoLifecycle({ listingDate: new Date('2024-11-27') }, now)).toBe('CLOSED');
    expect(ipoLifecycle({ listingPrice: 100, openDate: new Date('2026-11-05') }, now)).toBe('CLOSED');
  });
});

describe('allotment readiness gating', () => {
  const base = {
    openDate: new Date('2026-10-26'),
    closeDate: new Date('2026-10-28'),
    allotmentDate: new Date('2026-10-29'),
    issueType: 'MAINBOARD',
  };

  it('defers upcoming, open, and pre-allotment checks in IST', () => {
    expect(allotmentReadiness(base, new Date('2026-10-25T12:00:00Z'))).toMatchObject({
      ready: false,
      reason: 'NOT_OPEN_YET',
    });
    expect(allotmentReadiness(base, new Date('2026-10-27T08:00:00Z'))).toMatchObject({
      ready: false,
      reason: 'BIDDING_OPEN',
    });
    expect(allotmentReadiness(base, new Date('2026-10-28T18:29:59.999Z'))).toMatchObject({
      ready: false,
      reason: 'AWAITING_ALLOTMENT_DATE',
    });
  });

  it('allows checking once allotment day starts in IST, or when closed with no allotmentDate', () => {
    expect(allotmentReadiness(base, new Date('2026-10-28T18:30:00.000Z'))).toEqual({ ready: true });
    expect(
      allotmentReadiness({ ...base, allotmentDate: null }, new Date('2026-10-28T12:00:00Z')),
    ).toEqual({ ready: true });
    expect(
      allotmentReadiness({ ...base, allotmentDate: new Date('2026-12-01'), listingPrice: 120 }, new Date('2026-10-28T12:00:00Z')),
    ).toEqual({ ready: true });
  });

  it('defers when allotmentDate is still in the future even if listingDate has passed', () => {
    expect(
      allotmentReadiness(
        {
          ...base,
          allotmentDate: new Date('2026-10-30'),
          listingDate: new Date('2026-10-28'),
          listingPrice: null,
        },
        new Date('2026-10-29T08:00:00Z'),
      ),
    ).toMatchObject({
      ready: false,
      reason: 'AWAITING_ALLOTMENT_DATE',
    });
  });
});

describe('allotment notification watch window', () => {
  const base = {
    openDate: new Date('2026-10-26'),
    closeDate: new Date('2026-10-28'),
    allotmentDate: new Date('2026-10-29'),
    listingDate: new Date('2026-11-02'),
    issueType: 'MAINBOARD',
  };

  it('starts at 5 PM IST on allotmentDate with 10m peak cadence across midnight until 6 AM IST', () => {
    // 4:59:59 PM IST on 2026-10-29 = 11:29:59Z
    expect(allotmentWatchWindow(base, new Date('2026-10-29T11:29:59Z'))).toMatchObject({
      active: false,
      reason: 'BEFORE_WINDOW',
    });
    // 5:00 PM IST on 2026-10-29 = 11:30:00Z
    expect(allotmentWatchWindow(base, new Date('2026-10-29T11:30:00Z'))).toMatchObject({
      active: true,
      isPeak: true,
      intervalMs: WATCH_PEAK_INTERVAL_MS,
    });
    // 12:30 AM IST on 2026-10-30 = 2026-10-29T19:00:00Z (stays peak across midnight!)
    expect(allotmentWatchWindow(base, new Date('2026-10-29T19:00:00Z'))).toMatchObject({
      active: true,
      isPeak: true,
      intervalMs: WATCH_PEAK_INTERVAL_MS,
    });
    // 5:59:59 AM IST on 2026-10-30 = 2026-10-30T00:29:59Z (still peak)
    expect(allotmentWatchWindow(base, new Date('2026-10-30T00:29:59Z'))).toMatchObject({
      active: true,
      isPeak: true,
      intervalMs: WATCH_PEAK_INTERVAL_MS,
    });
    // 6:00 AM IST on 2026-10-30 = 2026-10-30T00:30:00Z (switches to spillover)
    expect(allotmentWatchWindow(base, new Date('2026-10-30T00:30:00Z'))).toMatchObject({
      active: true,
      isPeak: false,
      intervalMs: WATCH_SPILLOVER_INTERVAL_MS,
    });
    // Next morning 8:00 AM IST on 2026-10-30 = 02:30:00Z
    expect(allotmentWatchWindow(base, new Date('2026-10-30T02:30:00Z'))).toMatchObject({
      active: true,
      isPeak: false,
      intervalMs: WATCH_SPILLOVER_INTERVAL_MS,
    });
  });

  it('falls back to closeDate + 1 day at 5 PM IST when allotmentDate is missing', () => {
    const noAllot = { ...base, allotmentDate: null };
    expect(allotmentWatchWindow(noAllot, new Date('2026-10-29T11:29:59Z'))).toMatchObject({
      active: false,
      reason: 'BEFORE_WINDOW',
    });
    expect(allotmentWatchWindow(noAllot, new Date('2026-10-29T11:30:00Z'))).toMatchObject({
      active: true,
      isPeak: true,
    });
  });

  it('stops after listingDate + 1 IST calendar day', () => {
    // End of 2026-11-03 IST = 2026-11-03T18:30:00Z
    expect(allotmentWatchWindow(base, new Date('2026-11-03T18:29:59Z')).active).toBe(true);
    expect(allotmentWatchWindow(base, new Date('2026-11-03T18:30:01Z'))).toMatchObject({
      active: false,
      reason: 'AFTER_WINDOW',
    });
  });

  it('returns NO_SCHEDULE when neither allotmentDate nor closeDate is known', () => {
    expect(allotmentWatchWindow({}, new Date('2026-10-29T12:00:00Z'))).toMatchObject({
      active: false,
      reason: 'NO_SCHEDULE',
    });
  });

  it('only enables auto-check for KFintech and MUFG Intime with numeric IDs', () => {
    expect(isAutoCheckableRegistrar('KFINTECH')).toBe(true);
    expect(isAutoCheckableRegistrar('MUFG_INTIME')).toBe(true);
    expect(isAutoCheckableRegistrar('BIGSHARE')).toBe(false);
    expect(isAutoCheckableRegistrar('SKYLINE')).toBe(false);
    expect(isAutoCheckableRegistrar('UNKNOWN')).toBe(false);
    expect(isNumericRegistrarClientId('12345')).toBe(true);
    expect(isNumericRegistrarClientId('KFIN_123')).toBe(false);
    expect(isNumericRegistrarClientId(null)).toBe(false);
  });
});
