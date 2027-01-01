import { CatalogueService } from './catalogue.service';
import { ipoLifecycle } from './ipo-lifecycle';
const nse = [
  { company: 'Zetwerk Manufacturing Businesses Limited', symbol: 'ZETWERK', securityType: 'EQ', ipoStartDate: '15-OCT-2026', ipoEndDate: '19-OCT-2026', listingDate: '23-OCT-2026', issuePrice: '151' },
  { companyName: 'BLS Polymers Limited', symbol: 'BLSPOLY', series: 'EQ', issueStartDate: '27-Oct-2026', issueEndDate: '29-Oct-2026', issuePrice: 'Rs.142 to Rs.150' },
];
const html = `<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: {
  closedDataList: [{ companyName: 'Zetwerk', symbol: 'ZETWERK', isSme: false, openingDate: '2026-10-15', closingDate: '2026-10-19', allotmentDate: '2026-10-21', rtaLink: 'https://ipostatus.kfintech.com/' }],
  openDataList: [{ companyName: 'Carver Roboweld', symbol: 'CARVER', isSme: true, bidStartTimestamp: Date.parse('2026-10-28T04:30:00Z'), bidEndTimestamp: Date.parse('2026-10-30T11:30:00Z') }],
} } })}</script>`;

describe('Catalogue synchronization', () => {
  let service: CatalogueService, prisma: any, records: any[];
  const originalFetch = global.fetch;
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-10-28T14:00:00Z'));
    records = [{ id: 'existing-zetwerk', name: nse[0].company, slug: 'zetwerk-manufacturing-businesses-limited', externalId: 'registrar-id', registrar: 'KFINTECH', openDate: new Date('2026-11-10'), closeDate: new Date('2026-11-14'), lotSize: 44, metadata: { keep: 'existing metadata' } }];
    prisma = { iPO: {
      findMany: jest.fn(async () => [...records]),
      update: jest.fn(async ({ where, data }) => { const old = records.find((r) => r.id === where.id); Object.assign(old, Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined))); return old; }),
      create: jest.fn(async ({ data }) => { const created = { id: `new-${records.length}`, ...data }; records.push(created); return created; }),
      updateMany: jest.fn(),
    } };
    service = new CatalogueService(prisma);
    global.fetch = jest.fn(async (url: string) => ({ ok: true, text: async () => url.includes('groww') ? html : JSON.stringify(nse) })) as any;
  });
  afterEach(() => { service.onModuleDestroy(); global.fetch = originalFetch; jest.useRealTimers(); });
  it('repairs original rows preserving identity and discovers open issues idempotently', async () => {
    await service.refreshIfDue();
    const original = records.find((r) => r.id === 'existing-zetwerk');
    expect(original.externalId).toBe('registrar-id');
    expect(original.metadata.keep).toBe('existing metadata');
    expect(original.allotmentDate.toISOString()).toBe('2026-10-21T00:00:00.000Z');
    expect(ipoLifecycle(original)).toBe('CLOSED');
    expect(records.filter((r) => r.name.includes('Zetwerk'))).toHaveLength(1);
    expect(records.filter((r) => ipoLifecycle(r) === 'OPEN').map((r) => r.name).sort()).toEqual(['BLS Polymers Limited', 'Carver Roboweld']);
    expect(service.getStatus().updated).toBe(3);
    await service.refreshIfDue(true);
    expect(prisma.iPO.create).toHaveBeenCalledTimes(2);
  });
  it('retains data if all feeds fail and reports the failure', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('offline'));
    await service.refreshIfDue();
    expect(prisma.iPO.update).not.toHaveBeenCalled();
    expect(prisma.iPO.create).not.toHaveBeenCalled();
    expect(prisma.iPO.updateMany).not.toHaveBeenCalled();
    expect(service.getStatus().errors[0]).toContain('offline');
    expect(service.getStatus().lastSuccessAt).toBeNull();
  });
  it('uses available sources when another fails', async () => {
    global.fetch = jest.fn(async (url: string) => {
      if (url.includes('nseindia')) throw new Error('timeout');
      if (url.includes('ipos.markets')) return { ok: false, status: 404, text: async () => '' };
      return { ok: true, text: async () => html };
    }) as any;
    await service.refreshIfDue();
    expect(service.getStatus().sources).toEqual(['https://groww.in/ipo']);
    expect(service.getStatus().errors).toHaveLength(3);
    expect(records.some((r) => r.name === 'Carver Roboweld')).toBe(true);
  });
  it('coalesces concurrent requests and respects refresh interval', async () => {
    // 4 catalogue feeds + 2 NSE ipo-active-category calls (BLSPOLY + ZETWERK) + 3 ipos.markets calls (BLSPOLY, CARVER, ZETWERK)
    await Promise.all([service.refreshIfDue(), service.refreshIfDue(), service.refreshIfDue()]);
    expect(global.fetch).toHaveBeenCalledTimes(9);
    await service.refreshIfDue();
    expect(global.fetch).toHaveBeenCalledTimes(9);
    // 16 min later: BLSPOLY + CARVER are due again; ZETWERK has no snapshot & is finalized-window so backs off 24h.
    // 4 catalogue feeds + 1 NSE (BLSPOLY) + 2 ipos.markets (BLSPOLY, CARVER) = +7 calls.
    jest.setSystemTime(new Date('2026-10-28T14:16:00Z'));
    await service.refreshIfDue();
    expect(global.fetch).toHaveBeenCalledTimes(16);
  });
});

