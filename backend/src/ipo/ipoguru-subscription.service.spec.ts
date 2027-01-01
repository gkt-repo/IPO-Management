import {
  canReplaceSubscription,
  mergeSubscriptionDemand,
  parseIpoGuruSubscriptionList,
  parseIposMarketsSubscription,
} from './catalogue-parser';
import { IpoGuruSubscriptionService, matchIpoGuruSubscription } from './ipoguru-subscription.service';

const SAMPLE_MAINBOARD_PAYLOAD = {
  data: [
    {
      id: 1274,
      slug: 'oswal-cables-ipo',
      name: 'Oswal Cables',
      display_name: 'Oswal Cables',
      board: 'mainboard',
      status: 'closed',
      nse_symbol: null,
      open_date: '2026-12-28',
      close_date: '2026-12-30',
      total_times: 5.89,
      qib_times: 1.44,
      nii_times: 14.01,
      retail_times: 4.89,
      updated_at: '2026-12-31T10:24:39+05:30',
    },
    {
      slug: 'zero-sub-ipo',
      name: 'Zero Sub Co',
      board: 'mainboard',
      status: 'open',
      open_date: '2026-12-29',
      close_date: '2026-12-31',
      total_times: 0,
      qib_times: 0,
      nii_times: 0,
      retail_times: 0,
      updated_at: '2026-12-29T10:00:00+05:30',
    },
  ],
  meta: {
    data_updated_at: '2027-01-01T19:15:08+05:30',
  },
};

const SAMPLE_SME_PAYLOAD = {
  data: [
    {
      id: 335,
      slug: 'conceptia-technologies-sme-ipo',
      name: 'Conceptia Technologies',
      display_name: 'Conceptia Technologies',
      board: 'sme',
      status: 'closed',
      nse_symbol: null,
      open_date: '2026-12-28',
      close_date: '2026-12-30',
      total_times: 1038.17,
      qib_times: 239.27,
      nii_times: 1997.0,
      retail_times: 1078.2,
      updated_at: '2026-12-31T10:19:19+05:30',
    },
  ],
  meta: {
    data_updated_at: '2027-01-01T19:15:08+05:30',
  },
};

function makePrisma(state: any = null) {
  return {
    gmpSyncState: {
      findUnique: jest.fn().mockResolvedValue(state),
      upsert: jest.fn().mockResolvedValue({}),
      update: jest.fn().mockResolvedValue({}),
    },
  };
}

