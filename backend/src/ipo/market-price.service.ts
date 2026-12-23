import { Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  IpoArchiveService,
  MarketCandleInput,
  MarketRegimeCandleInput,
  REGIME_SYMBOL_INDIAVIX,
  REGIME_SYMBOL_NIFTY50,
} from './ipo-archive.service';

const LISTING_SYNC_INTERVAL_MS = 30 * 60_000;
const REGIME_SYNC_INTERVAL_MS = 6 * 3_600_000;

export interface MarketPriceResult {
  symbol: string;
  listingPrice: number;
  currentPrice?: number;
  firstTradeDate?: Date;
  candles?: MarketCandleInput[];
}

function roundPrice(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.round(value * 100) / 100
    : null;
}

@Injectable()
export class MarketPriceService implements OnModuleDestroy {
  private readonly logger = new Logger(MarketPriceService.name);
  private timer?: ReturnType<typeof setInterval>;
  private inFlight?: Promise<{ updated: number; failed: number }>;
  private lastRegimeSyncAt = 0;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly archive?: IpoArchiveService,
  ) {}

  start(): Promise<{ updated: number; failed: number }> {
    this.timer ??= setInterval(() => {
      void this.syncListingPrices().catch((err: any) => {
        this.logger.warn(`Periodic listing price sync failed: ${err?.message ?? 'unknown error'}`);
      });
    }, LISTING_SYNC_INTERVAL_MS);
    this.timer.unref();
    return this.syncListingPrices().catch((err: any) => {
      this.logger.warn(`Initial listing price sync failed: ${err?.message ?? 'unknown error'}`);
      return { updated: 0, failed: 0 };
    });
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /**
   * Clean company name to optimize search hit rate on stock exchanges (NSE / BSE).
   */
  cleanCompanyName(name: string): string {
    return name
      .replace(/\s*-\s*IPO$/i, '')
      .replace(/\s*\(SME\)/i, '')
      .replace(/\s+(Limited|Ltd\.?)/gi, '')
      .replace(/\s+(Private|Pvt\.?)/gi, '')
      .replace(/\s+India\b/gi, '')
      .replace(/[.\s]+$/, '')
      .trim();
  }

  /**
   * Resolves the stock exchange ticker symbol on NSE (.NS) or BSE (.BO).
   */
  async resolveSymbol(companyName: string): Promise<string | null> {
    const clean = this.cleanCompanyName(companyName);
    const searchUrl = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(clean)}&quotesCount=5&newsCount=0`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);

    try {
      const res = await fetch(searchUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'application/json',
        },
        signal: controller.signal,
      });

      if (!res.ok) {
        this.logger.debug(`Yahoo Finance symbol search failed with HTTP ${res.status} for ${companyName}`);
        return null;
      }

      const data = await res.json();
      const quotes = data?.quotes || [];

      // Prioritize NSE (.NS), then BSE (.BO)
      const nseQuote = quotes.find(
        (q: any) => q.symbol && (q.symbol.endsWith('.NS') || q.exchange === 'NSI'),
      );
      if (nseQuote?.symbol) return nseQuote.symbol;

      const bseQuote = quotes.find(
        (q: any) => q.symbol && (q.symbol.endsWith('.BO') || q.exchange === 'BSE'),
      );
      if (bseQuote?.symbol) return bseQuote.symbol;

      return null;
    } catch (err: any) {
      this.logger.debug(`Error resolving symbol for ${companyName}: ${err.message}`);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Fetch listing day open price and current market price from exchange history.
   */
  async fetchMarketData(symbol: string): Promise<MarketPriceResult | null> {
    const chartUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=max&interval=1d`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);

    try {
      const res = await fetch(chartUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'application/json',
        },
        signal: controller.signal,
      });

      if (!res.ok) {
        this.logger.debug(`Yahoo chart query returned HTTP ${res.status} for ${symbol}`);
        return null;
      }

      const data = await res.json();
      const result = data?.chart?.result?.[0];
      if (!result) return null;

      const meta = result.meta || {};
      const timestamps: (number | null)[] = result.timestamp || [];
      const quotes = result.indicators?.quote?.[0];
      const opens: (number | null)[] = quotes?.open || [];
      const highs: (number | null)[] = quotes?.high || [];
      const lows: (number | null)[] = quotes?.low || [];
      const closes: (number | null)[] = quotes?.close || [];
      const volumes: (number | null)[] = quotes?.volume || [];

      // Find first trade candle with executed trade volume (> 0).
      // Indian exchanges put the base/issue price at the 9:15-9:20 pre-open reference with volume 0,
      // while the actual discovered listing price trades at the 9:45-10:00 opening auction with real volume.
      let firstOpen: number | null = null;
      let firstTradeIdx = -1;
      for (let i = 0; i < opens.length; i++) {
        const o = opens[i];
        const v = volumes[i];
        if (o != null && o > 0 && v != null && v > 0) {
          firstOpen = o;
          firstTradeIdx = i;
          break;
        }
      }

      // Fallback: check meta.chartPreviousClose or first non-null open
      if (!firstOpen) {
        if (meta.chartPreviousClose && meta.chartPreviousClose > 0) {
          firstOpen = meta.chartPreviousClose;
        } else {
          firstOpen = opens.find((o) => o != null && o > 0) || null;
        }
      }

      if (!firstOpen) {
        this.logger.debug(`No valid opening price candles found for ${symbol}`);
        return null;
      }

      const candles: MarketCandleInput[] = [];
      if (timestamps.length > 0) {
        const startIdx = firstTradeIdx >= 0 ? firstTradeIdx : 0;
        for (let i = startIdx; i < timestamps.length; i++) {
          const ts = timestamps[i];
          if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) continue;
          const open = roundPrice(opens[i]);
          const high = roundPrice(highs[i]);
          const low = roundPrice(lows[i]);
          const close = roundPrice(closes[i]);
          const volume = typeof volumes[i] === 'number' && Number.isFinite(volumes[i]!) && volumes[i]! >= 0
            ? volumes[i]!
            : null;
          if (open === null && high === null && low === null && close === null) continue;
          candles.push({
            tradeDate: new Date(ts * 1000),
            open,
            high,
            low,
            close,
            volume,
          });
        }
      }

      const regularMarketPrice = meta.regularMarketPrice ?? undefined;
      const firstTradeDate = meta.firstTradeDate ? new Date(meta.firstTradeDate * 1000) : undefined;

      return {
        symbol,
        listingPrice: Math.round(firstOpen * 100) / 100,
        currentPrice: regularMarketPrice ? Math.round(regularMarketPrice * 100) / 100 : undefined,
        firstTradeDate,
        ...(candles.length ? { candles } : {}),
      };
    } catch (err: any) {
      this.logger.debug(`Error fetching market data for ${symbol}: ${err.message}`);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Scrapes / fetches live listing price from stock exchange for a specific IPO.
   */
  async fetchListingPriceForIpo(name: string, symbolHint?: string): Promise<MarketPriceResult | null> {
    const symbol = symbolHint || (await this.resolveSymbol(name));
    if (!symbol) return null;

    return this.fetchMarketData(symbol);
  }

  async fetchIndexHistory(symbol: string, range = '2y'): Promise<MarketRegimeCandleInput[]> {
    const chartUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${encodeURIComponent(range)}&interval=1d`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(chartUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          Accept: 'application/json',
        },
        signal: controller.signal,
      });
      if (!res.ok) {
        this.logger.debug(`Yahoo index chart query returned HTTP ${res.status} for ${symbol}`);
        return [];
      }
      const data = await res.json();
      const result = data?.chart?.result?.[0];
      const timestamps: (number | null)[] = result?.timestamp || [];
      const closes: (number | null)[] = result?.indicators?.quote?.[0]?.close || [];
      const candles: MarketRegimeCandleInput[] = [];
      for (let i = 0; i < timestamps.length; i++) {
        const ts = timestamps[i];
        const close = roundPrice(closes[i]);
        if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0 || close === null || close <= 0) {
          continue;
        }
        candles.push({ tradeDate: new Date(ts * 1000), close });
      }
      return candles;
    } catch (err: any) {
      this.logger.debug(`Error fetching index history for ${symbol}: ${err.message}`);
      return [];
    } finally {
      clearTimeout(timer);
    }
  }

  private async syncMarketRegimeIfDue(nowMs: number): Promise<void> {
    if (!this.archive) return;
    if (nowMs - this.lastRegimeSyncAt < REGIME_SYNC_INTERVAL_MS) return;
    const isInitialRun = this.lastRegimeSyncAt === 0;
    this.lastRegimeSyncAt = nowMs;
    const range = isInitialRun ? '2y' : '1mo';
    let syncedAny = false;
    for (const symbol of [REGIME_SYMBOL_NIFTY50, REGIME_SYMBOL_INDIAVIX]) {
      try {
        const candles = await this.fetchIndexHistory(symbol, range);
        if (candles.length) {
          await this.archive.recordMarketRegimeCandles(symbol, candles);
          syncedAny = true;
        }
      } catch (err: any) {
        this.logger.warn(`Market regime sync failed for ${symbol}: ${err.message}`);
      }
    }
    if (!syncedAny) {
      // Allow retry on the next 30-min tick instead of waiting 6h after a transient failure.
      this.lastRegimeSyncAt = 0;
    }
  }

  /**
   * Scans eligible IPOs (past listing date or missing listing price) and updates their
   * actual exchange listing prices from NSE/BSE into the database.
   * Coalesces concurrent runs so startup, periodic ticks, and manual triggers share one pass.
   */
  syncListingPrices(): Promise<{ updated: number; failed: number }> {
    if (this.inFlight) return this.inFlight;
    this.inFlight = this.runListingPriceSync().finally(() => {
      this.inFlight = undefined;
    });
    return this.inFlight;
  }

  private async runListingPriceSync(): Promise<{ updated: number; failed: number }> {
    this.logger.log('Starting automated exchange listing price sync...');
    const now = new Date();

    const eligibleIpos = await this.prisma.iPO.findMany({
      where: {
        isActive: true,
        listingDate: { lte: now },
        closeDate: { lt: now },
      },
    });

    let updated = 0;
    let failed = 0;

    for (const ipo of eligibleIpos) {
      try {
        const data = await this.fetchListingPriceForIpo(ipo.name, ipo.symbol || undefined);
        if (data && data.listingPrice > 0) {
          await this.prisma.iPO.update({
            where: { id: ipo.id },
            data: {
              symbol: data.symbol,
              listingPrice: data.listingPrice,
              currentPrice: data.currentPrice ?? undefined,
            },
          });
          if (this.archive && data.candles?.length) {
            try {
              await this.archive.recordMarketPriceCandles(ipo.id, data.candles);
            } catch (archiveErr: any) {
              this.logger.warn(`Price history archive failed for "${ipo.name}": ${archiveErr.message}`);
            }
          }
          this.logger.log(`Updated IPO "${ipo.name}" with Exchange Listing Price: ₹${data.listingPrice} (${data.symbol})`);
          updated++;
        } else {
          failed++;
        }
      } catch (err: any) {
        this.logger.warn(`Could not sync listing price for "${ipo.name}": ${err.message}`);
        failed++;
      }
    }

    this.logger.log(`Listing price sync completed. Updated: ${updated}, Unresolved: ${failed}`);
    if (this.archive) {
      await this.syncMarketRegimeIfDue(now.getTime());
    }
    return { updated, failed };
  }
}
