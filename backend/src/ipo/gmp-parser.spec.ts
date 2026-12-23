import {
  aggregateGmpUpdates,
  median,
  parseIpo360,
  parseIpoGuruResponse,
  parseIpoMarket,
  parseIpoTrack,
  parsePercent,
  parseSignedCurrency,
  parseUpperPrice,
} from './gmp-parser';

describe('gmp-parser helpers', () => {
  it('parses signed currency values including unicode minus and negatives', () => {
    expect(parseSignedCurrency('₹15')).toBe(15);
    expect(parseSignedCurrency('+₹1,234.50')).toBe(1234.5);
    expect(parseSignedCurrency('-₹10')).toBe(-10);
    expect(parseSignedCurrency('−₹12.5')).toBe(-12.5);
    expect(parseSignedCurrency('₹-7.25')).toBe(-7.25);
    expect(parseSignedCurrency('₹0')).toBe(0);
    expect(parseSignedCurrency('—')).toBeNull();
    expect(parseSignedCurrency('-')).toBeNull();
    expect(parseSignedCurrency('15%')).toBeNull();
  });

  it('parses signed percentage values and upper price bounds', () => {
    expect(parsePercent('+10.56%')).toBe(10.56);
    expect(parsePercent('-4.5%')).toBe(-4.5);
    expect(parsePercent('−2.10 %')).toBe(-2.1);
    expect(parsePercent('0.00%')).toBe(0);
    expect(parsePercent('N/A')).toBeNull();

    expect(parseUpperPrice('₹134 – ₹142')).toBe(142);
    expect(parseUpperPrice('₹84.00')).toBe(84);
    expect(parseUpperPrice('₹1,000 - ₹1,050')).toBe(1050);
    expect(parseUpperPrice('—')).toBeNull();
  });

  it('computes median for odd and even arrays', () => {
    expect(median([17, 1, 13])).toBe(13);
    expect(median([10, 20])).toBe(15);
    expect(median([-5, 0, 5, 10])).toBe(2.5);
  });
});

describe('parseIpo360', () => {
  it('parses desktop GMP columns using data-name and handles zero/negative values', () => {
    const html = `
      <table class="g3-table">
        <thead>
          <tr>
            <th>Company</th><th>GMP</th><th>Est. List</th>
            <th>GMP</th><th>Price</th><th>Est. Listing</th><th>Dates</th>
          </tr>
        </thead>
        <tbody>
          <tr class="gmp-row">
            <td><a class="company-name" data-name="krishna buildspace limited ipo" href="https://www.ipo360.in/company/krishna">Krishna Buildspace IPO</a></td>
            <td class="g3-m">₹99 99.00%</td>
            <td class="g3-m">₹999</td>
            <td class="g3-desk">₹7 5.15%</td>
            <td class="g3-desk">₹129 - ₹136</td>
            <td class="g3-desk">₹143</td>
            <td class="g3-desk">22 Dec - 24 Dec</td>
          </tr>
          <tr class="gmp-row">
            <td><a class="company-name" data-name="maharaja polyfab limited ipo">Maharaja Polyfab IPO</a></td>
            <td class="g3-m">₹0 0.00%</td>
            <td class="g3-m">₹84</td>
            <td class="g3-desk">₹0 0.00%</td>
            <td class="g3-desk">₹84</td>
            <td class="g3-desk">₹84</td>
            <td class="g3-desk">22 Dec - 24 Dec</td>
          </tr>
          <tr class="gmp-row">
            <td><a class="company-name" data-name="discount corp limited ipo">Discount Corp IPO</a></td>
            <td class="g3-m">-₹5 -2.50%</td>
            <td class="g3-m">₹195</td>
            <td class="g3-desk">-₹5 -2.50%</td>
            <td class="g3-desk">₹190 - ₹200</td>
            <td class="g3-desk">₹195</td>
            <td class="g3-desk">22 Dec - 24 Dec</td>
          </tr>
          <tr class="gmp-row">
            <td><a class="company-name" data-name="blank gmp limited ipo">Blank GMP IPO</a></td>
            <td class="g3-m">—</td>
            <td class="g3-m">—</td>
            <td class="g3-desk">—</td>
            <td class="g3-desk">₹100</td>
            <td class="g3-desk">—</td>
            <td class="g3-desk">28 Dec - 30 Dec</td>
          </tr>
        </tbody>
      </table>
    `;

    expect(parseIpo360(html)).toEqual([
      {
        name: 'krishna buildspace limited ipo',
        gmpPrice: 7,
        gmpPercent: 5.15,
        gmpEstListingPrice: 143,
        upperPrice: 136,
        source: 'IPO360',
      },
      {
        name: 'maharaja polyfab limited ipo',
        gmpPrice: 0,
        gmpPercent: 0,
        gmpEstListingPrice: 84,
        upperPrice: 84,
        source: 'IPO360',
      },
      {
        name: 'discount corp limited ipo',
        gmpPrice: -5,
        gmpPercent: -2.5,
        gmpEstListingPrice: 195,
        upperPrice: 200,
        source: 'IPO360',
      },
    ]);
  });

  it('throws when no parseable GMP rows exist', () => {
    expect(() => parseIpo360('<html><body>No tables</body></html>')).toThrow();
  });
});