describe('parseIpoGuruSubscriptionList & precedence helpers', () => {
  it('parses real v3 mainboard and SME payloads, ignoring all-zero entries', () => {
    const now = new Date('2027-01-01T13:50:00Z');
    const items = parseIpoGuruSubscriptionList(SAMPLE_MAINBOARD_PAYLOAD, 'MAINBOARD', now);
    expect(items).toEqual([
      {
        slug: 'oswal-cables-ipo',
        name: 'Oswal Cables',
        displayName: 'Oswal Cables',
        symbol: undefined,
        board: 'MAINBOARD',
        status: 'closed',
        openDate: new Date('2026-12-28T00:00:00.000Z'),
        closeDate: new Date('2026-12-30T00:00:00.000Z'),
        subscription: {
          source: 'IPOGURU',
          totalTimes: 5.89,
          categories: [
            { key: 'QIB', label: 'QIB', times: 1.44 },
            { key: 'NII', label: 'NII', times: 14.01 },
            { key: 'RETAIL', label: 'Retail', times: 4.89 },
            { key: 'TOTAL', label: 'Total', times: 5.89 },
          ],
          updatedAt: '2026-12-31T04:54:39.000Z',
          checkedAt: now.toISOString(),
        },
      },
    ]);
  });

  it('enforces NSE > IPOGURU > IPOS_MARKETS > GROWW precedence unless fallback is 2h+ newer', () => {
    const base = '2026-12-29T05:00:00.000Z';
    const plus30m = '2026-12-29T05:30:00.000Z';
    const plus3h = '2026-12-29T08:00:00.000Z';

    expect(canReplaceSubscription({ source: 'NSE', updatedAt: base }, { source: 'IPOGURU', updatedAt: plus30m })).toBe(false);
    expect(canReplaceSubscription({ source: 'NSE', updatedAt: base }, { source: 'IPOGURU', updatedAt: plus3h })).toBe(true);
    expect(canReplaceSubscription({ source: 'IPOGURU', updatedAt: base }, { source: 'IPOS_MARKETS', updatedAt: plus30m })).toBe(false);
    expect(canReplaceSubscription({ source: 'IPOGURU', updatedAt: base }, { source: 'IPOS_MARKETS', updatedAt: plus3h })).toBe(true);
    expect(canReplaceSubscription({ source: 'IPOS_MARKETS', updatedAt: base }, { source: 'GROWW', updatedAt: plus30m })).toBe(false);
    expect(canReplaceSubscription({ source: 'IPOS_MARKETS', updatedAt: base }, { source: 'GROWW', updatedAt: plus3h })).toBe(true);
    expect(canReplaceSubscription({ source: 'GROWW', updatedAt: plus30m }, { source: 'IPOS_MARKETS', updatedAt: base })).toBe(true);
    expect(canReplaceSubscription({ source: 'IPOS_MARKETS', updatedAt: plus30m }, { source: 'IPOGURU', updatedAt: base })).toBe(true);
    expect(canReplaceSubscription({ source: 'IPOGURU', updatedAt: plus30m }, { source: 'NSE', updatedAt: base })).toBe(true);
  });

  it('parses ipos.markets SME payload without fake 0.00x rows and enriches IPOGURU snapshots with applications', () => {
    const now = new Date('2027-01-01T14:00:00Z');
    const demand = parseIposMarketsSubscription({
      symbol: 'CONCEPTIA',
      as_of: '2026-12-30T14:15:32Z',
      final: true,
      basis: 'exact',
      total_bid: 1800739200,
      total_offered: 1865600,
      total_times: 965.23,
      categories: {
        QIB: { offered: null, bid: 117913600, times: null, applications: 99 },
        NII: { offered: null, bid: 747808000, times: null, applications: 72183 },
        RII: { offered: null, bid: 935017600, times: null, applications: 292193 },
      },
    }, now);

    expect(demand?.totalApplications).toBe(364475);
    expect(demand?.subscription?.categories).toEqual([
      {
        key: 'TOTAL',
        label: 'Total',
        times: 965.23,
        sharesOffered: 1865600,
        sharesBid: 1800739200,
        applications: 364475,
      },
    ]);

    const guru = parseIpoGuruSubscriptionList(SAMPLE_SME_PAYLOAD, 'SME', now)[0].subscription;
    const enriched = mergeSubscriptionDemand(guru, demand);
    expect(enriched.source).toBe('IPOGURU');
    expect(enriched.categories.find((c) => c.key === 'QIB')).toEqual({
      key: 'QIB',
      label: 'QIB',
      times: 239.27,
      sharesBid: 117913600,
      applications: 99,
    });
    expect(enriched.categories.find((c) => c.key === 'TOTAL')).toEqual({
      key: 'TOTAL',
      label: 'Total',
      times: 1038.17,
      sharesOffered: 1865600,
      sharesBid: 1800739200,
      applications: 364475,
    });
  });

  it('matches by symbol, companyKey, or slug while enforcing board and date compatibility', () => {
    const items = parseIpoGuruSubscriptionList(SAMPLE_SME_PAYLOAD, 'SME');
    expect(
      matchIpoGuruSubscription(items, {
        name: 'Conceptia Technologies Limited',
        issueType: 'SME',
        openDate: new Date('2026-12-28T00:00:00.000Z'),
      })?.slug,
    ).toBe('conceptia-technologies-sme-ipo');

    // Wrong board must not match
    expect(
      matchIpoGuruSubscription(items, {
        name: 'Conceptia Technologies Limited',
        issueType: 'MAINBOARD',
        openDate: new Date('2026-12-28T00:00:00.000Z'),
      }),
    ).toBeUndefined();

    // Date mismatch > 30 days must not match
    expect(
      matchIpoGuruSubscription(items, {
        name: 'Conceptia Technologies Limited',
        issueType: 'SME',
        openDate: new Date('2025-10-01T00:00:00.000Z'),
      }),
    ).toBeUndefined();
  });
});

