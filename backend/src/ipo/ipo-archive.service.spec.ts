import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CatalogueService } from './catalogue.service';
import { IpoArchiveService, REGIME_SYMBOL_INDIAVIX, REGIME_SYMBOL_NIFTY50 } from './ipo-archive.service';
import { MarketPriceService } from './market-price.service';
import {
  attachPeerListingMomentum,
  buildFeatureRow,
  computeBiddingDay,
  FEATURE_COLUMNS,
  flattenSubscriptionCategories,
  istDayDate,
  parsePriceBandBounds,
  toCsv,
} from './ml-dataset';

describe('ml-dataset helpers', () => {
  it('computes IST calendar day dates and biddingDay', () => {
    expect(istDayDate(new Date('2026-10-27T20:00:00Z')).toISOString()).toBe('2026-10-28T00:00:00.000Z');
    const open = new Date('2026-10-27T00:00:00Z');
    const close = new Date('2026-10-29T00:00:00Z');
    expect(computeBiddingDay(new Date('2026-10-26T00:00:00Z'), open, close)).toBeNull();
    expect(computeBiddingDay(new Date('2026-10-27T00:00:00Z'), open, close)).toBe(1);
    expect(computeBiddingDay(new Date('2026-10-29T00:00:00Z'), open, close)).toBe(3);
    expect(computeBiddingDay(new Date('2026-10-30T00:00:00Z'), open, close)).toBeNull();
  });

  it('flattens subscription categories and parses price band bounds', () => {
    const flat = flattenSubscriptionCategories({
      source: 'NSE',
      totalTimes: 12.5,
      updatedAt: '2026-10-29T13:30:00Z',
      checkedAt: '2026-10-29T13:35:00Z',
      categories: [
        { key: 'QIB', label: 'QIB', times: 20, sharesOffered: 1000, sharesBid: 20000 },
        { key: 'BNII', label: 'bNII', times: 15, sharesOffered: 500, sharesBid: 7500 },
        { key: 'RETAIL', label: 'Retail', times: 6.2, sharesOffered: 2000, sharesBid: 12400 },
        { key: 'TOTAL', label: 'Total', times: 12.5, sharesOffered: 3500, sharesBid: 43750 },
      ],
    });
    expect(flat.totalTimes).toBe(12.5);
    expect(flat.qibSharesBid).toBe(20000);
    expect(flat.bniiTimes).toBe(15);
    expect(flat.sniiTimes).toBeNull();
    expect(flat.retailSharesOffered).toBe(2000);

    expect(parsePriceBandBounds('₹95 - ₹100', null)).toEqual({ low: 95, high: 100 });
    expect(parsePriceBandBounds('₹1,050 - ₹1,100', 1100)).toEqual({ low: 1050, high: 1100 });
    expect(parsePriceBandBounds(null, 250)).toEqual({ low: 250, high: 250 });
  });

  it('serializes RFC 4180 CSV with date formatting and header-only empty exports', () => {
    expect(toCsv([], ['a', 'b'])).toBe('a,b\n');
    const csv = toCsv(
      [{ name: 'Acme, "India" Ltd', date: new Date('2026-10-28T00:00:00Z'), note: 'line1\nline2', empty: null }],
      ['name', 'date', 'note', 'empty'],
    );
    expect(csv).toBe('name,date,note,empty\n"Acme, ""India"" Ltd",2026-10-28,"line1\nline2",\n');
  });

  it('builds a leak-free listing-gain feature row with demand ratios, regime as-of closeDate, and no GMP', () => {
    const niftySeries = Array.from({ length: 22 }, (_, i) => ({
      tradeDate: new Date(Date.UTC(2026, 9, 8 + i)),
      // Day 21 (2026-10-29) = closeDate => close 22000; 5d earlier (idx 16) => 20000; 20d earlier (idx 1) => 19000? wait: linear +100/day
      close: 20000 + i * 100,
    }));
    // Add a post-close rally that must be ignored!
    niftySeries.push({ tradeDate: new Date(Date.UTC(2026, 10, 2)), close: 99999 });

    const row = buildFeatureRow(
      {
        id: 'ipo-1',
        externalId: '123',
        name: 'Example Co',
        slug: 'example-co',
        symbol: 'EXCO.NS',
        issueType: 'MAINBOARD',
        registrar: 'KFINTECH',
        openDate: new Date('2026-10-27T00:00:00Z'),
        closeDate: new Date('2026-10-29T00:00:00Z'),
        allotmentDate: new Date('2026-10-30T00:00:00Z'),
        listingDate: new Date('2026-11-03T00:00:00Z'),
        priceBand: '₹95 - ₹100',
        issuePrice: 100,
        lotSize: 150,
        issueSize: 5_000_000_000,
        listingPrice: 120,
        currentPrice: 135,
      },
      [
        {
          snapshotDate: new Date('2026-10-27T00:00:00Z'), biddingDay: 1, source: 'NSE', isFinal: false,
          totalTimes: 1.5, qibTimes: 0.2, niiTimes: 1.1, bniiTimes: null, sniiTimes: null, retailTimes: 2.5,
          employeeTimes: null, shareholderTimes: null, totalSharesOffered: 1000, totalSharesBid: 1500,
        },
        {
          snapshotDate: new Date('2026-10-28T00:00:00Z'), biddingDay: 2, source: 'NSE', isFinal: false,
          totalTimes: 5, qibTimes: 4, niiTimes: 6, bniiTimes: null, sniiTimes: null, retailTimes: 5,
          employeeTimes: null, shareholderTimes: null, totalSharesOffered: 1000, totalSharesBid: 5000,
        },
        {
          snapshotDate: new Date('2026-10-29T00:00:00Z'), biddingDay: 3, source: 'NSE', isFinal: true,
          totalTimes: 25, qibTimes: 40, niiTimes: 30, bniiTimes: 35, sniiTimes: 20, retailTimes: 10,
          employeeTimes: 2, shareholderTimes: null, totalSharesOffered: 1000, totalSharesBid: 25000,
          qibSharesBid: 12500, niiSharesBid: 7500, bniiSharesBid: 5000, sniiSharesBid: 2500, retailSharesBid: 5000,
        },
      ],
      [
        { tradeDate: new Date('2026-11-03T00:00:00Z'), daysSinceListing: 0, open: 120, high: 128, low: 115, close: 126, volume: 100000 },
        { tradeDate: new Date('2026-11-10T00:00:00Z'), daysSinceListing: 7, open: 126, high: 132, low: 124, close: 130, volume: 50000 },
        { tradeDate: new Date('2026-12-03T00:00:00Z'), daysSinceListing: 30, open: 130, high: 145, low: 128, close: 140, volume: 40000 },
      ],
      [
        { fiscalYear: '2024', revenueCr: 100, profitCr: 10, totalAssetsCr: 200 },
        { fiscalYear: '2025', revenueCr: 150, profitCr: 30, totalAssetsCr: 250 },
      ],
      {
        nifty50: niftySeries,
        indiaVix: [
          { tradeDate: new Date('2026-10-29T00:00:00Z'), close: 13.5 },
          { tradeDate: new Date('2026-11-02T00:00:00Z'), close: 30.0 },
        ],
      },
    );

    expect(row.openMonth).toBe(10);
    expect(row.issueDurationDays).toBe(3);
    expect(row.daysCloseToList).toBe(5);
    expect(row.priceBandWidthPct).toBe(5.26);
    expect(row.minInvestment).toBe(15000);
    expect(row.issueSizeCr).toBe(500);
    expect(row.finRevenueGrowthPct).toBe(50);
    expect(row.finProfitGrowthPct).toBe(200);
    expect(row.finAssetGrowthPct).toBe(25);
    expect(row.finProfitMarginPct).toBe(20);
    expect(row.finReturnOnAssetsPct).toBe(12);
    expect(row.subDay3SurgeRatio).toBe(5);
    expect(row.subQibDay3SurgeRatio).toBe(10);
    expect(row.subQibToRetailRatio).toBe(4);
    expect(row.subQibShareOfDemand).toBe(0.5);
    expect(row.subNiiShareOfDemand).toBe(0.3);
    expect(row.subRetailShareOfDemand).toBe(0.2);
    expect(row.subFinalBidValueCr).toBe(0.25);
    expect(row.mkt_niftyCloseAtClose).toBe(22100);
    expect(row.mkt_nifty5dRetPct).toBe(2.31);
    expect(row.mkt_nifty20dRetPct).toBe(9.95);
    expect(row.mkt_vixAtClose).toBe(13.5);
    expect(row.target_listingOpenGainPct).toBe(20);
    expect(row.target_listingCloseGainPct).toBe(26);
    expect(row.target_listingDayIntradayPct).toBe(5);
    expect(row.target_isPositiveListing).toBe(1);
    expect(row.target_closeD7GainPct).toBe(30);
    expect(row.target_closeD30GainPct).toBe(40);
    expect(row.target_closeD90GainPct).toBeNull();
    expect(row.target_currentGainPct).toBe(35);
    expect(FEATURE_COLUMNS.some((col) => col.toLowerCase().includes('gmp'))).toBe(false);
    expect(FEATURE_COLUMNS.every((col) => col in row)).toBe(true);
  });

  it('attaches leak-free peer momentum from up to 5 IPOs listed strictly before closeDate', () => {
    const out = attachPeerListingMomentum([
      { ipoId: 'a', closeDate: '2026-01-03', listingDate: '2026-01-08', target_listingOpenGainPct: 10 },
      { ipoId: 'b', closeDate: '2026-01-06', listingDate: '2026-01-11', target_listingOpenGainPct: -5 },
      { ipoId: 'c', closeDate: '2026-01-10', listingDate: '2026-01-15', target_listingOpenGainPct: 20 },
      { ipoId: 'd', closeDate: '2026-01-20', listingDate: '2026-01-25', target_listingOpenGainPct: 30 },
    ]);
    // 'a' has no prior listings
    expect(out[0]).toMatchObject({ peer_prev5Count: 0, peer_prev5AvgListingGainPct: null, peer_prev5PosRate: null });
    // 'b' closes Jan 6 (before 'a' lists Jan 8) -> still 0!
    expect(out[1]).toMatchObject({ peer_prev5Count: 0, peer_prev5AvgListingGainPct: null, peer_prev5PosRate: null });
    // 'c' closes Jan 10 (after 'a' lists Jan 8, before 'b' lists Jan 11) -> only 'a'
    expect(out[2]).toMatchObject({ peer_prev5Count: 1, peer_prev5AvgListingGainPct: 10, peer_prev5PosRate: 1 });
    // 'd' closes Jan 20 -> 'a', 'b', 'c'
    expect(out[3]).toMatchObject({ peer_prev5Count: 3, peer_prev5AvgListingGainPct: 8.33, peer_prev5PosRate: 0.67 });
  });
});

