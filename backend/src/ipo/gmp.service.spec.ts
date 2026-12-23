import { GmpService, istClock, MULTI_HTML_SOURCES, parseIpoGuruResponse } from './gmp.service';

const IPO360_FIXTURE = `
  <table>
    <thead><tr><th>Company</th><th>GMP</th><th>Est. List</th><th>GMP</th><th>Price</th><th>Est. Listing</th></tr></thead>
    <tbody>
      <tr>
        <td><a class="company-name" data-name="example industries limited ipo">Example Industries IPO</a></td>
        <td class="g3-m">₹10 10.00%</td><td class="g3-m">₹110</td>
        <td class="g3-desk">₹10 10.00%</td><td class="g3-desk">₹95 - ₹100</td><td class="g3-desk">₹110</td>
      </tr>
    </tbody>
  </table>
`;

const IPOMARKET_FIXTURE = `
  <table>
    <thead><tr><th>Company</th><th>Price Band</th><th>GMP (₹)</th><th>GMP %</th><th>Est. Listing</th></tr></thead>
    <tbody>
      <tr>
        <td><a href="/ipo/example-industries-ipo">Example Industries</a></td>
        <td>₹95 – ₹100</td><td>₹16<span>updated 1h ago</span></td><td>+16.00%</td><td>₹116</td>
      </tr>
    </tbody>
  </table>
`;

const IPOTRACK_FIXTURE = `
  <table>
    <thead><tr><th>Company</th><th>Price Band</th><th>GMP</th></tr></thead>
    <tbody>
      <tr>
        <td><a href="/ipo/example-industries"><div><span>Example Industries</span><p>EXAMPLEIND</p></div></a></td>
        <td>₹95 – ₹100</td>
        <td><span>₹14<span>(<!-- -->14.00%<!-- -->)</span></span><p>as of 23 Dec, 10:05 am</p></td>
      </tr>
    </tbody>
  </table>
`;

function makePrisma(states: Record<string, any> = {}, ipos: any[] = []) {
  return {
    gmpSyncState: {
      findUnique: jest.fn().mockImplementation(({ where: { id } }) => Promise.resolve(states[id] ?? null)),
      upsert: jest.fn().mockResolvedValue({}),
      update: jest.fn().mockResolvedValue({}),
    },
    iPO: {
      findMany: jest.fn().mockResolvedValue(ipos),
      update: jest.fn().mockResolvedValue({}),
    },
  };
}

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
        source: 'IPOGURU',
      },
      {
        slug: undefined,
        name: 'Negative GMP Co',
        gmpPrice: -10,
        gmpPercent: -4.5,
        gmpEstListingPrice: 210,
        source: 'IPOGURU',
      },
    ]);
  });
});

