import { companyKey } from './catalogue-parser';

export type GmpSourceId = 'IPOGURU' | 'IPO360' | 'IPOMARKET' | 'IPOTRACK';

export interface GmpItem {
  slug?: string;
  symbol?: string;
  name: string;
  gmpPrice: number | null;
  gmpPercent: number | null;
  gmpEstListingPrice: number | null;
  upperPrice?: number | null;
  source: GmpSourceId;
}

export interface GmpTargetIpo {
  id: string;
  name: string;
  slug: string;
  symbol?: string | null;
  issuePrice?: number | null;
  priceBand?: string | null;
  metadata?: unknown;
}

export interface AggregatedGmpUpdate {
  ipoId: string;
  gmpPrice: number;
  gmpPercent: number | null;
  gmpEstListingPrice: number | null;
  gmpUpdatedAt: Date;
  gmpSource: string;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '-',
  mdash: '-',
  minus: '-',
  rupee: '₹',
};

export function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower in NAMED_ENTITIES) return NAMED_ENTITIES[lower];
    if (lower.startsWith('#x')) {
      const code = parseInt(lower.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    if (lower.startsWith('#')) {
      const code = parseInt(lower.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return match;
  });
}

export function stripHtml(html: string): string {
  const withoutNoise = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, '');
  const withoutTags = withoutNoise.replace(/<[^>]+>/g, ' ');
  return decodeHtmlEntities(withoutTags)
    .replace(/\u2212/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function round2(value: number): number {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

export function parseFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const cleaned = value
      .replace(/\u2212/g, '-')
      .replace(/[₹,%\s]/g, '')
      .replace(/^\+/, '');
    if (!cleaned || !/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function parseSignedCurrency(text: string): number | null {
  const normalized = decodeHtmlEntities(text).replace(/\u2212/g, '-');
  const currencyMatch = /([+-])?\s*₹\s*([+-])?\s*(\d[\d,]*(?:\.\d+)?)/.exec(normalized);
  if (currencyMatch) {
    const sign = currencyMatch[1] === '-' || currencyMatch[2] === '-' ? -1 : 1;
    const value = Number(currencyMatch[3].replace(/,/g, ''));
    return Number.isFinite(value) ? (value === 0 ? 0 : sign * value) : null;
  }
  // Fallback when a numeric cell omits the ₹ symbol and is not a percentage.
  const bareMatch = /^\s*([+-])?\s*(\d[\d,]*(?:\.\d+)?)(?!\s*%)\b/.exec(normalized);
  if (bareMatch) {
    const sign = bareMatch[1] === '-' ? -1 : 1;
    const value = Number(bareMatch[2].replace(/,/g, ''));
    return Number.isFinite(value) ? (value === 0 ? 0 : sign * value) : null;
  }
  return null;
}

export function parsePercent(text: string): number | null {
  const normalized = decodeHtmlEntities(text).replace(/\u2212/g, '-');
  const match = /([+-])?\s*(\d+(?:\.\d+)?)\s*%/.exec(normalized);
  if (!match) return null;
  const sign = match[1] === '-' ? -1 : 1;
  const value = Number(match[2]);
  return Number.isFinite(value) ? (value === 0 ? 0 : sign * value) : null;
}

export function parseUpperPrice(text: string | null | undefined): number | null {
  if (!text) return null;
  const cleaned = decodeHtmlEntities(text)
    .replace(/\u2212/g, '-')
    .replace(/\b(?:as of|updated)\b[\s\S]*/i, '');
  const matches = cleaned.match(/\d[\d,]*(?:\.\d+)?/g);
  if (!matches) return null;
  const nums = matches
    .map((m) => Number(m.replace(/,/g, '')))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (!nums.length) return null;
  return Math.max(...nums);
}

interface RawCell {
  openTag: string;
  inner: string;
  text: string;
}

function extractTables(html: string): string[] {
  const tables: string[] = [];
  const regex = /<table\b[^>]*>([\s\S]*?)<\/table>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    tables.push(match[1]);
  }
  return tables;
}

function extractRows(tableHtml: string): RawCell[][] {
  const rows: RawCell[][] = [];
  const rowRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(tableHtml)) !== null) {
    const cells: RawCell[] = [];
    const cellRegex = /<(t[hd])\b([^>]*)>([\s\S]*?)<\/\1>/gi;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRegex.exec(rowMatch[1])) !== null) {
      cells.push({
        openTag: cellMatch[2],
        inner: cellMatch[3],
        text: stripHtml(cellMatch[3]),
      });
    }
    if (cells.length) rows.push(cells);
  }
  return rows;
}

