import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  aggregateGmpUpdates,
  GmpItem,
  GmpSourceId,
  parseIpo360,
  parseIpoMarket,
  parseIpoTrack,
} from './gmp-parser';

export { GmpItem } from './gmp-parser';

const CHECK_INTERVAL_MS = 15 * 60_000;
const STALE_BOOTSTRAP_MS = 24 * 3_600_000;
const IST_OFFSET_MS = 330 * 60_000;
const FETCH_TIMEOUT_MS = 12_000;
const MAX_RESPONSE_CHARS = 2_000_000;

const STATE_ID_MULTI = 'multi';

const MULTI_START_HOUR_IST = 8;
const MULTI_END_HOUR_IST = 22; // Inclusive: 8..22 IST

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

interface HtmlSourceConfig {
  id: GmpSourceId;
  url: string;
  parse: (html: string) => GmpItem[];
}

export const MULTI_HTML_SOURCES: readonly HtmlSourceConfig[] = [
  { id: 'IPO360', url: 'https://www.ipo360.in/gmp', parse: parseIpo360 },
  { id: 'IPOMARKET', url: 'https://www.ipomarket.in/gmp', parse: parseIpoMarket },
  { id: 'IPOTRACK', url: 'https://ipotrack.in/', parse: parseIpoTrack },
];

export interface SourceFetchResult {
  id: GmpSourceId;
  ok: boolean;
  items: GmpItem[];
  status: 'ok' | 'error' | 'rate_limited';
  error?: string;
}

export interface SourceStatusSummary {
  id: GmpSourceId;
  lastStatus: 'ok' | 'error' | 'rate_limited' | null;
  count: number;
  error: string | null;
}

export function istClock(now: Date): { dayKey: string; hour: number } {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return {
    dayKey: ist.toISOString().slice(0, 10),
    hour: ist.getUTCHours(),
  };
}

@Injectable()
export class GmpService implements OnModuleDestroy {
  private readonly logger = new Logger(GmpService.name);
  private timer?: ReturnType<typeof setInterval>;
  private inFlight?: Promise<void>;
  private lastSourceStatuses: SourceStatusSummary[] = [];

  constructor(private readonly prisma: PrismaService) {}

  private get multiSourceEnabled(): boolean {
    return (process.env.GMP_MULTI_SOURCE_ENABLED ?? 'true').trim().toLowerCase() !== 'false';
  }

  private get multiIntervalMs(): number {
    const parsed = Number(process.env.GMP_INTERVAL_MINUTES);
    const minutes = Number.isFinite(parsed) && parsed > 0 ? parsed : 55;
    return minutes * 60_000;
  }