describe('IpoGuruSubscriptionService', () => {
  const originalEnv = process.env;
  let fetchSpy: jest.SpyInstance;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      IPOGURU_API_KEY: 'test-v3-key',
      IPOGURU_DAILY_LIMIT: '10',
      IPOGURU_MIN_INTERVAL_MINUTES: '55',
    };
    fetchSpy = jest.spyOn(global, 'fetch');
  });

  afterEach(() => {
    process.env = originalEnv;
    fetchSpy.mockRestore();
  });

  it('skips outside 10 AM - 7:59 PM IST and when quota or interval blocks', async () => {
    const service = new IpoGuruSubscriptionService(makePrisma() as any);
    // 03:30 UTC == 09:00 IST
    await service.fetchTargets([{ board: 'SME', status: 'open' }], new Date('2026-12-29T03:30:00Z'));
    expect(fetchSpy).not.toHaveBeenCalled();

    const exhaustedService = new IpoGuruSubscriptionService(
      makePrisma({ id: 'ipoguru', dayKey: '2026-12-29', requestsUsed: 10, lastStatus: 'ok' }) as any,
    );
    await exhaustedService.fetchTargets([{ board: 'SME', status: 'open' }], new Date('2026-12-29T06:00:00Z'));
    expect(fetchSpy).not.toHaveBeenCalled();

    const intervalService = new IpoGuruSubscriptionService(
      makePrisma({
        id: 'ipoguru',
        dayKey: '2026-12-29',
        requestsUsed: 2,
        lastFetchedAt: new Date('2026-12-29T05:30:00Z'),
        lastStatus: 'ok',
      }) as any,
    );
    await intervalService.fetchTargets([{ board: 'SME', status: 'open' }], new Date('2026-12-29T06:00:00Z'));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('prioritizes SME first, uses Bearer auth, deduplicates targets, and counts each call', async () => {
    const prisma = makePrisma();
    fetchSpy.mockImplementation(async (url: string) => {
      if (url.includes('/sme-ipos')) return { ok: true, status: 200, json: async () => SAMPLE_SME_PAYLOAD };
      return { ok: true, status: 200, json: async () => SAMPLE_MAINBOARD_PAYLOAD };
    });

    const service = new IpoGuruSubscriptionService(prisma as any);
    const items = await service.fetchTargets(
      [
        { board: 'MAINBOARD', status: 'closed' },
        { board: 'SME', status: 'closed' },
        { board: 'SME', status: 'closed' },
      ],
      new Date('2026-12-31T05:30:00Z'), // 11:00 IST
    );

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy.mock.calls[0][0]).toBe('https://www.ipoguru.in/api/v3/sme-ipos?status=closed');
    expect(fetchSpy.mock.calls[0][1].headers).toEqual({
      Authorization: 'Bearer test-v3-key',
      Accept: 'application/json',
    });
    expect(fetchSpy.mock.calls[1][0]).toBe('https://www.ipoguru.in/api/v3/mainboard-ipos?status=closed');
    expect(items).toHaveLength(2);
    expect(prisma.gmpSyncState.upsert).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ update: expect.objectContaining({ requestsUsed: 1 }) }),
    );
    expect(prisma.gmpSyncState.upsert).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ update: expect.objectContaining({ requestsUsed: 2 }) }),
    );
    expect(prisma.gmpSyncState.update).toHaveBeenLastCalledWith({
      where: { id: 'ipoguru' },
      data: { lastStatus: 'ok', lastError: null },
    });
  });

  it('preserves rate_limited / auth_error status even if an earlier board succeeded', async () => {
    const prisma = makePrisma();
    fetchSpy.mockImplementation(async (url: string) => {
      if (url.includes('/sme-ipos')) return { ok: true, status: 200, json: async () => SAMPLE_SME_PAYLOAD };
      return { ok: false, status: 429 };
    });

    const service = new IpoGuruSubscriptionService(prisma as any);
    const items = await service.fetchTargets(
      [
        { board: 'SME', status: 'closed' },
        { board: 'MAINBOARD', status: 'closed' },
      ],
      new Date('2026-12-31T05:30:00Z'),
    );

    expect(items).toHaveLength(1);
    expect(prisma.gmpSyncState.update).toHaveBeenCalledTimes(1);
    expect(prisma.gmpSyncState.update).toHaveBeenCalledWith({
      where: { id: 'ipoguru' },
      data: { lastStatus: 'rate_limited', lastError: 'HTTP 429 rate limited by IPO Guru' },
    });

    // Subsequent call on same IST day stays paused.
    const pausedService = new IpoGuruSubscriptionService(
      makePrisma({ id: 'ipoguru', dayKey: '2026-12-31', requestsUsed: 2, lastStatus: 'rate_limited' }) as any,
    );
    fetchSpy.mockClear();
    await pausedService.fetchTargets([{ board: 'SME', status: 'open' }], new Date('2026-12-31T07:30:00Z'));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('pauses on HTTP 410 / 401 / 403 until next IST day', async () => {
    const prisma = makePrisma();
    fetchSpy.mockResolvedValue({ ok: false, status: 403 } as any);

    const service = new IpoGuruSubscriptionService(prisma as any);
    await service.fetchTargets([{ board: 'SME', status: 'open' }], new Date('2026-12-31T05:30:00Z'));

    expect(prisma.gmpSyncState.update).toHaveBeenCalledWith({
      where: { id: 'ipoguru' },
      data: { lastStatus: 'auth_error', lastError: 'HTTP 403 from IPO Guru v3' },
    });
  });

  it('uses closing-day-weighted pacing: 120m on non-close days, guaranteed 3:00 PM snapshot, and reserves 1 slot for post-close', async () => {
    fetchSpy.mockImplementation(async (url: string) => {
      if (url.includes('/sme-ipos')) return { ok: true, status: 200, json: async () => SAMPLE_SME_PAYLOAD };
      return { ok: true, status: 200, json: async () => SAMPLE_MAINBOARD_PAYLOAD };
    });

    // Non-close day: 90m since last fetch is skipped (< 120m default)
    const nonCloseService = new IpoGuruSubscriptionService(
      makePrisma({
        id: 'ipoguru',
        dayKey: '2026-12-29',
        requestsUsed: 1,
        lastFetchedAt: new Date('2026-12-29T04:30:00Z'), // 10:00 IST
        lastStatus: 'ok',
      }) as any,
    );
    await nonCloseService.fetchTargets(
      [{ board: 'SME', status: 'open', isClosingDay: false }],
      new Date('2026-12-29T06:00:00Z'), // 11:30 IST
    );
    expect(fetchSpy).not.toHaveBeenCalled();

    // Closing day 15:00 IST: bypasses cooldown even if last fetch was 14:40 IST, and prioritizes Mainboard 3pm fallback ahead of closed!
    const close3pmPrisma = makePrisma({
      id: 'ipoguru',
      dayKey: '2026-12-30',
      requestsUsed: 4,
      lastFetchedAt: new Date('2026-12-30T09:10:00Z'), // 14:40 IST
      lastStatus: 'ok',
    });
    const close3pmService = new IpoGuruSubscriptionService(close3pmPrisma as any);
    await close3pmService.fetchTargets(
      [
        { board: 'SME', status: 'closed' },
        { board: 'MAINBOARD', status: 'open', isClosingDay: true },
        { board: 'SME', status: 'open', isClosingDay: true },
      ],
      new Date('2026-12-30T09:30:00Z'), // 15:00 IST
    );
    expect(fetchSpy.mock.calls.map((c) => c[0])).toEqual([
      'https://www.ipoguru.in/api/v3/sme-ipos?status=open',
      'https://www.ipoguru.in/api/v3/mainboard-ipos?status=open',
      'https://www.ipoguru.in/api/v3/sme-ipos?status=closed',
    ]);

    // Closing day 16:30 IST with 9/10 used: reserves last slot for post-close reconciliation!
    fetchSpy.mockClear();
    const reserveService = new IpoGuruSubscriptionService(
      makePrisma({
        id: 'ipoguru',
        dayKey: '2026-12-30',
        requestsUsed: 9,
        lastFetchedAt: new Date('2026-12-30T10:00:00Z'), // 15:30 IST
        lastStatus: 'ok',
      }) as any,
    );
    await reserveService.fetchTargets(
      [{ board: 'SME', status: 'open', isClosingDay: true }],
      new Date('2026-12-30T11:00:00Z'), // 16:30 IST
    );
    expect(fetchSpy).not.toHaveBeenCalled();

    // Closing day 18:30 IST with 9/10 used: spends the reserved slot for post-close reconciliation!
    await reserveService.fetchTargets(
      [{ board: 'SME', status: 'closed', isClosingDay: true }],
      new Date('2026-12-30T13:00:00Z'), // 18:30 IST
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][0]).toBe('https://www.ipoguru.in/api/v3/sme-ipos?status=closed');
  });
});
