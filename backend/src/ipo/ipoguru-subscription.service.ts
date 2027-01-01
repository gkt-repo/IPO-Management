import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  companyKey,
  IpoGuruSubscriptionItem,
  parseIpoGuruSubscriptionList,
} from './catalogue-parser';
import { istClock } from './gmp.service';

const STATE_ID_IPOGURU = 'ipoguru';
const IPOGURU_V3_BASE = 'https://www.ipoguru.in/api/v3';
const FETCH_TIMEOUT_MS = 12_000;
const DAY_DIFF_TOLERANCE_MS = 30 * 86_400_000;
const DEFAULT_START_HOUR_IST = 10;
const DEFAULT_END_HOUR_IST = 19; // Inclusive: 10..19 IST => open through post-close reconciliation
const CLOSE_PEAK_START_MIN_IST = 14 * 60; // 14:00 IST
const CLOSE_PEAK_END_MIN_IST = 17 * 60 + 30; // 17:30 IST
const SNAPSHOT_3PM_START_MIN_IST = 14 * 60 + 50; // 14:50 IST
const SNAPSHOT_3PM_END_MIN_IST = 15 * 60 + 25; // 15:25 IST
const IST_OFFSET_MS = 330 * 60_000;
const PAUSED_STATUSES = new Set(['rate_limited', 'auth_error']);

export type IpoGuruBoard = 'MAINBOARD' | 'SME';
export type IpoGuruStatusFilter = 'open' | 'closed';

export interface IpoGuruFetchTarget {
  board: IpoGuruBoard;
  status: IpoGuruStatusFilter;
  isClosingDay?: boolean;
}

function istMinuteOfDay(date: Date): number {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  return ist.getUTCHours() * 60 + ist.getUTCMinutes();
}

const TARGET_PRIORITY = (t: IpoGuruFetchTarget, in3pmWindow: boolean): number => {
  if (t.isClosingDay && t.status === 'open') {
    if (t.board === 'SME') return 1;
    return in3pmWindow ? 2 : 3;
  }
  if (t.board === 'SME' && t.status === 'open') return 4;
  if (t.board === 'SME' && t.status === 'closed') return 5;
  if (t.board === 'MAINBOARD' && t.status === 'open') return 6;
  return 7;
};

export function ipoGuruListUrl(target: IpoGuruFetchTarget): string {
  const path = target.board === 'SME' ? 'sme-ipos' : 'mainboard-ipos';
  return `${IPOGURU_V3_BASE}/${path}?status=${target.status}`;
}

export function matchIpoGuruSubscription(
  items: readonly IpoGuruSubscriptionItem[],
  candidate: {
    name: string;
    exchangeSymbol?: string;
    issueType: string;
    openDate?: Date;
    slug?: string;
  },
): IpoGuruSubscriptionItem | undefined {
  if (!items.length) return undefined;
  const board: IpoGuruBoard = candidate.issueType === 'SME' ? 'SME' : 'MAINBOARD';
  const sameBoard = items.filter((item) => item.board === board);
  if (!sameBoard.length) return undefined;

  const isDateCompatible = (item: IpoGuruSubscriptionItem): boolean => {
    if (!item.openDate || !candidate.openDate) return true;
    return Math.abs(item.openDate.getTime() - candidate.openDate.getTime()) <= DAY_DIFF_TOLERANCE_MS;
  };

  const eligible = sameBoard.filter(isDateCompatible);
  if (!eligible.length) return undefined;

  const sym = candidate.exchangeSymbol?.trim().toUpperCase();
  if (sym) {
    const bySym = eligible.find((item) => item.symbol === sym);
    if (bySym) return bySym;
  }

  const key = companyKey(candidate.name);
  if (key) {
    const byName = eligible.find(
      (item) => companyKey(item.name) === key || (item.displayName ? companyKey(item.displayName) === key : false),
    );
    if (byName) return byName;
  }

  const slug = candidate.slug?.trim().toLowerCase();
  if (slug) {
    const bySlug = eligible.find((item) => item.slug === slug);
    if (bySlug) return bySlug;
  }

  return undefined;
}

@Injectable()
export class IpoGuruSubscriptionService {
  private readonly logger = new Logger(IpoGuruSubscriptionService.name);
  private lastItemsCount = 0;
  private lastStatusSnapshot: {
    requestsUsedToday: number;
    dayKey: string | null;
    lastFetchedAt: string | null;
    lastStatus: string | null;
    lastError: string | null;
  } = {
    requestsUsedToday: 0,
    dayKey: null,
    lastFetchedAt: null,
    lastStatus: null,
    lastError: null,
  };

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