  start() {
    this.timer ??= setInterval(() => {
      void this.refreshIfDue();
    }, CHECK_INTERVAL_MS);
    this.timer.unref();
    return this.refreshIfDue();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async getStatus() {
    const state = await this.prisma.gmpSyncState.findUnique({ where: { id: STATE_ID_MULTI } });
    const { dayKey } = istClock(new Date());
    const requestsUsedToday = state && state.dayKey === dayKey ? state.requestsUsed : 0;

    return {
      enabled: this.multiSourceEnabled,
      source: 'MULTI',
      sources: this.lastSourceStatuses,
      dayKey,
      requestsUsedToday,
      dailyLimit: null,
      lastFetchedAt: state?.lastFetchedAt?.toISOString() ?? null,
      lastStatus: state?.lastStatus ?? null,
      lastError: state?.lastError ?? null,
      isRefreshing: !!this.inFlight,
      windowIst: '08:00-22:59 (hourly)',
    };
  }

  refreshIfDue(now = new Date()): Promise<void> {
    if (this.inFlight) return this.inFlight;
    this.inFlight = this.runIfDue(now)
      .catch((err) => {
        this.logger.warn(`GMP sync check failed: ${err.message}`);
      })
      .finally(() => {
        this.inFlight = undefined;
      });
    return this.inFlight;
  }

  private async runIfDue(now: Date): Promise<void> {
    if (!this.multiSourceEnabled) return;
    await this.runMultiSourceIfDue(now);
  }

  private async runMultiSourceIfDue(now: Date): Promise<void> {
    const { dayKey, hour } = istClock(now);
    const existing = await this.prisma.gmpSyncState.findUnique({ where: { id: STATE_ID_MULTI } });
    const isSameDay = existing?.dayKey === dayKey;
    const usedToday = isSameDay ? existing.requestsUsed : 0;
    const lastFetchedMs = existing?.lastFetchedAt?.getTime();
    const isStaleOrNeverFetched =
      lastFetchedMs === undefined || now.getTime() - lastFetchedMs >= STALE_BOOTSTRAP_MS;

    if (!isStaleOrNeverFetched && (hour < MULTI_START_HOUR_IST || hour > MULTI_END_HOUR_IST)) {
      return;
    }
    if (lastFetchedMs !== undefined && now.getTime() - lastFetchedMs < this.multiIntervalMs) {
      return;
    }

    await this.prisma.gmpSyncState.upsert({
      where: { id: STATE_ID_MULTI },
      create: {
        id: STATE_ID_MULTI,
        dayKey,
        requestsUsed: 1,
        lastFetchedAt: now,
        lastStatus: 'in_progress',
        lastError: null,
      },
      update: {
        dayKey,
        requestsUsed: usedToday + 1,
        lastFetchedAt: now,
        lastStatus: 'in_progress',
        lastError: null,
      },
    });

    const results = await Promise.all(
      MULTI_HTML_SOURCES.map((source) => this.fetchHtmlSource(source)),
    );
    this.lastSourceStatuses = results.map((r) => ({
      id: r.id,
      lastStatus: r.status,
      count: r.items.length,
      error: r.error ?? null,
    }));

    const succeeded = results.filter((r) => r.ok);
    const failed = results.filter((r) => !r.ok);
    const combinedItems = succeeded.flatMap((r) => r.items);

    if (!succeeded.length) {
      const errorSummary = failed.map((r) => `${r.id}: ${r.error ?? r.status}`).join('; ').slice(0, 300);
      await this.prisma.gmpSyncState.update({
        where: { id: STATE_ID_MULTI },
        data: { lastStatus: 'error', lastError: errorSummary || 'All GMP sources failed' },
      });
      this.logger.warn(`Multi-source GMP fetch failed: ${errorSummary}`);
      return;
    }

    try {
      const updated = await this.applyGmpUpdates(combinedItems, now);
      const errorSummary = failed.length
        ? failed.map((r) => `${r.id}: ${r.error ?? r.status}`).join('; ').slice(0, 300)
        : null;
      await this.prisma.gmpSyncState.update({
        where: { id: STATE_ID_MULTI },
        data: {
          lastStatus: failed.length ? 'partial' : 'ok',
          lastError: errorSummary,
        },
      });
      const sourceCounts = succeeded.map((r) => `${r.id}=${r.items.length}`).join(', ');
      this.logger.log(
        `GMP refreshed from ${succeeded.length}/${results.length} sources (${sourceCounts}): ${updated} IPOs updated`,
      );
      if (errorSummary) {
        this.logger.warn(`Partial GMP source errors: ${errorSummary}`);
      }
    } catch (err: any) {
      await this.prisma.gmpSyncState.update({
        where: { id: STATE_ID_MULTI },
        data: { lastStatus: 'error', lastError: String(err?.message ?? 'Unknown error').slice(0, 300) },
      });
      this.logger.warn(`GMP DB update failed: ${err?.message}`);
    }
  }

  private async fetchHtmlSource(source: HtmlSourceConfig): Promise<SourceFetchResult> {
    try {
      const response = await fetch(source.url, {
        headers: {
          'User-Agent': BROWSER_USER_AGENT,
          Accept: 'text/html,application/xhtml+xml',
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const html = await response.text();
      if (html.length > MAX_RESPONSE_CHARS) {
        throw new Error('Unexpectedly large GMP response');
      }
      const items = source.parse(html);
      return { id: source.id, ok: true, items, status: 'ok' };
    } catch (err: any) {
      const msg = String(err?.message ?? 'Unknown error').slice(0, 200);
      this.logger.warn(`${source.id} GMP fetch failed: ${msg}`);
      return { id: source.id, ok: false, items: [], status: 'error', error: msg };
    }
  }

  private async applyGmpUpdates(items: GmpItem[], now: Date): Promise<number> {
    if (!items.length) return 0;

    const ipos = await this.prisma.iPO.findMany({
      where: { isActive: true },
      select: {
        id: true,
        name: true,
        slug: true,
        symbol: true,
        issuePrice: true,
        priceBand: true,
        metadata: true,
      },
    });

    const updates = aggregateGmpUpdates(items, ipos, now);
    for (const update of updates) {
      await this.prisma.iPO.update({
        where: { id: update.ipoId },
        data: {
          gmpPrice: update.gmpPrice,
          gmpPercent: update.gmpPercent,
          gmpEstListingPrice: update.gmpEstListingPrice,
          gmpUpdatedAt: update.gmpUpdatedAt,
          gmpSource: update.gmpSource,
        },
      });
    }
    return updates.length;
  }
}
