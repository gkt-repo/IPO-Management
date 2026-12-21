import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { companyKey } from './catalogue-parser';

const CHECK_INTERVAL_MS = 15 * 60_000;
const IST_OFFSET_MS = 330 * 60_000;
const STATE_ID = 'ipoguru';
const IPOGURU_URL = 'https://www.ipoguru.in/api/v2/gmp?status=open';
const MARKET_START_HOUR_IST = 9;
const MARKET_END_HOUR_IST = 18; // Inclusive: 9, 10, ..., 18 => 10 hourly slots

export interface GmpItem {
  slug?: string;
  name: string;
  gmpPrice: number | null;
  gmpPercent: number | null;
  gmpEstListingPrice: number | null;
}

export function istClock(now: Date): { dayKey: string; hour: number } {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return {
    dayKey: ist.toISOString().slice(0, 10),
    hour: ist.getUTCHours(),
  };
}

function parseFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const cleaned = value.replace(/[₹,%\s]/g, '').replace(/^\+/, '');
    if (!cleaned || !/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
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
    });
  }
  return items;
}

@Injectable()
export class GmpService implements OnModuleDestroy {
  private readonly logger = new Logger(GmpService.name);
  private timer?: ReturnType<typeof setInterval>;
  private inFlight?: Promise<void>;

  constructor(private readonly prisma: PrismaService) {}

  private get apiKey(): string {
    return (process.env.IPOGURU_API_KEY || '').trim();
  }

  private get dailyLimit(): number {
    const parsed = Number(process.env.IPOGURU_DAILY_LIMIT);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : 10;
  }

  private get minIntervalMs(): number {
    const parsed = Number(process.env.IPOGURU_MIN_INTERVAL_MINUTES);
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
    const state = await this.prisma.gmpSyncState.findUnique({ where: { id: STATE_ID } });
    const { dayKey } = istClock(new Date());
    const requestsUsedToday = state && state.dayKey === dayKey ? state.requestsUsed : 0;
    return {
      enabled: !!this.apiKey,
      source: 'IPOGURU',
      dayKey,
      requestsUsedToday,
      dailyLimit: this.dailyLimit,
      lastFetchedAt: state?.lastFetchedAt?.toISOString() ?? null,
      lastStatus: state?.lastStatus ?? null,
      lastError: state?.lastError ?? null,
      isRefreshing: !!this.inFlight,
      windowIst: '09:00-18:59 (hourly)',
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
    if (!this.apiKey) return;

    const { dayKey, hour } = istClock(now);
    if (hour < MARKET_START_HOUR_IST || hour > MARKET_END_HOUR_IST) {
      return;
    }

    const existing = await this.prisma.gmpSyncState.findUnique({ where: { id: STATE_ID } });
    const isSameDay = existing?.dayKey === dayKey;
    const usedToday = isSameDay ? existing.requestsUsed : 0;

    if (usedToday >= this.dailyLimit) return;
    if (isSameDay && existing?.lastStatus === 'rate_limited') return;
    if (existing?.lastFetchedAt && now.getTime() - existing.lastFetchedAt.getTime() < this.minIntervalMs) {
      return;
    }

    // Reserve quota in DB BEFORE calling the API so restarts/errors cannot retry-loop.
    await this.prisma.gmpSyncState.upsert({
      where: { id: STATE_ID },
      create: {
        id: STATE_ID,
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

    try {
      const response = await fetch(IPOGURU_URL, {
        headers: {
          'X-API-KEY': this.apiKey,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(10_000),
      });

      if (response.status === 429) {
        await this.prisma.gmpSyncState.update({
          where: { id: STATE_ID },
          data: { lastStatus: 'rate_limited', lastError: 'HTTP 429 rate limited by IPO Guru' },
        });
        this.logger.warn('IPO Guru returned 429; pausing GMP sync until next IST day');
        return;
      }

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const items = parseIpoGuruResponse(await response.json());
      const updated = await this.applyGmpUpdates(items, now);

      await this.prisma.gmpSyncState.update({
        where: { id: STATE_ID },
        data: { lastStatus: 'ok', lastError: null },
      });
      this.logger.log(`GMP refreshed from IPO Guru: ${updated}/${items.length} matched (req ${usedToday + 1}/${this.dailyLimit})`);
    } catch (err: any) {
      await this.prisma.gmpSyncState.update({
        where: { id: STATE_ID },
        data: { lastStatus: 'error', lastError: String(err?.message ?? 'Unknown error').slice(0, 300) },
      });
      this.logger.warn(`IPO Guru GMP fetch failed: ${err?.message}`);
    }
  }

  private async applyGmpUpdates(items: GmpItem[], now: Date): Promise<number> {
    if (!items.length) return 0;

    const ipos = await this.prisma.iPO.findMany({
      where: { isActive: true },
      select: { id: true, name: true, slug: true },
    });
    const byKey = new Map(ipos.map((i) => [companyKey(i.name), i]));
    const bySlug = new Map(ipos.map((i) => [i.slug.toLowerCase(), i]));

    let updated = 0;
    for (const item of items) {
      const target = byKey.get(companyKey(item.name)) ?? (item.slug ? bySlug.get(item.slug.toLowerCase()) : undefined);
      if (!target) continue;

      await this.prisma.iPO.update({
        where: { id: target.id },
        data: {
          gmpPrice: item.gmpPrice,
          gmpPercent: item.gmpPercent,
          gmpEstListingPrice: item.gmpEstListingPrice,
          gmpUpdatedAt: now,
          gmpSource: 'IPOGURU',
        },
      });
      updated++;
    }
    return updated;
  }
}
