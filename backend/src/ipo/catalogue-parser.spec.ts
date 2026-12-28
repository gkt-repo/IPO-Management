import {
  calendarDate,
  cleanRegistrarIssueName,
  companyKey,
  enrichGroww,
  mergeIssues,
  parseGroww,
  parseGrowwFinancials,
  parseGrowwSubscription,
  parseNse,
  parseNseCategorySubscription,
} from './catalogue-parser';
import { ipoLifecycle } from './ipo-lifecycle';
const page = (props: object) => `<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: props } })}</script>`;
const row = { company: 'Zetwerk Manufacturing Businesses Limited', symbol: 'ZETWERK', securityType: 'EQ', ipoStartDate: '15-OCT-2026', ipoEndDate: '19-OCT-2026', listingDate: '23-OCT-2026', issuePrice: '151', priceRange: 'Rs.143 to Rs.151' };

describe('Catalogue parsing', () => {
  it('reads exchange schedules and excludes debt and invalid dates', () => {
    const issues = parseNse([{ ...row, issueSize: '2621500' }, { ...row, securityType: 'DEBT' }, { ...row, ipoEndDate: '31-FEB-2026' }], 'nse');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ issueType: 'MAINBOARD', priceBand: '₹143 - ₹151', issuePrice: 151 });
    // NSE issueSize is share count excluding anchor portion, not INR rupees.
    expect(issues[0].issueSize).toBeUndefined();
    expect(ipoLifecycle(issues[0], new Date('2026-10-28T14:00:00Z'))).toBe('CLOSED');
    expect(calendarDate('31-FEB-2026')).toBeUndefined();
    expect(calendarDate('2026-13-01')).toBeUndefined();
    expect(calendarDate('2026-10-21T00:00:00')?.toISOString()).toBe('2026-10-21T00:00:00.000Z');
  });
  it('classifies pre-apply by dates and imports SME without name guessing', () => {
    const issues = parseGroww(page({ openDataList: [
      { companyName: 'Bombay Coated', symbol: 'BCSSL', isSme: false, bidStartTimestamp: Date.parse('2026-10-29T04:30:00Z'), bidEndTimestamp: Date.parse('2026-11-02T11:30:00Z'), isPreApply: true },
      { companyName: 'Carver Roboweld', symbol: 'CARVER', isSme: true, bidStartTimestamp: Date.parse('2026-10-28T04:30:00Z'), bidEndTimestamp: Date.parse('2026-10-30T11:30:00Z'), categories: [{ category: 'IND', lotSize: 1600, minPrice: 76, maxPrice: 80 }] },
    ], upcomingDataList: [{ companyName: 'Undated', symbol: 'TEMP', isSme: false }] }), 'groww');
    expect(issues).toHaveLength(2);
    expect(ipoLifecycle(issues[0], new Date('2026-10-28T14:00:00Z'))).toBe('UPCOMING');
    expect(ipoLifecycle(issues[1], new Date('2026-10-28T14:00:00Z'))).toBe('OPEN');
    expect(issues[1]).toMatchObject({ issueType: 'SME', lotSize: 1600 });
  });
  it('prefers exchange dates and retains supplemental details when matching symbols', () => {
    const exchange = parseNse([row], 'nse')[0];
    const broker = { ...exchange, name: 'Zetwerk', openDate: new Date('2026-11-10'), lotSize: 99, exchangeVerified: false, searchId: 'zetwerk-ipo', source: 'groww' };
    const [merged] = mergeIssues([broker, exchange]);
    expect(merged.openDate.toISOString()).toBe('2026-10-15T00:00:00.000Z');
    expect(merged.name).toBe(row.company);
    expect(merged.lotSize).toBe(99);
    expect(merged.searchId).toBe('zetwerk-ipo');
    expect(companyKey('Ravita Engineering Services Limited - SME IPO')).toBe(companyKey('Ravita Engineering Services Ltd.'));
  });
  it('validates detail identity, response shape and registrar URLs', () => {
    const issue = parseNse([row], 'nse')[0];
    expect(() => enrichGroww(issue, page({ ipoData: { symbol: 'OTHER' } }))).toThrow('identity mismatch');
    const result = enrichGroww(issue, page({ ipoData: { symbol: 'ZETWERK', lotSize: 99, issueSize: 3067200000, allotmentDate: '2026-10-21T00:00:00', rtaLink: 'https://untrusted.example/ipo' } }));
    expect(result.lotSize).toBe(99);
    expect(result.issueSize).toBe(3067200000);
    expect(result.issueSizeChecked).toBe(true);
    expect(result.registrar).toBeUndefined();
    expect(result.allotmentDate?.toISOString()).toBe('2026-10-21T00:00:00.000Z');
    const merged = mergeIssues([result, { ...issue, exchangeVerified: true, source: 'nse' }]);
    expect(merged[0].issueSize).toBe(3067200000);
    expect(() => parseGroww('<html>unavailable</html>', 'groww')).toThrow();
  });

  it('parses NSE consolidated category subscription with bNII/sNII and skips sub-rows and all-zero SME payloads', () => {
    const now = new Date('2026-12-21T14:00:00Z');
    const sub = parseNseCategorySubscription({
      updateTime: 'Updated as on 21-Dec-2026 19:00:00',
      dataList: [
        { srNo: 'Sr.No.', category: 'Category', noOfShareOffered: 'No.of shares offered/reserved', noOfSharesBid: 'No. of shares bid for', noOfTotalMeant: 'No. of times' },
        { srNo: '1', category: 'Qualified Institutional Buyers(QIBs)', noOfShareOffered: '749000', noOfSharesBid: '9311274', noOfTotalMeant: '12.4316' },
        { srNo: '1(a)', category: 'Foreign Institutional Investors(FIIs)', noOfShareOffered: '', noOfSharesBid: '439830', noOfTotalMeant: '' },
        { srNo: '2', category: 'Non Institutional Investors', noOfShareOffered: '561750', noOfSharesBid: '6660378', noOfTotalMeant: '11.8565' },
        { srNo: '2.1', category: 'Non Institutional Investors(Bid amount of more than Ten Lakh Rupees)', noOfShareOffered: '374500', noOfSharesBid: '4556970', noOfTotalMeant: '12.1681' },
        { srNo: '2.2', category: 'Non Institutional Investors(Bid amount of more than Two Lakh Rupees upto Ten Lakh Rupees)', noOfShareOffered: '187250', noOfSharesBid: '2103408', noOfTotalMeant: '11.2332' },
        { srNo: '3', category: 'Retail Individual Investors(RIIs)', noOfShareOffered: '1310750', noOfSharesBid: '6440328', noOfTotalMeant: '4.9135' },
        { srNo: null, category: 'Total', noOfShareOffered: '2621500.0', noOfSharesBid: '2.241198E7', noOfTotalMeant: '8.5493' },
      ],
    }, now);

    expect(sub).toMatchObject({
      source: 'NSE',
      totalTimes: 8.5493,
      updatedAt: '2026-12-21T13:30:00.000Z',
      checkedAt: now.toISOString(),
    });
    expect(sub?.categories.map((c) => c.key)).toEqual(['QIB', 'NII', 'BNII', 'SNII', 'RETAIL', 'TOTAL']);
    expect(sub?.categories[0]).toMatchObject({ key: 'QIB', label: 'QIB', times: 12.4316, sharesOffered: 749000, sharesBid: 9311274 });

    // All-zero-rate SME response (even with non-zero noOfSharesBid, like NSE's DASRA response)
    // should return undefined so caller falls back to Groww.
    const emptySme = parseNseCategorySubscription({
      dataList: [
        { srNo: '1', category: 'Qualified Institutional Buyers(QIBs)', noOfShareOffered: '0', noOfSharesBid: '0', noOfTotalMeant: '0.00' },
        { srNo: '1 (a)', category: 'Foreign Institutional Investors(FIIs)', noOfShareOffered: '0', noOfSharesBid: '500', noOfTotalMeant: '9.99' },
        { srNo: null, category: 'Total', noOfShareOffered: '0.0', noOfSharesBid: '2338800.0', noOfTotalMeant: '0.00' },
      ],
    }, now);
    expect(emptySme).toBeUndefined();
  });

  it('parses Groww subscriptionRates including SME and ignores all-zero payloads', () => {
    const now = new Date('2026-12-21T14:00:00Z');
    const issue = parseNse([row], 'nse')[0];
    const enriched = enrichGroww(issue, page({
      ipoData: {
        symbol: 'ZETWERK',
        subscriptionUpdatedAt: '2026-12-21T18:56:09',
        subscriptionRates: [
          { category: 'QIB', categoryName: 'Qualified Institutional Buyers', subscriptionRate: 3.33 },
          { category: 'NII', categoryName: 'Non-Institutional Investor', subscriptionRate: 0.84 },
          { category: 'RETAIL', categoryName: 'Retail Individual Investor', subscriptionRate: 0.1 },
          { category: 'TOTAL', categoryName: 'Total', subscriptionRate: 0.41 },
        ],
      },
    }), now);

    expect(enriched.subscription).toMatchObject({
      source: 'GROWW',
      totalTimes: 0.41,
      updatedAt: '2026-12-21T13:26:09.000Z',
      checkedAt: now.toISOString(),
    });
    expect(enriched.subscription?.categories.map((c) => c.key)).toEqual(['QIB', 'NII', 'RETAIL', 'TOTAL']);

    expect(parseGrowwSubscription({
      subscriptionRates: [{ category: 'TOTAL', subscriptionRate: 0 }],
    }, now)).toBeUndefined();
  });

  it('parses Groww yearly company financials including negative profit and rejects invalid placeholders', () => {
    const now = new Date('2026-12-22T07:00:00Z');
    const issue = parseNse([row], 'nse')[0];
    const enriched = enrichGroww(issue, page({
      ipoData: {
        symbol: 'ZETWERK',
        financials: [
          { title: 'Revenue', yearly: { '2026': 615.51, '2024': 223.19, '2025': 472.5 } },
          { title: 'Total Assets', yearly: { '2024': 316.45, '2025': 580.04, '2026': 980.31 } },
          { title: 'Profit', yearly: { '2024': -12.5, '2025': 0, '2026': 200.92 } },
        ],
      },
    }), now);

    expect(enriched.financialsChecked).toBe(true);
    expect(enriched.financials).toEqual({
      source: 'GROWW',
      unit: 'CR',
      checkedAt: now.toISOString(),
      years: [
        { year: '2024', revenue: 223.19, profit: -12.5, totalAssets: 316.45 },
        { year: '2025', revenue: 472.5, profit: 0, totalAssets: 580.04 },
        { year: '2026', revenue: 615.51, profit: 200.92, totalAssets: 980.31 },
      ],
    });

    // Rejects invalid placeholder years like Razorpay's { "00": 0 }
    expect(parseGrowwFinancials({
      financials: [
        { title: 'Revenue', yearly: { '00': 0 } },
        { title: 'Total Assets', yearly: { '00': 0 } },
        { title: 'Profit', yearly: { '00': 0 } },
      ],
    }, now)).toBeUndefined();

    // Rejects all-zero valid years
    expect(parseGrowwFinancials({
      financials: [{ title: 'Revenue', yearly: { '2025': 0, '2026': 0 } }],
    }, now)).toBeUndefined();
  });

  it('accepts NSE Equity and InvIT past issues, preserves Groww schedule fields, and normalizes registrar InvIT suffixes', () => {
    const parsed = parseNse([
      {
        company: 'NDR InvIT Trust',
        symbol: 'NDRINVIT',
        securityType: 'InvIT',
        ipoStartDate: '18-DEC-2026',
        ipoEndDate: '22-DEC-2026',
        listingDate: '-',
        issuePrice: '-',
        priceRange: 'Rs.144 to Rs.145',
      },
      {
        company: 'Anjali Labtech Limited',
        symbol: 'ANJALILAB',
        securityType: 'Equity',
        ipoStartDate: '18-DEC-2026',
        ipoEndDate: '22-DEC-2026',
        listingDate: '28-DEC-2026',
        issuePrice: '   539',
        priceRange: 'Rs.512 to Rs.539',
      },
      {
        company: 'Example REIT',
        symbol: 'EXREIT',
        securityType: 'REIT',
        ipoStartDate: '18-DEC-2026',
        ipoEndDate: '22-DEC-2026',
      },
      {
        company: 'Example Bond',
        symbol: 'EXBOND',
        securityType: 'DEBT',
        ipoStartDate: '18-DEC-2026',
        ipoEndDate: '22-DEC-2026',
      },
    ], 'https://www.nseindia.com/api/public-past-issues');

    expect(parsed.map((i) => i.exchangeSymbol)).toEqual(['NDRINVIT', 'ANJALILAB']);
    expect(parsed[0]).toMatchObject({
      issueType: 'MAINBOARD',
      priceBand: '₹144 - ₹145',
      listingDate: undefined,
      issuePrice: undefined,
    });
    expect(parsed[1]).toMatchObject({
      issueType: 'MAINBOARD',
      issuePrice: 539,
    });

    const growwNdr = parseGroww(page({
      closedDataList: [{
        companyName: 'NDR INVIT Trust',
        symbol: 'NDRINVIT',
        isSme: false,
        openingDate: '2026-12-18',
        closingDate: '2026-12-22',
        allotmentDate: '2026-12-28',
        listingTimestamp: 1798655400000,
        issuePrice: 145,
        rtaLink: 'https://in.mpms.mufg.com/Initial_Offer/public-issues.html',
      }],
    }), 'https://groww.in/ipo')[0];
    const [merged] = mergeIssues([growwNdr, parsed[0]]);
    expect(merged.allotmentDate?.toISOString()).toBe('2026-12-28T00:00:00.000Z');
    expect(merged.listingDate?.toISOString()).toBe('2026-12-31T00:00:00.000Z');
    expect(merged.issuePrice).toBe(145);
    expect(merged.registrar).toBe('MUFG_INTIME');

    expect(cleanRegistrarIssueName('NDR Invit Trust - Invit IPO-2026')).toBe('NDR Invit Trust');
    expect(cleanRegistrarIssueName('Anjali Labtech Limited - IPO')).toBe('Anjali Labtech Limited');
    expect(cleanRegistrarIssueName('Acme Corp - SME IPO 2026')).toBe('Acme Corp');
    expect(cleanRegistrarIssueName('Bharat Highways InvIT')).toBe('Bharat Highways InvIT');
    expect(companyKey('NDR Invit Trust - Invit IPO-2026')).toBe(companyKey('NDR INVIT Trust'));
    expect(companyKey('2026 Technologies Limited - IPO')).toBe('2026technologies');
  });
});
