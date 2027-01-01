import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { canReplaceSubscription, CompanyFinancials, SubscriptionSnapshot } from './catalogue-parser';
import {
  attachPeerListingMomentum,
  buildFeatureRow,
  computeBiddingDay,
  FEATURE_COLUMNS,
  flattenSubscriptionCategories,
  formatDateOnly,
  istDayDate,
  MarketRegimeSeries,
  ML_DATASETS,
  MlDatasetName,
  MlExportFormat,
  toCsv,
} from './ml-dataset';

const DEFAULT_MAX_PRICE_HISTORY_DAYS = 365;
export const REGIME_SYMBOL_NIFTY50 = '^NSEI';
export const REGIME_SYMBOL_INDIAVIX = '^INDIAVIX';

export interface MarketRegimeCandleInput {
  tradeDate: Date;
  close: number;
}

export interface MarketCandleInput {
  tradeDate: Date;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number | null;
}

@Injectable()
export class IpoArchiveService {
  private readonly logger = new Logger(IpoArchiveService.name);

  constructor(private readonly prisma: PrismaService) {}

  private parseValidDate(raw?: string | null): Date | null {
    if (!raw) return null;
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? new Date(ms) : null;
  }

  private get maxPriceHistoryDays(): number {
    const parsed = Number(process.env.ML_PRICE_HISTORY_DAYS);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_MAX_PRICE_HISTORY_DAYS;
  }

  async recordSubscriptionSnapshot(
    ipoId: string,
    snapshot: SubscriptionSnapshot,
    context: { openDate?: Date | null; closeDate?: Date | null; now?: Date },
  ): Promise<boolean> {
    if (!snapshot || !Array.isArray(snapshot.categories) || !snapshot.categories.length) {
      return false;
    }
    const now = context.now ?? new Date();
    const sourceUpdatedAt = this.parseValidDate(snapshot.updatedAt);
    const snapshotDate = istDayDate(sourceUpdatedAt ?? this.parseValidDate(snapshot.checkedAt) ?? now);
    const biddingDay = computeBiddingDay(snapshotDate, context.openDate, context.closeDate);
    const flattened = flattenSubscriptionCategories(snapshot);

    const existing = await this.prisma.ipoSubscriptionSnapshot.findUnique({
      where: { ipoId_snapshotDate: { ipoId, snapshotDate } },
      select: { source: true, sourceUpdatedAt: true, isFinal: true },
    });

    if (
      existing &&
      !canReplaceSubscription(
        { source: existing.source, updatedAt: existing.sourceUpdatedAt?.toISOString() ?? null },
        { source: snapshot.source, updatedAt: sourceUpdatedAt?.toISOString() ?? null },
      )
    ) {
      return false;
    }

    const isFinal = snapshot.final === true;
    const payload = {
      biddingDay,
      source: snapshot.source,
      isFinal,
      ...flattened,
      categories: snapshot.categories as unknown as Prisma.InputJsonValue,
      sourceUpdatedAt,
      capturedAt: now,
    };

    await this.prisma.ipoSubscriptionSnapshot.upsert({
      where: { ipoId_snapshotDate: { ipoId, snapshotDate } },
      create: { ipoId, snapshotDate, ...payload },
      update: payload,
    });
    return true;
  }

  async recordFinancialSnapshots(ipoId: string, financials: CompanyFinancials): Promise<number> {
    if (!financials || !Array.isArray(financials.years) || !financials.years.length) {
      return 0;
    }
    let written = 0;
    for (const row of financials.years) {
      if (!row?.year || !/^\d{4}$/.test(row.year)) continue;
      await this.prisma.ipoFinancialSnapshot.upsert({
        where: { ipoId_fiscalYear: { ipoId, fiscalYear: row.year } },
        create: {
          ipoId,
          fiscalYear: row.year,
          revenueCr: row.revenue ?? null,
          profitCr: row.profit ?? null,
          totalAssetsCr: row.totalAssets ?? null,
          source: financials.source || 'GROWW',
        },
        update: {
          revenueCr: row.revenue ?? null,
          profitCr: row.profit ?? null,
          totalAssetsCr: row.totalAssets ?? null,
          source: financials.source || 'GROWW',
        },
      });
      written++;
    }
    return written;
  }

