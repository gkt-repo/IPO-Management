import { GmpService, istClock, parseIpoGuruResponse } from './gmp.service';

describe('GmpService helpers', () => {
  it('computes IST dayKey and hour across midnight UTC', () => {
    // 04:00 UTC == 09:30 IST
    expect(istClock(new Date('2026-12-21T04:00:00Z'))).toEqual({
      dayKey: '2026-12-21',
      hour: 9,
    });
    // 19:00 UTC == 00:30 next day IST
    expect(istClock(new Date('2026-12-21T19:00:00Z'))).toEqual({
      dayKey: '2026-12-22',
      hour: 0,
    });
  });

  it('parses IPO Guru JSON payload with string and numeric fields', () => {
    const items = parseIpoGuruResponse({
      success: true,
      data: [
        {
          slug: 'example-industries-ipo',
          name: 'Example Industries Ltd',
          gmp: {
            price: '35',
            percentage: '29.17%',
            estimated_listing_price: 155,
          },
        },
        {
          name: 'Negative GMP Co',
          gmp: {
            price: '-10',
            percentage: '-4.5%',
            estimated_listing_price: '210',
          },
        },
      ],
    });

    expect(items).toEqual([
      {
        slug: 'example-industries-ipo',
        name: 'Example Industries Ltd',
        gmpPrice: 35,
        gmpPercent: 29.17,
        gmpEstListingPrice: 155,
      },
      {
        slug: undefined,
        name: 'Negative GMP Co',
        gmpPrice: -10,
        gmpPercent: -4.5,
        gmpEstListingPrice: 210,
      },
    ]);
  });
});

describe('GmpService quota & schedule guard', () => {
  const originalEnv = process.env;
  let fetchSpy: jest.SpyInstance;

  function makePrisma(state: any = null, ipos: any[] = []) {
    return {
      gmpSyncState: {
        findUnique: jest.fn().mockResolvedValue(state),
        upsert: jest.fn().mockResolvedValue({}),
        update: jest.fn().mockResolvedValue({}),
      },
      iPO: {
        findMany: jest.fn().mockResolvedValue(ipos),
        update: jest.fn().mockResolvedValue({}),
      },
    };
  }

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      IPOGURU_API_KEY: 'test-key',
      IPOGURU_DAILY_LIMIT: '10',
      IPOGURU_MIN_INTERVAL_MINUTES: '55',
    };
    fetchSpy = jest.spyOn(global, 'fetch');
  });

  afterEach(() => {
    process.env = originalEnv;
    fetchSpy.mockRestore();
  });

  it('skips fetch outside 9 AM - 6 PM IST', async () => {
    const prisma = makePrisma();
    const service = new GmpService(prisma as any);
    // 22:00 UTC == 03:30 IST
    await service.refreshIfDue(new Date('2026-12-21T22:00:00Z'));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(prisma.gmpSyncState.upsert).not.toHaveBeenCalled();
  });

  it('skips fetch when daily quota is exhausted', async () => {
    const prisma = makePrisma({
      id: 'ipoguru',
      dayKey: '2026-12-21',
      requestsUsed: 10,
      lastFetchedAt: new Date('2026-12-21T03:00:00Z'),
      lastStatus: 'ok',
    });
    const service = new GmpService(prisma as any);
    await service.refreshIfDue(new Date('2026-12-21T05:00:00Z'));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('skips fetch when min interval has not elapsed', async () => {
    const prisma = makePrisma({
      id: 'ipoguru',
      dayKey: '2026-12-21',
      requestsUsed: 2,
      lastFetchedAt: new Date('2026-12-21T04:30:00Z'),
      lastStatus: 'ok',
    });
    const service = new GmpService(prisma as any);
    // Only 30 mins elapsed
    await service.refreshIfDue(new Date('2026-12-21T05:00:00Z'));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('reserves quota, fetches, and updates matching IPO rows', async () => {
    const prisma = makePrisma(null, [
      { id: 'ipo-1', name: 'Example Industries Limited', slug: 'example-industries-limited' },
    ]);
    fetchSpy.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data: [
          {
            slug: 'example-industries-ipo',
            name: 'Example Industries Ltd',
            gmp: { price: '35', percentage: '29.17%', estimated_listing_price: 155 },
          },
        ],
      }),
    } as any);

    const service = new GmpService(prisma as any);
    const now = new Date('2026-12-21T04:30:00Z'); // 10:00 IST
    await service.refreshIfDue(now);

    expect(prisma.gmpSyncState.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ dayKey: '2026-12-21', requestsUsed: 1 }),
      }),
    );
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://www.ipoguru.in/api/v2/gmp?status=open',
      expect.objectContaining({ headers: expect.objectContaining({ 'X-API-KEY': 'test-key' }) }),
    );
    expect(prisma.iPO.update).toHaveBeenCalledWith({
      where: { id: 'ipo-1' },
      data: {
        gmpPrice: 35,
        gmpPercent: 29.17,
        gmpEstListingPrice: 155,
        gmpUpdatedAt: now,
        gmpSource: 'IPOGURU',
      },
    });
    expect(prisma.gmpSyncState.update).toHaveBeenCalledWith({
      where: { id: 'ipoguru' },
      data: { lastStatus: 'ok', lastError: null },
    });
  });

  it('pauses on HTTP 429 until next IST day', async () => {
    const prisma = makePrisma();
    fetchSpy.mockResolvedValue({ ok: false, status: 429 } as any);

    const service = new GmpService(prisma as any);
    await service.refreshIfDue(new Date('2026-12-21T04:30:00Z'));

    expect(prisma.gmpSyncState.update).toHaveBeenCalledWith({
      where: { id: 'ipoguru' },
      data: { lastStatus: 'rate_limited', lastError: 'HTTP 429 rate limited by IPO Guru' },
    });
  });
});