describe('GmpService multi-source aggregator', () => {
  const originalEnv = process.env;
  let fetchSpy: jest.SpyInstance;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      GMP_MULTI_SOURCE_ENABLED: 'true',
      GMP_INTERVAL_MINUTES: '55',
      IPOGURU_API_KEY: '',
    };
    fetchSpy = jest.spyOn(global, 'fetch');
  });

  afterEach(() => {
    process.env = originalEnv;
    fetchSpy.mockRestore();
  });

  it('fetches all 3 HTML sources in parallel and stores the median GMP', async () => {
    const prisma = makePrisma({}, [
      {
        id: 'ipo-1',
        name: 'Example Industries Limited',
        slug: 'example-industries-limited',
        symbol: 'EXAMPLEIND.NS',
        issuePrice: 100,
        priceBand: '₹95 - ₹100',
        metadata: { catalogue: { exchangeSymbol: 'EXAMPLEIND' } },
      },
    ]);

    fetchSpy.mockImplementation(async (url: string) => {
      if (url.includes('ipo360.in')) return { ok: true, status: 200, text: async () => IPO360_FIXTURE };
      if (url.includes('ipomarket.in')) return { ok: true, status: 200, text: async () => IPOMARKET_FIXTURE };
      if (url.includes('ipotrack.in')) return { ok: true, status: 200, text: async () => IPOTRACK_FIXTURE };
      throw new Error(`Unexpected URL: ${url}`);
    });

    const service = new GmpService(prisma as any);
    const now = new Date('2026-12-23T04:30:00Z'); // 10:00 IST
    await service.refreshIfDue(now);

    expect(fetchSpy).toHaveBeenCalledTimes(MULTI_HTML_SOURCES.length);
    expect(prisma.iPO.update).toHaveBeenCalledWith({
      where: { id: 'ipo-1' },
      data: {
        gmpPrice: 14, // median of [10, 14, 16]
        gmpPercent: 14,
        gmpEstListingPrice: 114,
        gmpUpdatedAt: now,
        gmpSource: 'IPO360,IPOMARKET,IPOTRACK',
      },
    });
    expect(prisma.gmpSyncState.update).toHaveBeenCalledWith({
      where: { id: 'multi' },
      data: { lastStatus: 'ok', lastError: null },
    });
  });

  it('continues updating on partial source failure and records partial status', async () => {
    const prisma = makePrisma({}, [
      {
        id: 'ipo-1',
        name: 'Example Industries Limited',
        slug: 'example-industries-limited',
        symbol: 'EXAMPLEIND.NS',
        issuePrice: 100,
        priceBand: '₹95 - ₹100',
        metadata: {},
      },
    ]);

    fetchSpy.mockImplementation(async (url: string) => {
      if (url.includes('ipo360.in')) return { ok: false, status: 503 };
      if (url.includes('ipomarket.in')) return { ok: true, status: 200, text: async () => IPOMARKET_FIXTURE };
      if (url.includes('ipotrack.in')) return { ok: true, status: 200, text: async () => IPOTRACK_FIXTURE };
      throw new Error(`Unexpected URL: ${url}`);
    });

    const service = new GmpService(prisma as any);
    const now = new Date('2026-12-23T04:30:00Z');
    await service.refreshIfDue(now);

    expect(prisma.iPO.update).toHaveBeenCalledWith({
      where: { id: 'ipo-1' },
      data: {
        gmpPrice: 15, // median of [14, 16]
        gmpPercent: 15,
        gmpEstListingPrice: 115,
        gmpUpdatedAt: now,
        gmpSource: 'IPOMARKET,IPOTRACK',
      },
    });
    expect(prisma.gmpSyncState.update).toHaveBeenCalledWith({
      where: { id: 'multi' },
      data: {
        lastStatus: 'partial',
        lastError: expect.stringContaining('IPO360: HTTP 503'),
      },
    });
  });

  it('leaves DB untouched and marks error when all sources fail', async () => {
    const prisma = makePrisma();
    fetchSpy.mockResolvedValue({ ok: false, status: 502 } as any);

    const service = new GmpService(prisma as any);
    await service.refreshIfDue(new Date('2026-12-23T04:30:00Z'));

    expect(prisma.iPO.update).not.toHaveBeenCalled();
    expect(prisma.gmpSyncState.update).toHaveBeenCalledWith({
      where: { id: 'multi' },
      data: {
        lastStatus: 'error',
        lastError: expect.stringContaining('IPO360: HTTP 502'),
      },
    });
  });

  it('skips fetch outside 8 AM - 10 PM IST when recently fetched', async () => {
    const prisma = makePrisma({
      multi: {
        id: 'multi',
        dayKey: '2026-12-22',
        requestsUsed: 5,
        lastFetchedAt: new Date('2026-12-22T17:00:00Z'), // 22:30 IST (only 5h ago)
        lastStatus: 'ok',
      },
    });

    const service = new GmpService(prisma as any);
    // 22:00 UTC == 03:30 IST
    await service.refreshIfDue(new Date('2026-12-22T22:00:00Z'));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('bootstraps once outside window when never fetched before', async () => {
    const prisma = makePrisma({}, []);
    fetchSpy.mockImplementation(async (url: string) => {
      if (url.includes('ipo360.in')) return { ok: true, status: 200, text: async () => IPO360_FIXTURE };
      if (url.includes('ipomarket.in')) return { ok: true, status: 200, text: async () => IPOMARKET_FIXTURE };
      if (url.includes('ipotrack.in')) return { ok: true, status: 200, text: async () => IPOTRACK_FIXTURE };
      throw new Error(`Unexpected URL: ${url}`);
    });

    const service = new GmpService(prisma as any);
    // 22:00 UTC == 03:30 IST
    await service.refreshIfDue(new Date('2026-12-22T22:00:00Z'));
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it('skips fetch when interval has not elapsed', async () => {
    const prisma = makePrisma({
      multi: {
        id: 'multi',
        dayKey: '2026-12-23',
        requestsUsed: 1,
        lastFetchedAt: new Date('2026-12-23T04:00:00Z'),
        lastStatus: 'ok',
      },
    });

    const service = new GmpService(prisma as any);
    // Only 30 minutes elapsed
    await service.refreshIfDue(new Date('2026-12-23T04:30:00Z'));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('merges IPO Guru quotes when API key is configured and quota allows', async () => {
    process.env.IPOGURU_API_KEY = 'guru-key';
    const prisma = makePrisma({}, [
      {
        id: 'ipo-1',
        name: 'Example Industries Limited',
        slug: 'example-industries-limited',
        symbol: 'EXAMPLEIND.NS',
        issuePrice: 100,
        priceBand: '₹95 - ₹100',
        metadata: {},
      },
    ]);

    fetchSpy.mockImplementation(async (url: string) => {
      if (url.includes('ipo360.in')) return { ok: true, status: 200, text: async () => IPO360_FIXTURE };
      if (url.includes('ipomarket.in')) return { ok: true, status: 200, text: async () => IPOMARKET_FIXTURE };
      if (url.includes('ipotrack.in')) return { ok: true, status: 200, text: async () => IPOTRACK_FIXTURE };
      if (url.includes('ipoguru.in')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: [{ name: 'Example Industries Ltd', gmp: { price: 20, percentage: '20%', estimated_listing_price: 120 } }],
          }),
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const service = new GmpService(prisma as any);
    const now = new Date('2026-12-23T04:30:00Z'); // 10:00 IST
    await service.refreshIfDue(now);

    expect(fetchSpy).toHaveBeenCalledTimes(4);
    expect(prisma.iPO.update).toHaveBeenCalledWith({
      where: { id: 'ipo-1' },
      data: {
        gmpPrice: 15, // median of [10, 14, 16, 20]
        gmpPercent: 15,
        gmpEstListingPrice: 115,
        gmpUpdatedAt: now,
        gmpSource: 'IPO360,IPOGURU,IPOMARKET,IPOTRACK',
      },
    });
  });

  it('reports multi-source status from getStatus()', async () => {
    const prisma = makePrisma({
      multi: {
        id: 'multi',
        dayKey: istClock(new Date()).dayKey,
        requestsUsed: 3,
        lastFetchedAt: new Date('2026-12-23T04:30:00Z'),
        lastStatus: 'ok',
        lastError: null,
      },
    });

    const service = new GmpService(prisma as any);
    const status = await service.getStatus();
    expect(status).toEqual(
      expect.objectContaining({
        enabled: true,
        source: 'MULTI',
        requestsUsedToday: 3,
        dailyLimit: null,
        lastStatus: 'ok',
      }),
    );
  });
});

describe('GmpService IPO Guru-only quota & schedule guard', () => {
  const originalEnv = process.env;
  let fetchSpy: jest.SpyInstance;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      GMP_MULTI_SOURCE_ENABLED: 'false',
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
    await service.refreshIfDue(new Date('2026-12-21T22:00:00Z'));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(prisma.gmpSyncState.upsert).not.toHaveBeenCalled();
  });

  it('skips fetch when daily quota is exhausted', async () => {
    const prisma = makePrisma({
      ipoguru: {
        id: 'ipoguru',
        dayKey: '2026-12-21',
        requestsUsed: 10,
        lastFetchedAt: new Date('2026-12-21T03:00:00Z'),
        lastStatus: 'ok',
      },
    });
    const service = new GmpService(prisma as any);
    await service.refreshIfDue(new Date('2026-12-21T05:00:00Z'));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('skips fetch when min interval has not elapsed', async () => {
    const prisma = makePrisma({
      ipoguru: {
        id: 'ipoguru',
        dayKey: '2026-12-21',
        requestsUsed: 2,
        lastFetchedAt: new Date('2026-12-21T04:30:00Z'),
        lastStatus: 'ok',
      },
    });
    const service = new GmpService(prisma as any);
    await service.refreshIfDue(new Date('2026-12-21T05:00:00Z'));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('reserves quota, fetches, and updates matching IPO rows', async () => {
    const prisma = makePrisma({}, [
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