  async recordMarketPriceCandles(
    ipoId: string,
    candles: MarketCandleInput[],
    options?: { maxDays?: number },
  ): Promise<number> {
    if (!candles.length) return 0;

    const sorted = [...candles]
      .filter((c) => c.tradeDate instanceof Date && Number.isFinite(c.tradeDate.getTime()))
      .sort((a, b) => a.tradeDate.getTime() - b.tradeDate.getTime());
    if (!sorted.length) return 0;

    const maxDays = options?.maxDays ?? this.maxPriceHistoryDays;
    const firstTradeDate = istDayDate(sorted[0].tradeDate);
    const bounded = sorted
      .map((candle) => {
        const tradeDate = istDayDate(candle.tradeDate);
        const daysSinceListing = Math.round((tradeDate.getTime() - firstTradeDate.getTime()) / 86_400_000);
        return {
          ipoId,
          tradeDate,
          daysSinceListing,
          open: candle.open,
          high: candle.high,
          low: candle.low,
          close: candle.close,
          volume: candle.volume,
          source: 'YAHOO',
        };
      })
      .filter((c) => c.daysSinceListing >= 0 && c.daysSinceListing <= maxDays);

    if (!bounded.length) return 0;

    // Dedupe same IST day (keep the latest candle if duplicate timestamps appear).
    const dedupedByDay = new Map<string, typeof bounded[number]>();
    for (const candle of bounded) {
      dedupedByDay.set(candle.tradeDate.toISOString().slice(0, 10), candle);
    }
    const uniqueCandles = [...dedupedByDay.values()];

    await this.prisma.ipoMarketPriceSnapshot.createMany({
      data: uniqueCandles,
      skipDuplicates: true,
    });

    // Update only the latest candle so intraday OHLCV converges to the final EOD close.
    const latest = uniqueCandles[uniqueCandles.length - 1];
    await this.prisma.ipoMarketPriceSnapshot.upsert({
      where: { ipoId_tradeDate: { ipoId, tradeDate: latest.tradeDate } },
      create: latest,
      update: {
        daysSinceListing: latest.daysSinceListing,
        open: latest.open,
        high: latest.high,
        low: latest.low,
        close: latest.close,
        volume: latest.volume,
      },
    });
    return uniqueCandles.length;
  }

  async recordMarketRegimeCandles(
    symbol: string,
    candles: MarketRegimeCandleInput[],
  ): Promise<number> {
    const valid = candles.filter(
      (c) =>
        c.tradeDate instanceof Date &&
        Number.isFinite(c.tradeDate.getTime()) &&
        typeof c.close === 'number' &&
        Number.isFinite(c.close) &&
        c.close > 0,
    );
    if (!valid.length) return 0;

    const deduped = new Map<string, { symbol: string; tradeDate: Date; close: number; source: string }>();
    for (const c of valid) {
      const tradeDate = istDayDate(c.tradeDate);
      deduped.set(tradeDate.toISOString().slice(0, 10), {
        symbol,
        tradeDate,
        close: Math.round(c.close * 100) / 100,
        source: 'YAHOO',
      });
    }
    const rows = [...deduped.values()].sort((a, b) => a.tradeDate.getTime() - b.tradeDate.getTime());
    await this.prisma.marketRegimeSnapshot.createMany({
      data: rows,
      skipDuplicates: true,
    });
    const latest = rows[rows.length - 1];
    await this.prisma.marketRegimeSnapshot.upsert({
      where: { symbol_tradeDate: { symbol, tradeDate: latest.tradeDate } },
      create: latest,
      update: { close: latest.close },
    });
    return rows.length;
  }