describe('catalogue authority across refresh cycles', () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; });
  it('keeps exchange dates, board and verification time during an exchange outage, then accepts a newer exchange schedule', async () => {
    const old: any = { id: 'issue', name: 'Example Limited', symbol: 'EXAMPLE.NS', issueType: 'MAINBOARD',
      openDate: new Date('2026-10-28'), closeDate: new Date('2026-10-30'), listingDate: new Date('2026-11-03'),
      metadata: { catalogue: { source: 'https://www.nseindia.com/api/ipo-current-issue', verifiedAt: '2026-10-28T00:00:00Z' } } };
    const prisma: any = { iPO: { findMany: async () => [old], updateMany: async () => ({}),
      update: async ({ data }) => Object.assign(old, Object.fromEntries(Object.entries(data).filter(([,v]) => v !== undefined))) } };
    const groww = `<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { openDataList: [{
      companyName: 'Example', symbol: 'EXAMPLE', isSme: true, openingDate: '2026-11-01', closingDate: '2026-11-03',
    }] } } })}</script>`;
    let nseDown = true;
    global.fetch = jest.fn(async (url: string) => {
      if (url.includes('groww')) return { ok: true, text: async () => groww };
      if (nseDown) throw new Error('offline');
      return { ok: true, text: async () => JSON.stringify([{ companyName: 'Example Limited', symbol: 'EXAMPLE',
        series: 'EQ', issueStartDate: '28-Oct-2026', issueEndDate: '31-Oct-2026' }]) };
    }) as any;
    const service = new CatalogueService(prisma);
    await service.refreshIfDue(true);
    expect(old.issueType).toBe('MAINBOARD');
    expect(old.openDate.toISOString()).toBe('2026-10-28T00:00:00.000Z');
    expect(old.closeDate.toISOString()).toBe('2026-10-30T00:00:00.000Z');
    expect(old.metadata.catalogue.verifiedAt).toBe('2026-10-28T00:00:00Z');
    expect(old.metadata.catalogue.exchangeVerified).toBe(true);
    nseDown = false;
    await service.refreshIfDue(true);
    expect(old.closeDate.toISOString()).toBe('2026-10-31T00:00:00.000Z');
  });

  it('backfills missing issueSize from Groww detail page even if recently checked', async () => {
    const old: any = {
      id: 'issue-size-backfill',
      name: 'Example Limited',
      symbol: 'EXAMPLE.NS',
      issueType: 'MAINBOARD',
      openDate: new Date('2026-10-28'),
      closeDate: new Date('2026-10-30'),
      issueSize: null,
      metadata: {
        catalogue: {
          detailsCheckedAt: '2026-10-28T13:00:00Z',
          issueSizeChecked: false,
        },
      },
    };
    const prisma: any = {
      iPO: {
        findMany: async () => [old],
        updateMany: async () => ({}),
        update: async ({ data }) => Object.assign(old, Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined))),
      },
    };
    const listHtml = `<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { openDataList: [{
      companyName: 'Example Limited', symbol: 'EXAMPLE', isSme: false, searchId: 'example-ipo', openingDate: '2026-10-28', closingDate: '2026-10-30',
    }] } } })}</script>`;
    const detailHtml = `<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { ipoData: {
      symbol: 'EXAMPLE', lotSize: 18, issueSize: 3067200000,
    } } } })}</script>`;
    global.fetch = jest.fn(async (url: string) => {
      if (url.includes('/ipo/example-ipo')) return { ok: true, text: async () => detailHtml };
      if (url.includes('groww')) return { ok: true, text: async () => listHtml };
      throw new Error('offline');
    }) as any;
    const service = new CatalogueService(prisma);
    jest.useFakeTimers().setSystemTime(new Date('2026-10-28T14:00:00Z'));
    try {
      await service.refreshIfDue(true);
      expect(old.issueSize).toBe(3067200000);
      expect(old.metadata.catalogue.issueSizeChecked).toBe(true);
    } finally {
      service.onModuleDestroy();
      jest.useRealTimers();
    }
  });

  it('backfills missing financials from Groww detail page even if recently checked and preserves existing data', async () => {
    const old: any = {
      id: 'financials-backfill',
      name: 'Fin Example Limited',
      symbol: 'FINEX.NS',
      issueType: 'MAINBOARD',
      openDate: new Date('2026-10-28'),
      closeDate: new Date('2026-10-30'),
      issueSize: 3067200000,
      metadata: {
        catalogue: {
          detailsCheckedAt: '2026-10-28T13:50:00Z',
          issueSizeChecked: true,
          financialsChecked: false,
        },
      },
    };
    const prisma: any = {
      iPO: {
        findMany: async () => [old],
        updateMany: async () => ({}),
        update: async ({ data }) => Object.assign(old, Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined))),
      },
    };
    const listHtml = `<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { openDataList: [{
      companyName: 'Fin Example Limited', symbol: 'FINEX', isSme: false, searchId: 'finex-ipo', openingDate: '2026-10-28', closingDate: '2026-10-30',
    }] } } })}</script>`;
    let detailFinancials: any[] = [
      { title: 'Revenue', yearly: { '2024': 100, '2025': 150 } },
      { title: 'Total Assets', yearly: { '2024': 200, '2025': 260 } },
      { title: 'Profit', yearly: { '2024': 12.5, '2025': 25.0 } },
    ];
    global.fetch = jest.fn(async (url: string) => {
      if (url.includes('/ipo/finex-ipo')) {
        return {
          ok: true,
          text: async () => `<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { ipoData: {
            symbol: 'FINEX', lotSize: 18, issueSize: 3067200000, financials: detailFinancials,
          } } } })}</script>`,
        };
      }
      if (url.includes('groww')) return { ok: true, text: async () => listHtml };
      throw new Error('offline');
    }) as any;
    const service = new CatalogueService(prisma);
    jest.useFakeTimers().setSystemTime(new Date('2026-10-28T14:00:00Z'));
    try {
      await service.refreshIfDue(true);
      expect(old.metadata.catalogue.financialsChecked).toBe(true);
      expect(old.metadata.financials.years).toEqual([
        { year: '2024', revenue: 100, profit: 12.5, totalAssets: 200 },
        { year: '2025', revenue: 150, profit: 25, totalAssets: 260 },
      ]);

      // Subsequent empty payload does not wipe previously stored financials
      detailFinancials = [];
      jest.setSystemTime(new Date('2026-10-29T15:00:00Z'));
      await service.refreshIfDue(true);
      expect(old.metadata.financials.years).toHaveLength(2);
    } finally {
      service.onModuleDestroy();
      jest.useRealTimers();
    }
  });

  it('uses NSE active category for open Mainboard, falls back to Groww on all-zero NSE, and freezes closed snapshots', async () => {
    const mainboard: any = {
      id: 'mb-1', name: 'Mainboard Co', symbol: 'MAINCO.NS', issueType: 'MAINBOARD',
      openDate: new Date('2026-10-27'), closeDate: new Date('2026-10-29'),
      issueSize: 100000000,
      metadata: { catalogue: { detailsCheckedAt: '2026-10-28T13:50:00Z', issueSizeChecked: true } },
    };
    const sme: any = {
      id: 'sme-1', name: 'SME Co', symbol: 'SMECO.NS', issueType: 'SME',
      openDate: new Date('2026-10-27'), closeDate: new Date('2026-10-29'),
      issueSize: 50000000,
      metadata: { catalogue: { detailsCheckedAt: '2026-10-28T13:50:00Z', issueSizeChecked: true } },
    };
    const prisma: any = {
      iPO: {
        findMany: async () => [mainboard, sme],
        updateMany: async () => ({}),
        update: async ({ where, data }) => {
          const target = where.id === 'mb-1' ? mainboard : sme;
          return Object.assign(target, Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)));
        },
      },
    };
    const growwList = `<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { openDataList: [
      { companyName: 'Mainboard Co', symbol: 'MAINCO', isSme: false, searchId: 'mainco-ipo', openingDate: '2026-10-27', closingDate: '2026-10-29' },
      { companyName: 'SME Co', symbol: 'SMECO', isSme: true, searchId: 'smeco-ipo', openingDate: '2026-10-27', closingDate: '2026-10-29' },
    ] } } })}</script>`;
    const nseCurrent = [
      { companyName: 'Mainboard Co', symbol: 'MAINCO', series: 'EQ', issueStartDate: '27-Oct-2026', issueEndDate: '29-Oct-2026' },
      { companyName: 'SME Co', symbol: 'SMECO', series: 'SME', issueStartDate: '27-Oct-2026', issueEndDate: '29-Oct-2026' },
    ];
    const nseCatMain = {
      updateTime: 'Updated as on 28-Oct-2026 15:00:00',
      dataList: [
        { srNo: '1', category: 'Qualified Institutional Buyers(QIBs)', noOfShareOffered: '100', noOfSharesBid: '500', noOfTotalMeant: '5.0' },
        { srNo: '2.1', category: 'Non Institutional Investors(Bid amount of more than Ten Lakh Rupees)', noOfShareOffered: '50', noOfSharesBid: '150', noOfTotalMeant: '3.0' },
        { srNo: '3', category: 'Retail Individual Investors(RIIs)', noOfShareOffered: '200', noOfSharesBid: '400', noOfTotalMeant: '2.0' },
        { srNo: null, category: 'Total', noOfShareOffered: '350', noOfSharesBid: '1050', noOfTotalMeant: '3.0' },
      ],
    };
    const growwSmeDetail = `<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { ipoData: {
      symbol: 'SMECO',
      subscriptionUpdatedAt: '2026-10-28T15:05:00',
      subscriptionRates: [
        { category: 'QIB', subscriptionRate: 1.5 },
        { category: 'RETAIL', subscriptionRate: 2.25 },
        { category: 'TOTAL', subscriptionRate: 1.9 },
      ],
    } } } })}</script>`;
    const growwMainFallback = `<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { ipoData: {
      symbol: 'MAINCO',
      subscriptionUpdatedAt: '2026-10-28T15:06:00',
      subscriptionRates: [{ category: 'TOTAL', subscriptionRate: 4.2 }],
    } } } })}</script>`;

    let mainReturnsZero = false;
    let growwMainUpdatedAt = '2026-10-28T14:50:00';
    let nseCatCalls = 0;
    global.fetch = jest.fn(async (url: string) => {
      if (url.includes('ipo-active-category?symbol=MAINCO')) {
        nseCatCalls++;
        return {
          ok: true,
          text: async () => JSON.stringify(mainReturnsZero ? { dataList: [{ srNo: '1', category: 'Qualified Institutional Buyers(QIBs)', noOfSharesBid: '999', noOfTotalMeant: '0.00' }] } : nseCatMain),
        };
      }
      if (url.includes('ipos.markets')) return { ok: false, status: 404, text: async () => '' };
      if (url.includes('/ipo/smeco-ipo')) return { ok: true, text: async () => growwSmeDetail };
      if (url.includes('/ipo/mainco-ipo')) {
        const html = `<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { ipoData: {
          symbol: 'MAINCO',
          subscriptionUpdatedAt: growwMainUpdatedAt,
          subscriptionRates: [{ category: 'TOTAL', subscriptionRate: 4.2 }],
        } } } })}</script>`;
        return { ok: true, text: async () => html };
      }
      if (url.includes('groww')) return { ok: true, text: async () => growwList };
      return { ok: true, text: async () => JSON.stringify(nseCurrent) };
    }) as any;

    const service = new CatalogueService(prisma);
    jest.useFakeTimers().setSystemTime(new Date('2026-10-28T10:00:00Z'));
    try {
      await service.refreshIfDue(true);
      expect(mainboard.metadata.subscription).toMatchObject({ source: 'NSE', totalTimes: 3, final: false });
      expect(mainboard.metadata.subscription.categories.map((c: any) => c.key)).toEqual(['QIB', 'BNII', 'RETAIL', 'TOTAL']);
      expect(sme.metadata.subscription).toMatchObject({ source: 'GROWW', totalTimes: 1.9, final: false });

      // Groww fallback only 6 min newer does NOT flicker away a richer NSE snapshot.
      mainReturnsZero = true;
      growwMainUpdatedAt = '2026-10-28T15:06:00';
      jest.setSystemTime(new Date('2026-10-28T10:20:00Z'));
      await service.refreshIfDue(true);
      expect(mainboard.metadata.subscription).toMatchObject({ source: 'NSE', totalTimes: 3, final: false });

      // Groww fallback 2h+ newer replaces a genuinely stale NSE snapshot.
      growwMainUpdatedAt = '2026-10-28T17:10:00';
      jest.setSystemTime(new Date('2026-10-28T11:45:00Z'));
      await service.refreshIfDue(true);
      expect(mainboard.metadata.subscription).toMatchObject({ source: 'GROWW', totalTimes: 4.2, final: false });

      // 30 min after close (17:30 IST on 29 Oct): still within 6h reconciliation window -> NOT frozen yet!
      mainReturnsZero = false;
      jest.setSystemTime(new Date('2026-10-29T12:00:00Z'));
      await service.refreshIfDue(true);
      expect(mainboard.metadata.subscription).toMatchObject({ source: 'NSE', final: false });
      expect(sme.metadata.subscription).toMatchObject({ source: 'GROWW', final: false });

      // >6h after close (23:30 IST on 29 Oct): fetch final snapshot, freeze final: true, then stop calling NSE.
      jest.setSystemTime(new Date('2026-10-29T18:00:00Z'));
      await service.refreshIfDue(true);
      expect(mainboard.metadata.subscription).toMatchObject({ source: 'NSE', final: true });
      expect(sme.metadata.subscription).toMatchObject({ source: 'GROWW', final: true });
      const callsAfterFreeze = nseCatCalls;
      jest.setSystemTime(new Date('2026-10-31T10:00:00Z'));
      await service.refreshIfDue(true);
      expect(nseCatCalls).toBe(callsAfterFreeze);
    } finally {
      service.onModuleDestroy();
      jest.useRealTimers();
    }
  });

  it('uses IPO Guru v3 subscription for SME without hitting Groww detail for subscription and prefers NSE for Mainboard', async () => {
    const originalEnv = process.env;
    process.env = {
      ...originalEnv,
      IPOGURU_API_KEY: 'guru-v3-key',
      IPOGURU_DAILY_LIMIT: '10',
      IPOGURU_MIN_INTERVAL_MINUTES: '55',
    };
    const { IpoGuruSubscriptionService } = await import('./ipoguru-subscription.service');

    const mainboard: any = {
      id: 'mb-1', name: 'Oswal Cables Limited', symbol: 'OSWALCABLE.NS', issueType: 'MAINBOARD',
      openDate: new Date('2026-12-28'), closeDate: new Date('2026-12-30'),
      issueSize: 4350000000,
      metadata: { catalogue: { detailsCheckedAt: '2026-12-29T04:00:00Z', issueSizeChecked: true, financialsChecked: true }, financials: { source: 'GROWW', unit: 'CR', years: [{ year: '2025', revenue: 1, profit: 1, totalAssets: 1 }], checkedAt: '2026-12-29T04:00:00Z' } },
    };
    const sme: any = {
      id: 'sme-1', name: 'Conceptia Technologies Limited', symbol: 'CONCEPTIA.NS', issueType: 'SME',
      openDate: new Date('2026-12-28'), closeDate: new Date('2026-12-30'),
      issueSize: 210700000,
      metadata: { catalogue: { detailsCheckedAt: '2026-12-29T04:00:00Z', issueSizeChecked: true, financialsChecked: true }, financials: { source: 'GROWW', unit: 'CR', years: [{ year: '2025', revenue: 1, profit: 1, totalAssets: 1 }], checkedAt: '2026-12-29T04:00:00Z' } },
    };
    const prisma: any = {
      iPO: {
        findMany: async () => [mainboard, sme],
        updateMany: async () => ({}),
        update: async ({ where, data }: any) => {
          const target = where.id === 'mb-1' ? mainboard : sme;
          return Object.assign(target, Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)));
        },
      },
      gmpSyncState: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const growwList = `<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { openDataList: [
      { companyName: 'Oswal Cables Limited', symbol: 'OSWALCABLE', isSme: false, searchId: 'oswal-cables-ipo', openingDate: '2026-12-28', closingDate: '2026-12-30' },
      { companyName: 'Conceptia Technologies Limited', symbol: 'CONCEPTIA', isSme: true, searchId: 'conceptia-sme-ipo', openingDate: '2026-12-28', closingDate: '2026-12-30' },
    ] } } })}</script>`;
    const nseCurrent = [
      { companyName: 'Oswal Cables Limited', symbol: 'OSWALCABLE', series: 'EQ', issueStartDate: '28-Dec-2026', issueEndDate: '30-Dec-2026' },
      { companyName: 'Conceptia Technologies Limited', symbol: 'CONCEPTIA', series: 'SME', issueStartDate: '28-Dec-2026', issueEndDate: '30-Dec-2026' },
    ];
    const nseCatMain = {
      updateTime: 'Updated as on 29-Dec-2026 11:00:00',
      dataList: [
        { srNo: '1', category: 'Qualified Institutional Buyers(QIBs)', noOfTotalMeant: '1.4' },
        { srNo: null, category: 'Total', noOfTotalMeant: '5.5' },
      ],
    };

    const calledUrls: string[] = [];
    global.fetch = jest.fn(async (url: string, init?: any) => {
      calledUrls.push(url);
      if (url.includes('ipo-active-category?symbol=OSWALCABLE')) {
        return { ok: true, text: async () => JSON.stringify(nseCatMain) };
      }
      if (url === 'https://www.ipoguru.in/api/v3/sme-ipos?status=open') {
        expect(init?.headers?.Authorization).toBe('Bearer guru-v3-key');
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: [
              {
                slug: 'conceptia-technologies-sme-ipo',
                name: 'Conceptia Technologies',
                board: 'sme',
                status: 'open',
                open_date: '2026-12-28',
                close_date: '2026-12-30',
                nse_symbol: null,
                total_times: 10.5,
                qib_times: 2.1,
                nii_times: 15.0,
                retail_times: 12.4,
                updated_at: '2026-12-29T11:05:00+05:30',
              },
            ],
            meta: { data_updated_at: '2026-12-29T11:10:00+05:30' },
          }),
        };
      }
      if (url.includes('ipos.markets')) return { ok: false, status: 404, text: async () => '' };
      if (url.includes('/ipo/conceptia-sme-ipo')) {
        throw new Error('Should not hit Groww detail when IPO Guru already supplied SME subscription');
      }
      if (url.includes('groww')) return { ok: true, text: async () => growwList };
      return { ok: true, text: async () => JSON.stringify(nseCurrent) };
    }) as any;

    const ipoGuru = new IpoGuruSubscriptionService(prisma);
    const service = new CatalogueService(prisma, undefined, ipoGuru);
    jest.useFakeTimers().setSystemTime(new Date('2026-12-29T05:45:00Z')); // 11:15 IST
    try {
      await service.refreshIfDue(true);
      expect(mainboard.metadata.subscription).toMatchObject({ source: 'NSE', totalTimes: 5.5, final: false });
      expect(sme.metadata.subscription).toMatchObject({ source: 'IPOGURU', totalTimes: 10.5, final: false });
      expect(sme.metadata.subscription.categories.map((c: any) => c.key)).toEqual(['QIB', 'NII', 'RETAIL', 'TOTAL']);
      // Mainboard NSE succeeded, so IPO Guru should NOT spend a request on mainboard-ipos!
      expect(calledUrls.some((u) => u.includes('/api/v3/mainboard-ipos'))).toBe(false);
      expect(calledUrls).toContain('https://www.ipoguru.in/api/v3/sme-ipos?status=open');
      expect(calledUrls.some((u) => u.includes('/ipo/conceptia-sme-ipo'))).toBe(false);
    } finally {
      service.onModuleDestroy();
      process.env = originalEnv;
      jest.useRealTimers();
    }
  });

  it('uses nseindia.in, enriches IPO Guru SME with ipos.markets applications, and preserves the 3:00 PM closing-day snapshot', async () => {
    const originalEnv = process.env;
    process.env = {
      ...originalEnv,
      IPOGURU_API_KEY: 'guru-v3-key',
      IPOGURU_DAILY_LIMIT: '10',
      IPOGURU_MIN_INTERVAL_MINUTES: '55',
      IPOGURU_NON_CLOSE_INTERVAL_MINUTES: '120',
      IPOGURU_CLOSE_PEAK_INTERVAL_MINUTES: '30',
    };
    const { IpoGuruSubscriptionService } = await import('./ipoguru-subscription.service');

    const sme: any = {
      id: 'sme-3pm', name: 'Conceptia Technologies Limited', symbol: 'CONCEPTIA.NS', issueType: 'SME',
      openDate: new Date('2026-12-28'), closeDate: new Date('2026-12-30'),
      issueSize: 210700000,
      metadata: {
        catalogue: { detailsCheckedAt: '2026-12-30T04:00:00Z', issueSizeChecked: true, financialsChecked: true },
        financials: { source: 'GROWW', unit: 'CR', years: [{ year: '2025', revenue: 1, profit: 1, totalAssets: 1 }], checkedAt: '2026-12-30T04:00:00Z' },
      },
    };
    const prisma: any = {
      iPO: {
        findMany: async () => [sme],
        updateMany: async () => ({}),
        update: async ({ data }: any) => Object.assign(sme, Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined))),
      },
      gmpSyncState: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const growwList = `<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { openDataList: [
      { companyName: 'Conceptia Technologies Limited', symbol: 'CONCEPTIA', isSme: true, searchId: 'conceptia-sme-ipo', openingDate: '2026-12-28', closingDate: '2026-12-30' },
    ] } } })}</script>`;
    const nseCurrent = [
      { companyName: 'Conceptia Technologies Limited', symbol: 'CONCEPTIA', series: 'SME', issueStartDate: '28-Dec-2026', issueEndDate: '30-Dec-2026' },
    ];
    let ipoGuruTotal = 412.5;
    let ipoGuruEnabled = true;
    const seenUrls: Array<{ url: string; referer?: string }> = [];

    global.fetch = jest.fn(async (url: string, init?: any) => {
      seenUrls.push({ url, referer: init?.headers?.Referer });
      if (url.includes('ipos.markets/api/v1/subscription/CONCEPTIA.json')) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            symbol: 'CONCEPTIA',
            as_of: '2026-12-30T09:30:00Z',
            final: false,
            basis: 'exact',
            total_offered: 1865600,
            total_bid: 900000000,
            total_times: 482.42,
            categories: {
              QIB: { offered: null, bid: 50000000, times: null, applications: 42 },
              NII: { offered: null, bid: 350000000, times: null, applications: 12000 },
              RII: { offered: null, bid: 500000000, times: null, applications: 95000 },
            },
          }),
        };
      }
      if (url === 'https://www.ipoguru.in/api/v3/sme-ipos?status=open') {
        if (!ipoGuruEnabled) return { ok: false, status: 503 };
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: [{
              slug: 'conceptia-technologies-sme-ipo',
              name: 'Conceptia Technologies',
              board: 'sme',
              status: 'open',
              open_date: '2026-12-28',
              close_date: '2026-12-30',
              total_times: ipoGuruTotal,
              qib_times: 110.2,
              nii_times: 680.4,
              retail_times: 520.0,
              updated_at: '2026-12-30T15:00:00+05:30',
            }],
          }),
        };
      }
      if (url.includes('groww')) return { ok: true, text: async () => growwList };
      return { ok: true, text: async () => JSON.stringify(nseCurrent) };
    }) as any;

    const ipoGuru = new IpoGuruSubscriptionService(prisma);
    const service = new CatalogueService(prisma, undefined, ipoGuru);
    jest.useFakeTimers().setSystemTime(new Date('2026-12-30T09:30:00Z')); // 15:00 IST on closeDate!
    try {
      await service.refreshIfDue(true);
      expect(seenUrls.some((s) => s.url === 'https://www.nseindia.in/api/ipo-current-issue' && s.referer === 'https://www.nseindia.in/')).toBe(true);
      expect(sme.metadata.subscription).toMatchObject({ source: 'IPOGURU', totalTimes: 412.5, final: false });
      // Enriched with ipos.markets applications & sharesBid without losing IPOGURU times!
      expect(sme.metadata.subscription.categories.find((c: any) => c.key === 'RETAIL')).toMatchObject({
        times: 520,
        sharesBid: 500000000,
        applications: 95000,
      });
      expect(sme.metadata.subscription.categories.find((c: any) => c.key === 'TOTAL')).toMatchObject({
        times: 412.5,
        sharesOffered: 1865600,
        sharesBid: 900000000,
        applications: 107042,
      });
      expect(sme.metadata.subscriptionAt3pm).toMatchObject({
        source: 'IPOGURU',
        totalTimes: 412.5,
        closeDate: '2026-12-30',
        capturedAt: '2026-12-30T09:30:00.000Z',
      });

      // 15:15 IST on same close day: exact 15:00 snapshot MUST be preserved (closer to 15:00)!
      ipoGuruTotal = 600.0;
      jest.setSystemTime(new Date('2026-12-30T09:45:00Z'));
      await service.refreshIfDue(true);
      expect(sme.metadata.subscriptionAt3pm.totalTimes).toBe(412.5);
      expect(sme.metadata.subscriptionAt3pm.capturedAt).toBe('2026-12-30T09:30:00.000Z');
      // And ipos.markets standalone (when IPO Guru fails) never creates fake 0.00x SME category rows
      ipoGuruEnabled = false;
      sme.metadata.subscription = undefined;
      jest.setSystemTime(new Date('2026-12-30T10:05:00Z')); // 15:35 IST
      await service.refreshIfDue(true);
      expect(sme.metadata.subscription).toMatchObject({ source: 'IPOS_MARKETS', totalTimes: 482.42 });
      expect(sme.metadata.subscription.categories.map((c: any) => c.key)).toEqual(['TOTAL']);
    } finally {
      service.onModuleDestroy();
      process.env = originalEnv;
      jest.useRealTimers();
    }
  });
});