describe('IpoArchiveService', () => {
  function makePrisma() {
    return {
      iPO: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
      },
      ipoSubscriptionSnapshot: {
        findUnique: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        upsert: jest.fn().mockResolvedValue({}),
        count: jest.fn().mockResolvedValue(0),
      },
      ipoMarketPriceSnapshot: {
        findMany: jest.fn().mockResolvedValue([]),
        createMany: jest.fn().mockResolvedValue({ count: 0 }),
        upsert: jest.fn().mockResolvedValue({}),
        count: jest.fn().mockResolvedValue(0),
      },
      ipoFinancialSnapshot: {
        findMany: jest.fn().mockResolvedValue([]),
        upsert: jest.fn().mockResolvedValue({}),
        count: jest.fn().mockResolvedValue(0),
      },
      marketRegimeSnapshot: {
        findMany: jest.fn().mockResolvedValue([]),
        createMany: jest.fn().mockResolvedValue({ count: 0 }),
        upsert: jest.fn().mockResolvedValue({}),
        count: jest.fn().mockResolvedValue(0),
      },
    };
  }

  it('protects a same-day NSE snapshot from a slightly newer Groww fallback, allowing 2h+ newer', async () => {
    const prisma = makePrisma();
    prisma.ipoSubscriptionSnapshot.findUnique.mockResolvedValue({
      source: 'NSE',
      sourceUpdatedAt: new Date('2026-10-28T09:30:00Z'),
      isFinal: false,
    });
    const service = new IpoArchiveService(prisma as any);

    const staleSaved = await service.recordSubscriptionSnapshot(
      'ipo-1',
      {
        source: 'GROWW',
        totalTimes: 4,
        updatedAt: '2026-10-28T10:00:00Z',
        checkedAt: '2026-10-28T10:05:00Z',
        categories: [{ key: 'TOTAL', label: 'Total', times: 4 }],
      },
      { openDate: new Date('2026-10-27T00:00:00Z'), closeDate: new Date('2026-10-29T00:00:00Z') },
    );
    expect(staleSaved).toBe(false);
    expect(prisma.ipoSubscriptionSnapshot.upsert).not.toHaveBeenCalled();

    const newerSaved = await service.recordSubscriptionSnapshot(
      'ipo-1',
      {
        source: 'GROWW',
        totalTimes: 5.5,
        updatedAt: '2026-10-28T12:00:00Z',
        checkedAt: '2026-10-28T12:05:00Z',
        categories: [{ key: 'TOTAL', label: 'Total', times: 5.5 }],
      },
      { openDate: new Date('2026-10-27T00:00:00Z'), closeDate: new Date('2026-10-29T00:00:00Z') },
    );
    expect(newerSaved).toBe(true);
    expect(prisma.ipoSubscriptionSnapshot.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ source: 'GROWW', totalTimes: 5.5, biddingDay: 2 }),
      }),
    );
  });

  it('protects a same-day IPOGURU snapshot from a slightly newer Groww fallback, allowing 2h+ newer', async () => {
    const prisma = makePrisma();
    prisma.ipoSubscriptionSnapshot.findUnique.mockResolvedValue({
      source: 'IPOGURU',
      sourceUpdatedAt: new Date('2026-10-28T09:30:00Z'),
      isFinal: false,
    });
    const service = new IpoArchiveService(prisma as any);

    const staleSaved = await service.recordSubscriptionSnapshot(
      'ipo-1',
      {
        source: 'GROWW',
        totalTimes: 4,
        updatedAt: '2026-10-28T10:00:00Z',
        checkedAt: '2026-10-28T10:05:00Z',
        categories: [{ key: 'TOTAL', label: 'Total', times: 4 }],
      },
      { openDate: new Date('2026-10-27T00:00:00Z'), closeDate: new Date('2026-10-29T00:00:00Z') },
    );
    expect(staleSaved).toBe(false);
    expect(prisma.ipoSubscriptionSnapshot.upsert).not.toHaveBeenCalled();

    const newerSaved = await service.recordSubscriptionSnapshot(
      'ipo-1',
      {
        source: 'GROWW',
        totalTimes: 6.2,
        updatedAt: '2026-10-28T12:00:00Z',
        checkedAt: '2026-10-28T12:05:00Z',
        categories: [{ key: 'TOTAL', label: 'Total', times: 6.2 }],
      },
      { openDate: new Date('2026-10-27T00:00:00Z'), closeDate: new Date('2026-10-29T00:00:00Z') },
    );
    expect(newerSaved).toBe(true);
    expect(prisma.ipoSubscriptionSnapshot.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ source: 'GROWW', totalTimes: 6.2, biddingDay: 2 }),
      }),
    );
  });

  it('exports closing-day 3pm snapshot and application counts in ML feature rows', () => {
    const row = buildFeatureRow(
      {
        id: 'ipo-ml',
        externalId: null,
        name: 'Conceptia Technologies Limited',
        slug: 'conceptia-technologies-limited',
        symbol: 'CONCEPTIA.NS',
        issueType: 'SME',
        registrar: 'KFINTECH',
        openDate: new Date('2026-12-28T00:00:00Z'),
        closeDate: new Date('2026-12-30T00:00:00Z'),
        allotmentDate: new Date('2026-12-31T00:00:00Z'),
        listingDate: new Date('2027-01-04T00:00:00Z'),
        priceBand: '₹77 - ₹81',
        issuePrice: 81,
        lotSize: 1600,
        issueSize: 210700000,
        listingPrice: 120,
        currentPrice: 125,
        metadata: {
          subscriptionAt3pm: {
            source: 'IPOGURU',
            totalTimes: 412.5,
            capturedAt: '2026-12-30T09:30:00.000Z',
            categories: [
              { key: 'QIB', label: 'QIB', times: 110.2 },
              { key: 'NII', label: 'NII', times: 680.4 },
              { key: 'RETAIL', label: 'Retail', times: 520.0 },
              { key: 'TOTAL', label: 'Total', times: 412.5 },
            ],
          },
          subscriptionDemand: {
            totalApplications: 364475,
            categories: {
              QIB: { applications: 99 },
              NII: { applications: 72183 },
              RETAIL: { applications: 292193 },
            },
          },
        },
      },
      [
        {
          snapshotDate: new Date('2026-12-30T00:00:00Z'),
          biddingDay: 3,
          source: 'IPOGURU',
          isFinal: true,
          totalTimes: 1038.17,
          qibTimes: 239.27,
          niiTimes: 1997,
          bniiTimes: null,
          sniiTimes: null,
          retailTimes: 1078.2,
          employeeTimes: null,
          shareholderTimes: null,
          totalSharesOffered: 1865600,
          totalSharesBid: 1800739200,
          categories: [
            { key: 'QIB', label: 'QIB', times: 239.27, applications: 99 },
            { key: 'TOTAL', label: 'Total', times: 1038.17, applications: 364475 },
          ],
        },
      ],
      [],
      [],
    );

    expect(FEATURE_COLUMNS.every((col) => col in row)).toBe(true);
    expect(row.subClose3pmCapturedAt).toBe('2026-12-30T09:30:00.000Z');
    expect(row.subClose3pmSource).toBe('IPOGURU');
    expect(row.subClose3pmTotal).toBe(412.5);
    expect(row.subClose3pmQib).toBe(110.2);
    expect(row.subClose3pmNii).toBe(680.4);
    expect(row.subClose3pmRetail).toBe(520);
    expect(row.subFinalQibApps).toBe(99);
    expect(row.subFinalNiiApps).toBe(72183);
    expect(row.subFinalRetailApps).toBe(292193);
    expect(row.subFinalTotalApps).toBe(364475);
  });

  it('bounds market price candle history, dedupes by IST day, and upserts only the latest candle', async () => {
    const prisma = makePrisma();
    const service = new IpoArchiveService(prisma as any);
    const written = await service.recordMarketPriceCandles(
      'ipo-1',
      [
        { tradeDate: new Date('2026-01-01T04:00:00Z'), open: 100, high: 110, low: 98, close: 105, volume: 1000 },
        { tradeDate: new Date('2026-01-01T09:00:00Z'), open: 100, high: 112, low: 98, close: 109, volume: 2500 },
        { tradeDate: new Date('2026-01-05T09:00:00Z'), open: 110, high: 115, low: 108, close: 114, volume: 1500 },
        { tradeDate: new Date('2026-02-20T09:00:00Z'), open: 150, high: 155, low: 145, close: 152, volume: 800 },
      ],
      { maxDays: 30 },
    );

    expect(written).toBe(2);
    expect(prisma.ipoMarketPriceSnapshot.createMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        expect.objectContaining({ tradeDate: new Date('2026-01-01T00:00:00Z'), close: 109, daysSinceListing: 0 }),
        expect.objectContaining({ tradeDate: new Date('2026-01-05T00:00:00Z'), close: 114, daysSinceListing: 4 }),
      ]),
      skipDuplicates: true,
    });
    expect(prisma.ipoMarketPriceSnapshot.upsert).toHaveBeenCalledTimes(1);
  });

  it('dedupes and stores daily market regime candles for Nifty 50 and India VIX', async () => {
    const prisma = makePrisma();
    const service = new IpoArchiveService(prisma as any);
    const count = await service.recordMarketRegimeCandles(REGIME_SYMBOL_NIFTY50, [
      { tradeDate: new Date('2026-10-28T04:00:00Z'), close: 24100.123 },
      { tradeDate: new Date('2026-10-28T10:00:00Z'), close: 24250.5 },
      { tradeDate: new Date('2026-10-29T10:00:00Z'), close: 24300 },
    ]);
    expect(count).toBe(2);
    expect(prisma.marketRegimeSnapshot.createMany).toHaveBeenCalledWith({
      data: [
        { symbol: REGIME_SYMBOL_NIFTY50, tradeDate: new Date('2026-10-28T00:00:00Z'), close: 24250.5, source: 'YAHOO' },
        { symbol: REGIME_SYMBOL_NIFTY50, tradeDate: new Date('2026-10-29T00:00:00Z'), close: 24300, source: 'YAHOO' },
      ],
      skipDuplicates: true,
    });
    expect(prisma.marketRegimeSnapshot.upsert).toHaveBeenCalledTimes(1);
  });

  it('validates export params, excludes GMP and PII, exports regime, and attaches peer momentum', async () => {
    const prisma = makePrisma();
    prisma.iPO.findUnique.mockResolvedValue(null);
    prisma.iPO.findMany.mockResolvedValue([
      {
        id: 'ipo-1', externalId: null, name: 'Test IPO', slug: 'test-ipo', symbol: 'TEST.NS',
        issueType: 'MAINBOARD', registrar: 'KFINTECH',
        openDate: new Date('2026-10-27T00:00:00Z'), closeDate: new Date('2026-10-29T00:00:00Z'),
        allotmentDate: null, listingDate: new Date('2026-11-03T00:00:00Z'),
        priceBand: '₹90 - ₹100', issuePrice: 100, lotSize: 100, issueSize: 1e9,
        listingPrice: 110, currentPrice: 120,
        subscriptionSnapshots: [], marketPriceSnapshots: [], financialSnapshots: [],
      },
    ]);
    prisma.marketRegimeSnapshot.findMany.mockResolvedValue([
      { symbol: REGIME_SYMBOL_NIFTY50, tradeDate: new Date('2026-10-29T00:00:00Z'), close: 24500 },
      { symbol: REGIME_SYMBOL_INDIAVIX, tradeDate: new Date('2026-10-29T00:00:00Z'), close: 14.2 },
    ]);
    const service = new IpoArchiveService(prisma as any);

    await expect(service.getIpoHistory('missing')).rejects.toThrow(NotFoundException);
    await expect(service.exportDataset('gmp', 'csv')).rejects.toThrow(BadRequestException);
    await expect(service.exportDataset('users', 'csv')).rejects.toThrow(BadRequestException);
    await expect(service.exportDataset('features', 'xml')).rejects.toThrow(BadRequestException);

    const csvOut = await service.exportDataset('features', 'csv');
    expect(csvOut.contentType).toContain('text/csv');
    expect(csvOut.body).toContain('mkt_niftyCloseAtClose');
    expect(csvOut.body).toContain('peer_prev5AvgListingGainPct');
    expect(csvOut.body).toContain('target_isPositiveListing');
    expect(csvOut.body.toLowerCase()).not.toContain('gmp');
    expect(csvOut.body.toLowerCase()).not.toContain('pan');

    const regimeCsv = await service.exportDataset('regime', 'csv');
    expect(regimeCsv.body).toContain('^NSEI');
    expect(regimeCsv.body).toContain('^INDIAVIX');

    const jsonOut = await service.exportDataset('features', 'json');
    const parsed = JSON.parse(jsonOut.body);
    expect(parsed[0]).toMatchObject({
      mkt_niftyCloseAtClose: 24500,
      mkt_vixAtClose: 14.2,
      target_listingOpenGainPct: 10,
      target_isPositiveListing: 1,
    });
  });

  it('seeds existing subscription and financial metadata idempotently on backfill', async () => {
    const prisma = makePrisma();
    prisma.iPO.findMany.mockResolvedValue([
      {
        id: 'ipo-1',
        openDate: new Date('2026-10-27T00:00:00Z'),
        closeDate: new Date('2026-10-29T00:00:00Z'),
        metadata: {
          subscription: {
            source: 'NSE',
            totalTimes: 3,
            updatedAt: '2026-10-28T13:00:00Z',
            checkedAt: '2026-10-28T13:05:00Z',
            categories: [{ key: 'TOTAL', label: 'Total', times: 3 }],
          },
          financials: {
            source: 'GROWW',
            unit: 'CR',
            checkedAt: '2026-10-28T13:05:00Z',
            years: [{ year: '2025', revenue: 120, profit: 18, totalAssets: 250 }],
          },
        },
      },
    ]);
    const service = new IpoArchiveService(prisma as any);
    const counts = await service.backfillExistingSnapshots();
    expect(counts).toEqual({ subscriptions: 1, financials: 1 });
    expect(prisma.ipoSubscriptionSnapshot.upsert).toHaveBeenCalledTimes(1);
    expect(prisma.ipoFinancialSnapshot.upsert).toHaveBeenCalledTimes(1);
  });
});