describe('parseIpoMarket', () => {
  it('parses Mainboard and SME tables while skipping recently listed and glossary tables', () => {
    const html = `
      <table>
        <thead>
          <tr><th>Company ↕</th><th>Open Date</th><th>Price Band</th><th>GMP (₹) ↕</th><th>GMP % ▼</th><th>Est. Listing ↕</th><th>Status</th></tr>
        </thead>
        <tbody>
          <tr>
            <td><a href="/ipo/supreet-chemicals-ipo">Supreet Chemicals</a></td>
            <td>22 Dec</td><td>₹134 – ₹142</td>
            <td><span>₹15</span><span class="muted">updated 14h ago</span></td>
            <td><span>+10.56%</span></td><td>₹157</td><td>OPEN</td>
          </tr>
        </tbody>
      </table>
      <table>
        <thead>
          <tr><th>Company ↕</th><th>Open Date</th><th>Price Band</th><th>GMP (₹) ↕</th><th>GMP % ▼</th><th>Est. Listing ↕</th><th>Status</th></tr>
        </thead>
        <tbody>
          <tr>
            <td><a href="/ipo/ecofuel-systems-sme-ipo">Ecofuel Systems India</a></td>
            <td>21 Dec</td><td>₹102 – ₹108</td>
            <td>₹17<span>updated 14h ago</span></td>
            <td><span>+15.74%</span></td><td>₹125</td><td>OPEN</td>
          </tr>
        </tbody>
      </table>
      <table>
        <thead>
          <tr><th>Company</th><th>Listed</th><th>Issue Price</th><th>Final GMP %</th><th>Listing Price</th><th>Actual Gain</th></tr>
        </thead>
        <tbody>
          <tr><td><a href="/ipo/old-ipo">Old Listed Co</a></td><td>20 Dec</td><td>₹100</td><td>+5.00%</td><td>₹105</td><td>+5.00%</td></tr>
        </tbody>
      </table>
      <table>
        <thead><tr><th>Term</th><th>What it means</th><th>What to know</th></tr></thead>
        <tbody><tr><td>GMP</td><td>Grey market premium</td><td>Informal</td></tr></tbody>
      </table>
    `;

    expect(parseIpoMarket(html)).toEqual([
      {
        name: 'Supreet Chemicals',
        slug: 'supreet-chemicals-ipo',
        gmpPrice: 15,
        gmpPercent: 10.56,
        gmpEstListingPrice: 157,
        upperPrice: 142,
        source: 'IPOMARKET',
      },
      {
        name: 'Ecofuel Systems India',
        slug: 'ecofuel-systems-sme-ipo',
        gmpPrice: 17,
        gmpPercent: 15.74,
        gmpEstListingPrice: 125,
        upperPrice: 108,
        source: 'IPOMARKET',
      },
    ]);
  });
});