  /**
   * Seeds normalized ML snapshot tables from existing IPO rows idempotently.
   */
  async backfillExistingSnapshots(): Promise<{
    subscriptions: number;
    financials: number;
  }> {
    const ipos = await this.prisma.iPO.findMany({
      select: {
        id: true,
        openDate: true,
        closeDate: true,
        metadata: true,
      },
    });

    let subscriptions = 0;
    let financials = 0;

    for (const ipo of ipos) {
      const meta = ipo.metadata && typeof ipo.metadata === 'object' && !Array.isArray(ipo.metadata)
        ? (ipo.metadata as Record<string, unknown>)
        : null;
      const sub = meta?.subscription as SubscriptionSnapshot | undefined;
      if (sub && Array.isArray(sub.categories) && sub.categories.length) {
        try {
          const saved = await this.recordSubscriptionSnapshot(ipo.id, sub, {
            openDate: ipo.openDate,
            closeDate: ipo.closeDate,
          });
          if (saved) subscriptions++;
        } catch (err: any) {
          this.logger.warn(`Backfill subscription failed for ${ipo.id}: ${err.message}`);
        }
      }

      const fin = meta?.financials as CompanyFinancials | undefined;
      if (fin && Array.isArray(fin.years) && fin.years.length) {
        try {
          financials += await this.recordFinancialSnapshots(ipo.id, fin);
        } catch (err: any) {
          this.logger.warn(`Backfill financials failed for ${ipo.id}: ${err.message}`);
        }
      }
    }

    this.logger.log(`Archive backfill complete: ${subscriptions} subscription, ${financials} financial snapshots`);
    return { subscriptions, financials };
  }

  async getIpoHistory(ipoId: string) {
    const ipo = await this.prisma.iPO.findUnique({
      where: { id: ipoId },
      select: { id: true, name: true, symbol: true, issueType: true, openDate: true, closeDate: true, listingDate: true },
    });
    if (!ipo) {
      throw new NotFoundException('IPO not found');
    }

    const [subscriptionSnapshots, marketPriceSnapshots, financialSnapshots] = await Promise.all([
      this.prisma.ipoSubscriptionSnapshot.findMany({
        where: { ipoId },
        orderBy: { snapshotDate: 'asc' },
      }),
      this.prisma.ipoMarketPriceSnapshot.findMany({
        where: { ipoId },
        orderBy: { tradeDate: 'asc' },
      }),
      this.prisma.ipoFinancialSnapshot.findMany({
        where: { ipoId },
        orderBy: { fiscalYear: 'asc' },
      }),
    ]);

    return {
      ipo,
      counts: {
        subscriptionDays: subscriptionSnapshots.length,
        priceDays: marketPriceSnapshots.length,
        financialYears: financialSnapshots.length,
      },
      subscriptionSnapshots,
      marketPriceSnapshots,
      financialSnapshots,
    };
  }

  async getDatasetSummary() {
    const [ipos, subscriptionSnapshots, marketPriceSnapshots, financialSnapshots, marketRegimeSnapshots] = await Promise.all([
      this.prisma.iPO.count({ where: { isActive: true } }),
      this.prisma.ipoSubscriptionSnapshot.count(),
      this.prisma.ipoMarketPriceSnapshot.count(),
      this.prisma.ipoFinancialSnapshot.count(),
      this.prisma.marketRegimeSnapshot.count(),
    ]);
    return {
      datasets: ML_DATASETS,
      formats: ['csv', 'json'],
      counts: {
        ipos,
        subscriptionSnapshots,
        marketPriceSnapshots,
        financialSnapshots,
        marketRegimeSnapshots,
      },
    };
  }