describe('Sync service archive integration', () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; });

  it('archives subscription and financial snapshots from CatalogueService', async () => {
    const old: any = {
      id: 'ipo-cat', name: 'Main Co', symbol: 'MAINCO.NS', issueType: 'MAINBOARD',
      openDate: new Date('2026-10-27'), closeDate: new Date('2026-10-29'),
      issueSize: 1e9, metadata: { catalogue: { detailsCheckedAt: '2026-10-28T08:00:00Z', issueSizeChecked: true } },
    };
    const prisma: any = {
      iPO: {
        findMany: async () => [old],
        updateMany: async () => ({}),
        update: async ({ data }) => Object.assign(old, data),
      },
    };
    const archive: any = {
      recordSubscriptionSnapshot: jest.fn().mockResolvedValue(true),
      recordFinancialSnapshots: jest.fn().mockResolvedValue(1),
    };
    global.fetch = jest.fn(async (url: string) => {
      if (url.includes('ipo-active-category?symbol=MAINCO')) {
        return {
          ok: true,
          text: async () => JSON.stringify({
            updateTime: 'Updated as on 28-Oct-2026 15:00:00',
            dataList: [{ srNo: null, category: 'Total', noOfShareOffered: '100', noOfSharesBid: '450', noOfTotalMeant: '4.5' }],
          }),
        };
      }
      if (url.includes('/ipo/mainco-ipo')) {
        return {
          ok: true,
          text: async () => `<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { ipoData: {
            symbol: 'MAINCO', financials: [{ title: 'Revenue', yearly: { '2025': 200 } }],
          } } } })}</script>`,
        };
      }
      if (url.includes('groww')) {
        return {
          ok: true,
          text: async () => `<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { openDataList: [{
            companyName: 'Main Co', symbol: 'MAINCO', isSme: false, searchId: 'mainco-ipo', openingDate: '2026-10-27', closingDate: '2026-10-29',
          }] } } })}</script>`,
        };
      }
      return {
        ok: true,
        text: async () => JSON.stringify([{ companyName: 'Main Co', symbol: 'MAINCO', series: 'EQ', issueStartDate: '27-Oct-2026', issueEndDate: '29-Oct-2026' }]),
      };
    }) as any;

    jest.useFakeTimers().setSystemTime(new Date('2026-10-28T10:00:00Z'));
    const service = new CatalogueService(prisma, archive);
    try {
      await service.refreshIfDue(true);
      expect(archive.recordSubscriptionSnapshot).toHaveBeenCalledWith(
        'ipo-cat',
        expect.objectContaining({ source: 'NSE', totalTimes: 4.5, final: false }),
        expect.objectContaining({ openDate: new Date('2026-10-27'), closeDate: new Date('2026-10-29') }),
      );
      expect(archive.recordFinancialSnapshots).toHaveBeenCalledWith(
        'ipo-cat',
        expect.objectContaining({ years: [{ year: '2025', revenue: 200, profit: null, totalAssets: null }] }),
      );
    } finally {
      service.onModuleDestroy();
      jest.useRealTimers();
    }
  });

  it('archives daily IPO candles (skipping zero-volume pre-open) plus Nifty 50 and India VIX regime data', async () => {
    const prisma: any = {
      iPO: {
        findMany: jest.fn().mockResolvedValue([{ id: 'ipo-m', name: 'Listed Co', symbol: 'LISTED.NS', listingDate: new Date('2026-10-20') }]),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const archive: any = {
      recordMarketPriceCandles: jest.fn().mockResolvedValue(2),
      recordMarketRegimeCandles: jest.fn().mockResolvedValue(2),
    };
    const fetchedUrls: string[] = [];
    global.fetch = jest.fn(async (url: string) => {
      fetchedUrls.push(url);
      if (url.includes('%5ENSEI')) {
        return {
          ok: true,
          json: async () => ({
            chart: {
              result: [{
                timestamp: [1792468800, 1792555200],
                indicators: { quote: [{ close: [24500, 24600], volume: [0, 0] }] },
              }],
            },
          }),
        };
      }
      if (url.includes('%5EINDIAVIX')) {
        return {
          ok: true,
          json: async () => ({
            chart: {
              result: [{
                timestamp: [1792468800, 1792555200],
                indicators: { quote: [{ close: [14.1, 13.8], volume: [0, 0] }] },
              }],
            },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          chart: {
            result: [{
              meta: { regularMarketPrice: 130, firstTradeDate: 1792468800 },
              timestamp: [1792382400, 1792468800, 1792555200],
              indicators: {
                quote: [{
                  open: [100, 115, 122],
                  high: [100, 125, 132],
                  low: [100, 112, 120],
                  close: [100, 121, 130],
                  volume: [0, 50000, 30000],
                }],
              },
            }],
          },
        }),
      };
    }) as any;

    const service = new MarketPriceService(prisma, archive);
    const result = await service.syncListingPrices();
    expect(result).toEqual({ updated: 1, failed: 0 });
    expect(archive.recordMarketPriceCandles).toHaveBeenCalledWith(
      'ipo-m',
      [
        expect.objectContaining({ open: 115, close: 121, volume: 50000 }),
        expect.objectContaining({ open: 122, close: 130, volume: 30000 }),
      ],
    );
    expect(fetchedUrls.some((u) => u.includes('%5ENSEI?range=2y'))).toBe(true);
    expect(fetchedUrls.some((u) => u.includes('%5EINDIAVIX?range=2y'))).toBe(true);
    expect(archive.recordMarketRegimeCandles).toHaveBeenCalledWith(
      REGIME_SYMBOL_NIFTY50,
      expect.arrayContaining([expect.objectContaining({ close: 24500 }), expect.objectContaining({ close: 24600 })]),
    );
    expect(archive.recordMarketRegimeCandles).toHaveBeenCalledWith(
      REGIME_SYMBOL_INDIAVIX,
      expect.arrayContaining([expect.objectContaining({ close: 14.1 }), expect.objectContaining({ close: 13.8 })]),
    );
  });
});