describe('parseIpoTrack', () => {
  it('extracts exchange symbols, strips React comments and as-of timestamps, and skips summary table', () => {
    const html = `
      <table>
        <thead>
          <tr><th></th><th>Company</th><th>Type</th><th>Price Band</th><th>Lot Size</th><th>GMP</th><th>Subscription</th></tr>
        </thead>
        <tbody>
          <tr>
            <td></td>
            <td><a href="/ipo/eco-fuel-systems"><div><span>Eco Fuel Systems (India)</span><p>ECOFUEL</p></div></a></td>
            <td>SME</td><td>₹102 – ₹108</td><td>1200</td>
            <td><span><svg><path d="M1 1"/></svg>₹17<span>(<!-- -->15.74%<!-- -->)</span></span><p>as of <!-- -->23 Dec, 10:05 am</p></td>
            <td>1.01x</td>
          </tr>
          <tr>
            <td></td>
            <td><a href="/ipo/oswal-cables"><div><span>Oswal Cables</span><p>OSWALCABLE</p></div></a></td>
            <td>Mainboard</td><td>₹100 – ₹106</td><td>141 Shares</td><td>—</td><td>—</td>
          </tr>
          <tr>
            <td></td>
            <td><a href="/ipo/bear-co"><div><span>Bear Co</span><p>BEARCO</p></div></a></td>
            <td>Mainboard</td><td>₹190 - ₹200</td><td>75 Shares</td>
            <td><span>-₹8<span>(<!-- -->-4.00%<!-- -->)</span></span><p>as of 23 Dec, 10:05 am</p></td>
            <td>0.2x</td>
          </tr>
        </tbody>
      </table>
      <table>
        <thead>
          <tr><th>Company</th><th>Issue Price</th><th>GMP</th><th>Est. Listing Price</th><th>Gain %</th></tr>
        </thead>
        <tbody>
          <tr><td>Eco Fuel Systems (India)</td><td>₹102 – ₹108</td><td>₹999</td><td>₹1107</td><td>925%</td></tr>
        </tbody>
      </table>
    `;

    expect(parseIpoTrack(html)).toEqual([
      {
        name: 'Eco Fuel Systems (India)',
        symbol: 'ECOFUEL',
        slug: 'eco-fuel-systems',
        gmpPrice: 17,
        gmpPercent: 15.74,
        gmpEstListingPrice: 125,
        upperPrice: 108,
        source: 'IPOTRACK',
      },
      {
        name: 'Bear Co',
        symbol: 'BEARCO',
        slug: 'bear-co',
        gmpPrice: -8,
        gmpPercent: -4,
        gmpEstListingPrice: 192,
        upperPrice: 200,
        source: 'IPOTRACK',
      },
    ]);
  });
});

describe('aggregateGmpUpdates', () => {
  it('matches by exchangeSymbol first, computes median across sources, and derives consistent pct/est from DB price', () => {
    const now = new Date('2026-12-23T05:00:00Z');
    const ipos = [
      {
        id: 'ipo-eco',
        name: 'Ecofuel Systems India Limited',
        slug: 'ecofuel-systems-india-limited',
        symbol: 'ECOFUEL.NS',
        issuePrice: 108,
        priceBand: '₹102 - ₹108',
        metadata: { catalogue: { exchangeSymbol: 'ECOFUEL' } },
      },
      {
        id: 'ipo-sup',
        name: 'Supreet Chemicals Limited',
        slug: 'supreet-chemicals-limited',
        symbol: 'SUPREETCHEM.NS',
        issuePrice: null,
        priceBand: '₹134 - ₹142',
        metadata: {},
      },
      {
        id: 'ipo-fallback',
        name: 'No Price Co',
        slug: 'no-price-co',
        symbol: null,
        issuePrice: null,
        priceBand: null,
        metadata: {},
      },
    ];

    const items = [
      // Symbol match even though name differs from DB
      { name: 'Totally Different Display', symbol: 'ECOFUEL', gmpPrice: 17, gmpPercent: 15.74, gmpEstListingPrice: 125, upperPrice: 108, source: 'IPOTRACK' as const },
      { name: 'Eco Fuel Systems India Limited IPO', gmpPrice: 13, gmpPercent: 12.04, gmpEstListingPrice: 121, upperPrice: 108, source: 'IPO360' as const },
      { name: 'Ecofuel Systems India', gmpPrice: 17, gmpPercent: 15.74, gmpEstListingPrice: 125, upperPrice: 108, source: 'IPOMARKET' as const },
      // Even number of sources -> average of middle two
      { name: 'Supreet Chemicals', gmpPrice: 12, gmpPercent: 8.45, gmpEstListingPrice: 154, upperPrice: 142, source: 'IPO360' as const },
      { name: 'Supreet Chemicals', gmpPrice: 15, gmpPercent: 10.56, gmpEstListingPrice: 157, upperPrice: 142, source: 'IPOMARKET' as const },
      // DB has no price -> falls back to quoted percent/est
      ...parseIpoGuruResponse({
        data: [
          { name: 'No Price Co', gmp: { price: 10, percentage: '20%', estimated_listing_price: 60 } },
        ],
      }),
    ];

    expect(aggregateGmpUpdates(items, ipos, now)).toEqual([
      {
        ipoId: 'ipo-eco',
        gmpPrice: 17,
        gmpPercent: 15.74,
        gmpEstListingPrice: 125,
        gmpUpdatedAt: now,
        gmpSource: 'IPO360,IPOMARKET,IPOTRACK',
      },
      {
        ipoId: 'ipo-sup',
        gmpPrice: 13.5,
        gmpPercent: 9.51,
        gmpEstListingPrice: 155.5,
        gmpUpdatedAt: now,
        gmpSource: 'IPO360,IPOMARKET',
      },
      {
        ipoId: 'ipo-fallback',
        gmpPrice: 10,
        gmpPercent: 20,
        gmpEstListingPrice: 60,
        gmpUpdatedAt: now,
        gmpSource: 'IPOGURU',
      },
    ]);
  });
});