function extractAttr(htmlTagOrFragment: string, attrName: string): string | undefined {
  const regex = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const match = regex.exec(htmlTagOrFragment);
  const raw = match?.[1] ?? match?.[2];
  return raw !== undefined ? decodeHtmlEntities(raw).trim() : undefined;
}

function extractSlugFromHref(html: string): string | undefined {
  const match = /href\s*=\s*(?:"|')[^"']*\/ipo\/([a-z0-9-]+)\/?(?:\?[^"']*)?(?:"|')/i.exec(html);
  return match?.[1]?.toLowerCase();
}

export function parseIpoGuruResponse(payload: unknown): GmpItem[] {
  const data = (payload as any)?.data;
  if (!Array.isArray(data)) {
    throw new Error('IPO Guru response missing data array');
  }
  const items: GmpItem[] = [];
  for (const row of data) {
    if (!row || typeof row.name !== 'string' || !row.name.trim()) continue;
    const gmp = row.gmp ?? {};
    items.push({
      slug: typeof row.slug === 'string' && row.slug.trim() ? row.slug.trim() : undefined,
      name: row.name.trim(),
      gmpPrice: parseFiniteNumber(gmp.price),
      gmpPercent: parseFiniteNumber(gmp.percentage),
      gmpEstListingPrice: parseFiniteNumber(gmp.estimated_listing_price),
      source: 'IPOGURU',
    });
  }
  return items;
}

export function parseIpo360(html: string): GmpItem[] {
  const items: GmpItem[] = [];
  const seen = new Set<string>();

  for (const table of extractTables(html)) {
    const rows = extractRows(table);
    if (rows.length < 2) continue;

    const headers = rows[0].map((c) => c.text.toLowerCase());
    const companyIdx = headers.findIndex((h) => h.includes('company'));
    const gmpIndices = headers
      .map((h, i) => (h.includes('gmp') && !h.includes('%') ? i : -1))
      .filter((i) => i >= 0);
    const priceIdx = headers.findIndex((h) => h === 'price' || h.includes('price band'));
    const estIndices = headers
      .map((h, i) => (h.includes('est') ? i : -1))
      .filter((i) => i >= 0);

    if (companyIdx < 0 || !gmpIndices.length) continue;

    for (const row of rows.slice(1)) {
      const companyCell = row[companyIdx];
      if (!companyCell) continue;

      const anchorMatch = /<a\b([^>]*company-name[^>]*)>([\s\S]*?)<\/a>/i.exec(companyCell.inner)
        ?? /<a\b([^>]*)>([\s\S]*?)<\/a>/i.exec(companyCell.inner);
      const dataName = anchorMatch ? extractAttr(anchorMatch[1], 'data-name') : undefined;
      const anchorText = anchorMatch ? stripHtml(anchorMatch[2]) : '';
      const rawName = (dataName && dataName.length > 0 ? dataName : anchorText) || companyCell.text;
      const name = rawName.trim();
      if (!name) continue;

      const gmpCell = pickPreferredCell(row, gmpIndices, 'g3-desk');
      if (!gmpCell) continue;
      const gmpPrice = parseSignedCurrency(gmpCell.text);
      if (gmpPrice === null) continue;

      const gmpPercent = parsePercent(gmpCell.text);
      const estCell = pickPreferredCell(row, estIndices, 'g3-desk');
      const gmpEstListingPrice = estCell ? parseSignedCurrency(estCell.text) : null;
      const priceCell = priceIdx >= 0 ? row[priceIdx] : undefined;
      const upperPrice = priceCell ? parseUpperPrice(priceCell.text) : null;

      const key = companyKey(name);
      if (!key || seen.has(key)) continue;
      seen.add(key);

      items.push({
        name,
        gmpPrice,
        gmpPercent,
        gmpEstListingPrice,
        upperPrice,
        source: 'IPO360',
      });
    }
  }

  if (!items.length) {
    throw new Error('IPO360 page contained no parseable GMP rows');
  }
  return items;
}

function pickPreferredCell(row: RawCell[], indices: number[], preferredClass: string): RawCell | undefined {
  const candidates = indices.map((i) => row[i]).filter((c): c is RawCell => !!c && !!c.text);
  return candidates.find((c) => c.openTag.includes(preferredClass)) ?? candidates[0];
}