  private get nonCloseIntervalMs(): number {
    const parsed = Number(process.env.IPOGURU_NON_CLOSE_INTERVAL_MINUTES);
    const minutes = Number.isFinite(parsed) && parsed > 0 ? parsed : 120;
    return Math.max(this.minIntervalMs, minutes * 60_000);
  }

  private get closePeakIntervalMs(): number {
    const parsed = Number(process.env.IPOGURU_CLOSE_PEAK_INTERVAL_MINUTES);
    const minutes = Number.isFinite(parsed) && parsed > 0 ? parsed : 30;
    return minutes * 60_000;
  }

  getCachedStatus() {
    const { dayKey } = istClock(new Date());
    return {
      enabled: !!this.apiKey,
      dayKey,
      requestsUsedToday: this.lastStatusSnapshot.dayKey === dayKey
        ? this.lastStatusSnapshot.requestsUsedToday
        : 0,
      dailyLimit: this.dailyLimit,
      lastFetchedAt: this.lastStatusSnapshot.lastFetchedAt,
      lastStatus: this.lastStatusSnapshot.lastStatus,
      lastError: this.lastStatusSnapshot.lastError,
      lastItemsCount: this.lastItemsCount,
      windowIst: '10:00-19:59 (hourly)',
    };
  }

  async getStatus() {
    const state = await this.prisma.gmpSyncState.findUnique({ where: { id: STATE_ID_IPOGURU } });
    const { dayKey } = istClock(new Date());
    const requestsUsedToday = state && state.dayKey === dayKey ? state.requestsUsed : 0;

    return {
      enabled: !!this.apiKey,
      dayKey,
      requestsUsedToday,
      dailyLimit: this.dailyLimit,
      lastFetchedAt: state?.lastFetchedAt?.toISOString() ?? null,
      lastStatus: state?.lastStatus ?? null,
      lastError: state?.lastError ?? null,
      lastItemsCount: this.lastItemsCount,
      windowIst: '10:00-19:59 (hourly)',
    };
  }