  async exportDataset(
    datasetRaw?: string,
    formatRaw?: string,
  ): Promise<{ filename: string; contentType: string; body: string }> {
    const dataset = (datasetRaw ?? 'features').trim().toLowerCase() as MlDatasetName;
    if (!ML_DATASETS.includes(dataset)) {
      throw new BadRequestException(`Invalid dataset "${datasetRaw}". Expected one of: ${ML_DATASETS.join(', ')}`);
    }
    const format = (formatRaw ?? 'csv').trim().toLowerCase() as MlExportFormat;
    if (format !== 'csv' && format !== 'json') {
      throw new BadRequestException(`Invalid format "${formatRaw}". Expected "csv" or "json".`);
    }

    const { rows, columns } = await this.loadDatasetRows(dataset);
    const stamp = formatDateOnly(new Date()) ?? 'export';
    const filename = `ipo-${dataset}-${stamp}.${format}`;
    if (format === 'json') {
      return {
        filename,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify(rows, null, 2),
      };
    }
    return {
      filename,
      contentType: 'text/csv; charset=utf-8',
      body: toCsv(rows, columns),
    };
  }

  private async loadDatasetRows(
    dataset: MlDatasetName,
  ): Promise<{ rows: Record<string, unknown>[]; columns: readonly string[] }> {
    if (dataset === 'ipos') {
      const ipos = await this.prisma.iPO.findMany({
        where: { isActive: true },
        orderBy: [{ openDate: 'desc' }, { name: 'asc' }],
        select: {
          id: true,
          externalId: true,
          name: true,
          slug: true,
          symbol: true,
          issueType: true,
          registrar: true,
          openDate: true,
          closeDate: true,
          allotmentDate: true,
          listingDate: true,
          priceBand: true,
          issuePrice: true,
          lotSize: true,
          issueSize: true,
          listingPrice: true,
          currentPrice: true,
        },
      });
      const columns = [
        'id', 'externalId', 'name', 'slug', 'symbol', 'issueType', 'registrar',
        'openDate', 'closeDate', 'allotmentDate', 'listingDate', 'priceBand',
        'issuePrice', 'lotSize', 'issueSize', 'listingPrice', 'currentPrice',
      ];
      return { rows: ipos as unknown as Record<string, unknown>[], columns };
    }

    if (dataset === 'subscription') {
      const rows = await this.prisma.ipoSubscriptionSnapshot.findMany({
        orderBy: [{ snapshotDate: 'asc' }, { ipoId: 'asc' }],
        include: {
          ipo: { select: { name: true, symbol: true, issueType: true, openDate: true, closeDate: true } },
        },
      });
      const columns = [
        'ipoId', 'name', 'symbol', 'issueType', 'openDate', 'closeDate',
        'snapshotDate', 'biddingDay', 'source', 'isFinal',
        'totalTimes', 'qibTimes', 'niiTimes', 'bniiTimes', 'sniiTimes', 'retailTimes', 'employeeTimes', 'shareholderTimes',
        'totalSharesOffered', 'totalSharesBid', 'qibSharesOffered', 'qibSharesBid',
        'niiSharesOffered', 'niiSharesBid', 'bniiSharesOffered', 'bniiSharesBid',
        'sniiSharesOffered', 'sniiSharesBid', 'retailSharesOffered', 'retailSharesBid',
        'sourceUpdatedAt', 'capturedAt',
      ];
      return {
        columns,
        rows: rows.map(({ ipo, ...snap }) => ({
          ...snap,
          name: ipo.name,
          symbol: ipo.symbol,
          issueType: ipo.issueType,
          openDate: ipo.openDate,
          closeDate: ipo.closeDate,
        })),
      };
    }

    if (dataset === 'prices') {
      const rows = await this.prisma.ipoMarketPriceSnapshot.findMany({
        orderBy: [{ ipoId: 'asc' }, { tradeDate: 'asc' }],
        include: {
          ipo: { select: { name: true, symbol: true, issueType: true, issuePrice: true, listingDate: true } },
        },
      });
      const columns = [
        'ipoId', 'name', 'symbol', 'issueType', 'issuePrice', 'listingDate',
        'tradeDate', 'daysSinceListing', 'open', 'high', 'low', 'close', 'volume', 'source',
      ];
      return {
        columns,
        rows: rows.map(({ ipo, ...snap }) => ({
          ...snap,
          name: ipo.name,
          symbol: ipo.symbol,
          issueType: ipo.issueType,
          issuePrice: ipo.issuePrice,
          listingDate: ipo.listingDate,
        })),
      };
    }

    if (dataset === 'financials') {
      const rows = await this.prisma.ipoFinancialSnapshot.findMany({
        orderBy: [{ ipoId: 'asc' }, { fiscalYear: 'asc' }],
        include: {
          ipo: { select: { name: true, symbol: true, issueType: true } },
        },
      });
      const columns = ['ipoId', 'name', 'symbol', 'issueType', 'fiscalYear', 'revenueCr', 'profitCr', 'totalAssetsCr', 'source'];
      return {
        columns,
        rows: rows.map(({ ipo, ...snap }) => ({
          ...snap,
          name: ipo.name,
          symbol: ipo.symbol,
          issueType: ipo.issueType,
        })),
      };
    }

    if (dataset === 'regime') {
      const rows = await this.prisma.marketRegimeSnapshot.findMany({
        orderBy: [{ tradeDate: 'asc' }, { symbol: 'asc' }],
        select: { symbol: true, tradeDate: true, close: true, source: true },
      });
      return {
        columns: ['symbol', 'tradeDate', 'close', 'source'],
        rows: rows as unknown as Record<string, unknown>[],
      };
    }

    // dataset === 'features'
    const [ipos, regimeRows] = await Promise.all([
      this.prisma.iPO.findMany({
        where: { isActive: true },
        orderBy: [{ openDate: 'asc' }, { name: 'asc' }],
        include: {
          subscriptionSnapshots: {
            orderBy: { snapshotDate: 'asc' },
            select: {
              snapshotDate: true,
              biddingDay: true,
              source: true,
              isFinal: true,
              totalTimes: true,
              qibTimes: true,
              niiTimes: true,
              bniiTimes: true,
              sniiTimes: true,
              retailTimes: true,
              employeeTimes: true,
              shareholderTimes: true,
              totalSharesOffered: true,
              totalSharesBid: true,
              qibSharesBid: true,
              niiSharesBid: true,
              bniiSharesBid: true,
              sniiSharesBid: true,
              retailSharesBid: true,
              categories: true,
            },
          },
          marketPriceSnapshots: {
            orderBy: { tradeDate: 'asc' },
            select: {
              tradeDate: true,
              daysSinceListing: true,
              open: true,
              high: true,
              low: true,
              close: true,
              volume: true,
            },
          },
          financialSnapshots: {
            orderBy: { fiscalYear: 'asc' },
            select: {
              fiscalYear: true,
              revenueCr: true,
              profitCr: true,
              totalAssetsCr: true,
            },
          },
        },
      }),
      this.prisma.marketRegimeSnapshot.findMany({
        where: { symbol: { in: [REGIME_SYMBOL_NIFTY50, REGIME_SYMBOL_INDIAVIX] } },
        orderBy: { tradeDate: 'asc' },
        select: { symbol: true, tradeDate: true, close: true },
      }),
    ]);

    const regime: MarketRegimeSeries = {
      nifty50: regimeRows
        .filter((r) => r.symbol === REGIME_SYMBOL_NIFTY50)
        .map((r) => ({ tradeDate: r.tradeDate, close: r.close })),
      indiaVix: regimeRows
        .filter((r) => r.symbol === REGIME_SYMBOL_INDIAVIX)
        .map((r) => ({ tradeDate: r.tradeDate, close: r.close })),
    };

    const rawRows = ipos.map((ipo) =>
      buildFeatureRow(
        ipo,
        ipo.subscriptionSnapshots,
        ipo.marketPriceSnapshots,
        ipo.financialSnapshots,
        regime,
      ),
    );

    return {
      columns: FEATURE_COLUMNS,
      rows: attachPeerListingMomentum(rawRows),
    };
  }
}