export function parseIpoMarket(html: string): GmpItem[] {
  const items: GmpItem[] = [];
  const seen = new Set<string>();

  for (const table of extractTables(html)) {
    const rows = extractRows(table);
    if (rows.length < 2) continue;

    const headers = rows[0].map((c) => c.text.toLowerCase());
    const companyIdx = headers.findIndex((h) => h.includes('company'));
    const gmpPriceIdx = headers.findIndex(
      (h) => /^gmp\b/.test(h) && !h.includes('%') && !h.includes('final'),
    );
    const gmpPercentIdx = headers.findIndex((h) => h.includes('gmp') && h.includes('%'));
    const priceIdx = headers.findIndex((h) => h.includes('price band') || h.includes('issue price'));
    const estIdx = headers.findIndex((h) => h.includes('est'));

    // Require Est. Listing column so glossary/historical tables are skipped.
    if (companyIdx < 0 || gmpPriceIdx < 0 || estIdx < 0) continue;

    for (const row of rows.slice(1)) {
      const companyCell = row[companyIdx];
      if (!companyCell) continue;

      const anchorMatch = /<a\b[^>]*>([\s\S]*?)<\/a>/i.exec(companyCell.inner);
      const name = (anchorMatch ? stripHtml(anchorMatch[1]) : companyCell.text).trim();
      if (!name) continue;
      const slug = extractSlugFromHref(companyCell.inner);

      const gmpRawCell = row[gmpPriceIdx];
      if (!gmpRawCell) continue;
      const gmpCleanText = stripHtml(
        gmpRawCell.inner.replace(/<span\b[^>]*>(?:(?!<span\b)[\s\S])*?updated(?:(?!<span\b)[\s\S])*?<\/span>/gi, ' '),
      ).replace(/\bupdated\b[\s\S]*/i, '');
      const gmpPrice = parseSignedCurrency(gmpCleanText);
      if (gmpPrice === null) continue;

      const gmpPercent = gmpPercentIdx >= 0 && row[gmpPercentIdx]
        ? parsePercent(row[gmpPercentIdx].text)
        : parsePercent(gmpCleanText);
      const gmpEstListingPrice = row[estIdx] ? parseSignedCurrency(row[estIdx].text) : null;
      const upperPrice = priceIdx >= 0 && row[priceIdx] ? parseUpperPrice(row[priceIdx].text) : null;

      const key = companyKey(name);
      if (!key || seen.has(key)) continue;
      seen.add(key);

      items.push({
        name,
        slug,
        gmpPrice,
        gmpPercent,
        gmpEstListingPrice,
        upperPrice,
        source: 'IPOMARKET',
      });
    }
  }

  if (!items.length) {
    throw new Error('IPOMarket page contained no parseable GMP rows');
  }
  return items;
}