  async fetchTargets(targets: IpoGuruFetchTarget[], now = new Date()): Promise<IpoGuruSubscriptionItem[]> {
    if (!this.apiKey || !targets.length) return [];

    const { dayKey, hour } = istClock(now);
    if (hour < DEFAULT_START_HOUR_IST || hour > DEFAULT_END_HOUR_IST) {
      return [];
    }

    const existing = await this.prisma.gmpSyncState.findUnique({ where: { id: STATE_ID_IPOGURU } });
    const isSameDay = existing?.dayKey === dayKey;
    let usedToday = isSameDay ? existing.requestsUsed : 0;

    if (usedToday >= this.dailyLimit) return [];
    if (isSameDay && existing?.lastStatus && PAUSED_STATUSES.has(existing.lastStatus)) return [];

    // Deduplicate and merge isClosingDay flags per board+status.
    const uniqueMap = new Map<string, IpoGuruFetchTarget>();
    for (const t of targets) {
      const key = `${t.board}:${t.status}`;
      const prev = uniqueMap.get(key);
      uniqueMap.set(key, {
        ...t,
        isClosingDay: !!(prev?.isClosingDay || t.isClosingDay),
      });
    }

    const minuteOfDay = istMinuteOfDay(now);
    const hasClosingOpenTarget = [...uniqueMap.values()].some((t) => t.isClosingDay && t.status === 'open');
    const in3pmWindow = hasClosingOpenTarget &&
      minuteOfDay >= SNAPSHOT_3PM_START_MIN_IST &&
      minuteOfDay <= SNAPSHOT_3PM_END_MIN_IST;
    const inClosePeakWindow = hasClosingOpenTarget &&
      minuteOfDay >= CLOSE_PEAK_START_MIN_IST &&
      minuteOfDay <= CLOSE_PEAK_END_MIN_IST;

    const alreadyFetched3pmToday = !!(
      isSameDay &&
      existing?.lastFetchedAt &&
      istMinuteOfDay(existing.lastFetchedAt) >= SNAPSHOT_3PM_START_MIN_IST &&
      istMinuteOfDay(existing.lastFetchedAt) <= SNAPSHOT_3PM_END_MIN_IST
    );

    // Guarantee a dedicated 15:00 IST closing-day snapshot even if an earlier poll ran recently.
    const bypassCooldownFor3pm = in3pmWindow && !alreadyFetched3pmToday;

    let requiredIntervalMs: number;
    if (inClosePeakWindow) {
      requiredIntervalMs = this.closePeakIntervalMs;
    } else if (hasClosingOpenTarget && hour < 14) {
      requiredIntervalMs = this.nonCloseIntervalMs;
    } else if ([...uniqueMap.values()].some((t) => t.status === 'closed')) {
      requiredIntervalMs = this.minIntervalMs;
    } else {
      requiredIntervalMs = this.nonCloseIntervalMs;
    }

    if (
      !bypassCooldownFor3pm &&
      existing?.lastFetchedAt &&
      now.getTime() - existing.lastFetchedAt.getTime() < requiredIntervalMs
    ) {
      return [];
    }

    const orderedTargets = [...uniqueMap.values()].sort(
      (a, b) => TARGET_PRIORITY(a, in3pmWindow) - TARGET_PRIORITY(b, in3pmWindow),
    );

    const collected: IpoGuruSubscriptionItem[] = [];
    const errors: string[] = [];
    let succeededCount = 0;
    let paused = false;

    for (const target of orderedTargets) {
      if (usedToday >= this.dailyLimit) break;
      // Reserve 1 slot on closing day before 18:00 IST for post-close reconciliation (unless we're in the 3pm window).
      if (
        hasClosingOpenTarget &&
        target.status === 'open' &&
        !in3pmWindow &&
        hour < 18 &&
        this.dailyLimit >= 2 &&
        usedToday >= this.dailyLimit - 1
      ) {
        continue;
      }

      // Reserve quota in DB BEFORE calling the API so restarts/errors cannot retry-loop.
      usedToday += 1;
      await this.prisma.gmpSyncState.upsert({
        where: { id: STATE_ID_IPOGURU },
        create: {
          id: STATE_ID_IPOGURU,
          dayKey,
          requestsUsed: usedToday,
          lastFetchedAt: now,
          lastStatus: 'in_progress',
          lastError: null,
        },
        update: {
          dayKey,
          requestsUsed: usedToday,
          lastFetchedAt: now,
          lastStatus: 'in_progress',
          lastError: null,
        },
      });
      this.lastStatusSnapshot = {
        requestsUsedToday: usedToday,
        dayKey,
        lastFetchedAt: now.toISOString(),
        lastStatus: 'in_progress',
        lastError: null,
      };

      const url = ipoGuruListUrl(target);
      try {
        const response = await fetch(url, {
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });

        if (response.status === 429) {
          const msg = 'HTTP 429 rate limited by IPO Guru';
          paused = true;
          await this.prisma.gmpSyncState.update({
            where: { id: STATE_ID_IPOGURU },
            data: { lastStatus: 'rate_limited', lastError: msg },
          });
          this.lastStatusSnapshot = { ...this.lastStatusSnapshot, lastStatus: 'rate_limited', lastError: msg };
          this.logger.warn('IPO Guru returned 429; pausing subscription sync until next IST day');
          break;
        }

        if (response.status === 401 || response.status === 403 || response.status === 410) {
          const msg = `HTTP ${response.status} from IPO Guru v3`;
          paused = true;
          await this.prisma.gmpSyncState.update({
            where: { id: STATE_ID_IPOGURU },
            data: { lastStatus: 'auth_error', lastError: msg },
          });
          this.lastStatusSnapshot = { ...this.lastStatusSnapshot, lastStatus: 'auth_error', lastError: msg };
          this.logger.warn(`IPO Guru returned ${response.status}; pausing subscription sync until next IST day`);
          break;
        }

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }

        const parsed = parseIpoGuruSubscriptionList(await response.json(), target.board, now);
        collected.push(...parsed);
        succeededCount += 1;
      } catch (err: any) {
        const msg = `${target.board}/${target.status}: ${String(err?.message ?? 'Unknown error')}`;
        errors.push(msg);
        this.logger.warn(`IPO Guru v3 subscription fetch failed (${msg})`);
      }
    }

    if (!paused && (succeededCount > 0 || errors.length > 0)) {
      const errorSummary = errors.length ? errors.join('; ').slice(0, 300) : null;
      const finalStatus = succeededCount > 0 ? (errors.length ? 'partial' : 'ok') : 'error';
      await this.prisma.gmpSyncState.update({
        where: { id: STATE_ID_IPOGURU },
        data: { lastStatus: finalStatus, lastError: errorSummary },
      });
      this.lastStatusSnapshot = { ...this.lastStatusSnapshot, lastStatus: finalStatus, lastError: errorSummary };
    }

    this.lastItemsCount = collected.length;
    if (collected.length) {
      this.logger.log(`IPO Guru v3 subscription fetched: ${collected.length} items across ${succeededCount} endpoint(s)`);
    }
    return collected;
  }
}