export function parseIpoTrack(html: string): GmpItem[] {
  const items: GmpItem[] = [];
  const seen = new Set<string>();

  for (const table of extractTables(html)) {
    const rows = extractRows(table);
    if (rows.length < 2) continue;

    const headers = rows[0].map((c) => c.text.toLowerCase());
    const companyIdx = headers.findIndex((h) => h.includes('company'));
    const priceBandIdx = headers.findIndex((h) => h.includes('price band'));
    const gmpIdx = headers.findIndex((h) => h === 'gmp' || /^gmp\b/.test(h));

    // Require "Price Band" so the summary "Top GMP" table (which uses "Issue Price"
    // and omits exchange symbols) is skipped.
    if (companyIdx < 0 || priceBandIdx < 0 || gmpIdx < 0) continue;

    for (const row of rows.slice(1)) {
      const companyCell = row[companyIdx];
      if (!companyCell) continue;

      const spanMatch = /<span\b[^>]*>([\s\S]*?)<\/span>/i.exec(companyCell.inner);
      const symbolMatch = /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(companyCell.inner);
      const rawSymbol = symbolMatch ? stripHtml(symbolMatch[1]).toUpperCase() : '';
      const symbol = /^[A-Z0-9&-]{2,25}$/.test(rawSymbol) ? rawSymbol : undefined;
      const fallbackName = stripHtml(companyCell.inner.replace(/<p\b[^>]*>[\s\S]*?<\/p>/gi, ' '));
      const name = (spanMatch ? stripHtml(spanMatch[1]) : fallbackName).trim();
      if (!name) continue;
      const slug = extractSlugFromHref(companyCell.inner);

      const gmpCell = row[gmpIdx];
      if (!gmpCell) continue;
      // Strip the "as of 23 Dec, 10:05 am" paragraph before extracting numbers.
      const gmpCleanText = stripHtml(
        gmpCell.inner.replace(/<p\b[^>]*>(?:(?!<p\b)[\s\S])*?<\/p>/gi, ' '),
      ).replace(/\bas of\b[\s\S]*/i, '');
      const gmpPrice = parseSignedCurrency(gmpCleanText);
      if (gmpPrice === null) continue;

      const gmpPercent = parsePercent(gmpCleanText);
      const upperPrice = row[priceBandIdx] ? parseUpperPrice(row[priceBandIdx].text) : null;
      const gmpEstListingPrice = upperPrice !== null ? round2(upperPrice + gmpPrice) : null;

      const dedupeKey = symbol ? `SYM:${symbol}` : `NAME:${companyKey(name)}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      items.push({
        name,
        symbol,
        slug,
        gmpPrice,
        gmpPercent,
        gmpEstListingPrice,
        upperPrice,
        source: 'IPOTRACK',
      });
    }
  }

  if (!items.length) {
    throw new Error('IPOTrack page contained no parseable GMP rows');
  }
  return items;
}

function ipoExchangeSymbol(ipo: GmpTargetIpo): string | undefined {
  const meta = ipo.metadata as { catalogue?: { exchangeSymbol?: unknown } } | null | undefined;
  const fromMeta = typeof meta?.catalogue?.exchangeSymbol === 'string'
    ? meta.catalogue.exchangeSymbol.trim().toUpperCase()
    : '';
  if (fromMeta) return fromMeta;
  if (typeof ipo.symbol === 'string' && ipo.symbol.trim()) {
    return ipo.symbol.trim().replace(/\.(NS|BO)$/i, '').toUpperCase();
  }
  return undefined;
}

export function aggregateGmpUpdates(
  items: GmpItem[],
  ipos: GmpTargetIpo[],
  now: Date,
): AggregatedGmpUpdate[] {
  if (!items.length || !ipos.length) return [];

  const bySymbol = new Map<string, GmpTargetIpo>();
  const byName = new Map<string, GmpTargetIpo>();
  const bySlug = new Map<string, GmpTargetIpo>();

  for (const ipo of ipos) {
    const sym = ipoExchangeSymbol(ipo);
    if (sym) bySymbol.set(sym, ipo);
    const key = companyKey(ipo.name);
    if (key) byName.set(key, ipo);
    bySlug.set(ipo.slug.toLowerCase(), ipo);
  }

  const grouped = new Map<string, { ipo: GmpTargetIpo; bySource: Map<GmpSourceId, GmpItem> }>();

  for (const item of items) {
    if (item.gmpPrice === null || !Number.isFinite(item.gmpPrice)) continue;

    const target =
      (item.symbol ? bySymbol.get(item.symbol.toUpperCase()) : undefined) ??
      byName.get(companyKey(item.name)) ??
      (item.slug ? bySlug.get(item.slug.toLowerCase()) : undefined);

    if (!target) continue;

    let bucket = grouped.get(target.id);
    if (!bucket) {
      bucket = { ipo: target, bySource: new Map() };
      grouped.set(target.id, bucket);
    }
    if (!bucket.bySource.has(item.source)) {
      bucket.bySource.set(item.source, item);
    }
  }

  const updates: AggregatedGmpUpdate[] = [];
  for (const { ipo, bySource } of grouped.values()) {
    const quotes = [...bySource.values()];
    const prices = quotes
      .map((q) => q.gmpPrice)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    if (!prices.length) continue;

    const gmpPrice = round2(median(prices));

    const dbUpperPrice =
      typeof ipo.issuePrice === 'number' && Number.isFinite(ipo.issuePrice) && ipo.issuePrice > 0
        ? ipo.issuePrice
        : parseUpperPrice(ipo.priceBand);
    const quotedUpperPrices = quotes
      .map((q) => q.upperPrice)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);
    const upperPrice = dbUpperPrice ?? (quotedUpperPrices.length ? median(quotedUpperPrices) : null);

    let gmpPercent: number | null;
    let gmpEstListingPrice: number | null;

    if (upperPrice !== null && upperPrice > 0) {
      gmpPercent = round2((gmpPrice / upperPrice) * 100);
      gmpEstListingPrice = round2(upperPrice + gmpPrice);
    } else {
      const percents = quotes
        .map((q) => q.gmpPercent)
        .filter((v): v is number => v !== null && Number.isFinite(v));
      const ests = quotes
        .map((q) => q.gmpEstListingPrice)
        .filter((v): v is number => v !== null && Number.isFinite(v));
      gmpPercent = percents.length ? round2(median(percents)) : null;
      gmpEstListingPrice = ests.length ? round2(median(ests)) : null;
    }

    const gmpSource = [...bySource.keys()].sort().join(',');
    updates.push({
      ipoId: ipo.id,
      gmpPrice,
      gmpPercent,
      gmpEstListingPrice,
      gmpUpdatedAt: now,
      gmpSource,
    });
  }

  return updates;
}
