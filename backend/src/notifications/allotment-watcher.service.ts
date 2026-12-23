import { forwardRef, Inject, Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import { AllotmentStatus, IPO } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PanService } from '../pan/pan.service';
import { PeekService, RegistrarCheckResult } from '../peek/peek.service';
import { IpoService } from '../ipo/ipo.service';
import {
  allotmentReadiness,
  allotmentWatchWindow,
  isAutoCheckableRegistrar,
  isNumericRegistrarClientId,
  WATCH_DISCOVERY_INTERVAL_MS,
  WATCH_SPILLOVER_INTERVAL_MS,
} from '../ipo/ipo-lifecycle';
import { lockUser } from '../common/user-lock';
import {
  AllotmentOutcomeEntry,
  buildAllotmentNotificationContent,
  buildDedupeKey,
  NotificationService,
} from './notification.service';

const WATCHER_TICK_MS = 5 * 60_000;
const NOT_ALLOTTED_GRACE_MS = 60 * 60_000; // Wait until >= 1h past watch start (6 PM IST) for empty "not found" confirmation.
const NO_RECORD_RECHECK_INTERVAL_MS = 2 * 60 * 60_000; // Relaxed re-check for previously notified NO_RECORD_FOUND rows.
const INTERVAL_JITTER_SLACK_MS = 60_000; // Avoid skipping a tick by milliseconds of timer jitter.
const CHECK_CONCURRENCY = 3;

function isDiscoveryEligibleRegistrar(registrar?: string | null): boolean {
  const reg = (registrar || '').trim().toUpperCase();
  return !reg || reg === 'UNKNOWN' || isAutoCheckableRegistrar(reg);
}

export interface PendingNotificationDelivery {
  id: string;
  userId: string;
  title: string;
  body: string;
  ipoName: string;
  ipoId: string;
}

export function shouldNotifyNotAllotted(params: {
  errorCode: string | null;
  consecutiveNotAllotted: number;
  ipoHasConfirmedAllotment: boolean;
  listingPrice: number | null;
  watchStartAt: Date;
  now: Date;
}): boolean {
  if (params.errorCode === 'ZERO_SHARES_ALLOTTED') return true;
  if (params.ipoHasConfirmedAllotment) return true;
  if (params.consecutiveNotAllotted >= 2) {
    if (params.listingPrice != null) return true;
    return params.now.getTime() >= params.watchStartAt.getTime() + NOT_ALLOTTED_GRACE_MS;
  }
  return false;
}

@Injectable()
export class AllotmentWatcherService implements OnModuleDestroy {
  private readonly logger = new Logger(AllotmentWatcherService.name);
  private timer?: ReturnType<typeof setInterval>;
  private inFlight?: Promise<void>;
  private lastDiscoveryAttemptAt = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly panService: PanService,
    private readonly peekService: PeekService,
    private readonly notificationService: NotificationService,
    @Optional() @Inject(forwardRef(() => IpoService)) private readonly ipoService?: IpoService,
  ) {}

  private get enabled(): boolean {
    const raw = (process.env.ALLOTMENT_WATCHER_ENABLED ?? 'true').trim().toLowerCase();
    return raw !== 'false' && raw !== '0';
  }

  start() {
    if (!this.enabled) {
      this.logger.log('Allotment notification watcher disabled via ALLOTMENT_WATCHER_ENABLED.');
      return Promise.resolve();
    }
    this.timer ??= setInterval(() => {
      void this.runIfDue();
    }, WATCHER_TICK_MS);
    this.timer.unref();
    this.logger.log(`Allotment notification watcher started (tick=${WATCHER_TICK_MS / 60_000}m).`);
    return this.runIfDue();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  runIfDue(now = new Date()): Promise<void> {
    if (!this.enabled) return Promise.resolve();
    if (this.inFlight) return this.inFlight;
    this.inFlight = this.executeCycle(now)
      .catch((err: any) => {
        this.logger.warn(`Allotment watcher cycle failed: ${err?.message ?? 'unknown error'}`);
      })
      .finally(() => {
        this.inFlight = undefined;
      });
    return this.inFlight;
  }

  async executeCycle(now = new Date()): Promise<void> {
    // 0. Retry any recent notifications whose push or email delivery failed transiently.
    if (typeof this.notificationService.retryFailedDeliveries === 'function') {
      try {
        await this.notificationService.retryFailedDeliveries(now);
      } catch (err: any) {
        this.logger.warn(`Notification retry pass failed: ${err?.message ?? 'unknown error'}`);
      }
    }

    // 1. Fetch active IPOs with at least one applied check that still needs polling,
    //    notification, or relaxed safety re-checking after an empty "record not found".
    const candidateIpos = await this.prisma.iPO.findMany({
      where: {
        isActive: true,
        checks: {
          some: {
            hasApplied: true,
            OR: [
              { notifiedOutcome: null },
              {
                status: AllotmentStatus.ALLOTTED,
                notifiedOutcome: { not: 'ALLOTTED' },
              },
              {
                status: AllotmentStatus.NOT_ALLOTTED,
                errorCode: 'NO_RECORD_FOUND',
                notifiedOutcome: 'NOT_ALLOTTED',
              },
            ],
          },
        },
      },
    });

    if (candidateIpos.length === 0) return;

    // 2. Keep UNKNOWN (eligible for discovery) and KFintech / MUFG IPOs inside their watch window.
    //    Explicitly non-auto-checkable registrars (Bigshare, Skyline, etc.) are skipped.
    const activeIpos: { ipo: IPO; startAt: Date; intervalMs: number }[] = [];
    for (const ipo of candidateIpos) {
      if (!isDiscoveryEligibleRegistrar(ipo.registrar)) continue;
      const window = allotmentWatchWindow(ipo, now);
      if (window.active) {
        const readiness = allotmentReadiness(ipo, now);
        if ('reason' in readiness) continue;
        activeIpos.push({ ipo, startAt: window.startAt, intervalMs: window.intervalMs });
      } else if (
        'reason' in window &&
        window.reason === 'NO_SCHEDULE' &&
        isAutoCheckableRegistrar(ipo.registrar) &&
        isNumericRegistrarClientId(ipo.externalId) &&
        ipo.createdAt &&
        now.getTime() - ipo.createdAt.getTime() <= 72 * 3_600_000
      ) {
        activeIpos.push({ ipo, startAt: ipo.createdAt, intervalMs: WATCH_SPILLOVER_INTERVAL_MS });
      }
    }

    if (activeIpos.length === 0) return;

    // 3. Phase 1 — Discovery Gate: resolve UNKNOWN registrars or missing numeric clientIds
    //    before sending any PANs.
    const needsDiscoveryIds = activeIpos
      .filter(
        ({ ipo }) =>
          !isAutoCheckableRegistrar(ipo.registrar) ||
          !isNumericRegistrarClientId(ipo.externalId),
      )
      .map(({ ipo }) => ipo.id);

    if (needsDiscoveryIds.length > 0 && !this.ipoService) {
      this.logger.warn(
        `Watcher discovery gate unavailable (IpoService not injected); ${needsDiscoveryIds.length} IPO(s) cannot resolve registrar client IDs.`,
      );
    } else if (
      needsDiscoveryIds.length > 0 &&
      this.ipoService &&
      now.getTime() - this.lastDiscoveryAttemptAt >=
        WATCH_DISCOVERY_INTERVAL_MS - INTERVAL_JITTER_SLACK_MS
    ) {
      this.lastDiscoveryAttemptAt = now.getTime();
      try {
        await this.ipoService.syncDynamicCataloguesIfDue();
        const refreshed = await this.prisma.iPO.findMany({
          where: { id: { in: needsDiscoveryIds } },
        });
        const byId = new Map(refreshed.map((i) => [i.id, i]));
        for (const item of activeIpos) {
          const updated = byId.get(item.ipo.id);
          if (updated) item.ipo = updated;
        }
      } catch (err: any) {
        this.logger.warn(`Watcher registrar discovery failed: ${err?.message ?? 'unknown error'}`);
      }
    }

    // 4. Phase 2 — Targeted checks + per-user grouped notification evaluation.
    for (const { ipo, startAt, intervalMs } of activeIpos) {
      if (!isAutoCheckableRegistrar(ipo.registrar) || !isNumericRegistrarClientId(ipo.externalId)) {
        this.logger.debug(
          `Watcher skipping "${ipo.name}" (registrar=${ipo.registrar || 'UNKNOWN'}, externalId=${ipo.externalId || 'none'}).`,
        );
        continue;
      }
      await this.processIpo(ipo, startAt, intervalMs, now);
    }
  }

  private async processIpo(ipo: IPO, watchStartAt: Date, intervalMs: number, now: Date) {
    const checks = await this.prisma.allotmentCheck.findMany({
      where: {
        ipoId: ipo.id,
        hasApplied: true,
        OR: [
          { notifiedOutcome: null },
          {
            status: AllotmentStatus.ALLOTTED,
            notifiedOutcome: { not: 'ALLOTTED' },
          },
          {
            status: AllotmentStatus.NOT_ALLOTTED,
            errorCode: 'NO_RECORD_FOUND',
            notifiedOutcome: 'NOT_ALLOTTED',
          },
        ],
      },
      include: {
        savedPan: {
          select: { id: true, userId: true },
        },
      },
    });

    if (checks.length === 0) return;

    const primaryCutoff = new Date(now.getTime() - intervalMs + INTERVAL_JITTER_SLACK_MS);
    const recheckCutoff = new Date(
      now.getTime() - NO_RECORD_RECHECK_INTERVAL_MS + INTERVAL_JITTER_SLACK_MS,
    );
    const dueByUser = new Map<string, string[]>();
    const affectedUserIds = new Set<string>();

    for (const check of checks) {
      const userId = check.savedPan.userId;
      affectedUserIds.add(userId);
      if (check.status === AllotmentStatus.ALLOTTED) continue;
      const isSafetyRecheck = check.notifiedOutcome === 'NOT_ALLOTTED';
      const cutoff = isSafetyRecheck ? recheckCutoff : primaryCutoff;
      if (check.lastAutoCheckedAt && check.lastAutoCheckedAt > cutoff) continue;

      const list = dueByUser.get(userId) ?? [];
      list.push(check.savedPanId);
      dueByUser.set(userId, list);
    }

    // Decrypt and query only due PANs with bounded concurrency.
    const tasks: { userId: string; savedPanId: string; rawPan: string }[] = [];
    for (const [userId, panIds] of dueByUser.entries()) {
      try {
        const decrypted = await this.panService.getDecryptedPansForInternalJob(userId, panIds);
        for (const pan of decrypted) {
          tasks.push({ userId, savedPanId: pan.id, rawPan: pan.rawPan });
        }
      } catch (err: any) {
        this.logger.warn(`Watcher PAN decrypt failed for IPO "${ipo.name}" (${ipo.id}): ${err?.message ?? 'unknown'}`);
      }
    }

    for (let i = 0; i < tasks.length; i += CHECK_CONCURRENCY) {
      await Promise.all(
        tasks.slice(i, i + CHECK_CONCURRENCY).map(async (task) => {
          try {
            const result = await this.peekService.checkAllotment(
              task.rawPan,
              ipo.name,
              ipo.registrar,
              ipo.externalId ?? undefined,
            );
            await this.persistAutoResult(task.userId, task.savedPanId, ipo.id, result, now);
            this.logger.log(
              `Watcher checked "${ipo.name}" (${ipo.externalId}): status=${result.status}, source=${result.source}, errorCode=${result.errorCode ?? 'none'}`,
            );
          } catch (err: any) {
            this.logger.warn(`Watcher check error for IPO ${ipo.id}: ${err?.message ?? 'unknown'}`);
          }
        }),
      );
    }

    // Check if any PAN on this IPO has confirmed ALLOTTED (proves registrar data is live).
    const confirmedAllottedCount = await this.prisma.allotmentCheck.count({
      where: { ipoId: ipo.id, status: AllotmentStatus.ALLOTTED },
    });
    const ipoHasConfirmedAllotment = confirmedAllottedCount > 0;

    // Evaluate and create grouped notifications atomically per user, then deliver outside the lock.
    const deliveries: PendingNotificationDelivery[] = [];
    for (const userId of affectedUserIds) {
      try {
        const pending = await this.prepareUserNotification(
          userId,
          ipo,
          watchStartAt,
          ipoHasConfirmedAllotment,
          now,
        );
        if (pending) deliveries.push(pending);
      } catch (err: any) {
        this.logger.warn(`Watcher notification prep failed for IPO "${ipo.name}" (${ipo.id}): ${err?.message ?? 'unknown'}`);
      }
    }

    for (const delivery of deliveries) {
      try {
        await this.notificationService.deliverNotification(delivery.id, {
          userId: delivery.userId,
          title: delivery.title,
          body: delivery.body,
          ipoName: delivery.ipoName,
          data: { ipoId: delivery.ipoId, route: `/ipo/${delivery.ipoId}` },
        });
      } catch (err: any) {
        this.logger.warn(`Watcher notification delivery failed (${delivery.id}): ${err?.message ?? 'unknown'}`);
      }
    }
  }

  private async persistAutoResult(
    userId: string,
    savedPanId: string,
    ipoId: string,
    result: RegistrarCheckResult,
    now: Date,
  ) {
    await this.prisma.$transaction(async (tx) => {
      await lockUser(tx, userId);

      const pan = await tx.savedPan.findFirst({
        where: { id: savedPanId, userId },
        select: { id: true },
      });
      if (!pan) return;

      const existing = await tx.allotmentCheck.findUnique({
        where: { savedPanId_ipoId: { savedPanId, ipoId } },
      });
      if (!existing?.hasApplied || existing.status === AllotmentStatus.ALLOTTED) return;

      const nextStreak =
        result.status === AllotmentStatus.NOT_ALLOTTED
          ? existing.consecutiveNotAllotted + 1
          : 0;

      const statusChanged = existing.status !== result.status;
      const attemptChanged =
        existing.latestAttemptStatus !== result.status ||
        existing.errorCode !== (result.errorCode ?? null);

      await tx.allotmentCheck.update({
        where: { savedPanId_ipoId: { savedPanId, ipoId } },
        data: {
          status: result.status,
          allottedQuantity: result.sharesAllotted,
          latestAttemptStatus: result.status,
          source: result.source,
          checkedAt: now,
          lastAutoCheckedAt: now,
          consecutiveNotAllotted: nextStreak,
          errorCode: result.errorCode ?? null,
          diagnosticMessage: result.message,
        },
      });

      if (statusChanged || attemptChanged) {
        await tx.allotmentHistory.create({
          data: {
            savedPanId,
            ipoId,
            status: result.status,
            allottedQuantity: result.sharesAllotted,
            source: result.source,
            errorCode: result.errorCode ?? null,
            diagnosticMessage: result.message,
          },
        });
      }
    });
  }

  private async prepareUserNotification(
    userId: string,
    ipo: IPO,
    watchStartAt: Date,
    ipoHasConfirmedAllotment: boolean,
    now: Date,
  ): Promise<PendingNotificationDelivery | null> {
    return this.prisma.$transaction(async (tx) => {
      await lockUser(tx, userId);

      const userPans = await tx.savedPan.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
        select: { id: true, label: true },
      });
      if (userPans.length === 0) return null;

      const labelByPanId = new Map(
        userPans.map((p, idx) => [
          p.id,
          p.label?.trim() ? p.label.trim() : `PAN #${idx + 1}`,
        ]),
      );

      const checks = await tx.allotmentCheck.findMany({
        where: {
          savedPanId: { in: userPans.map((p) => p.id) },
          ipoId: ipo.id,
          hasApplied: true,
        },
      });

      const orderByPan = new Map(userPans.map((p, idx) => [p.id, idx]));
      checks.sort((a, b) => (orderByPan.get(a.savedPanId) ?? 0) - (orderByPan.get(b.savedPanId) ?? 0));

      const entries: AllotmentOutcomeEntry[] = [];
      for (const check of checks) {
        if (check.status === AllotmentStatus.ALLOTTED && check.notifiedOutcome !== 'ALLOTTED') {
          entries.push({
            savedPanId: check.savedPanId,
            displayLabel: labelByPanId.get(check.savedPanId) ?? 'PAN #1',
            status: 'ALLOTTED',
            allottedQuantity: check.allottedQuantity,
            isCorrection: check.notifiedOutcome === 'NOT_ALLOTTED',
          });
        } else if (
          check.status === AllotmentStatus.NOT_ALLOTTED &&
          check.notifiedOutcome === null &&
          shouldNotifyNotAllotted({
            errorCode: check.errorCode,
            consecutiveNotAllotted: check.consecutiveNotAllotted,
            ipoHasConfirmedAllotment,
            listingPrice: ipo.listingPrice,
            watchStartAt,
            now,
          })
        ) {
          entries.push({
            savedPanId: check.savedPanId,
            displayLabel: labelByPanId.get(check.savedPanId) ?? 'PAN #1',
            status: 'NOT_ALLOTTED',
            allottedQuantity: 0,
          });
        }
      }

      if (entries.length === 0) return null;

      const content = buildAllotmentNotificationContent(ipo.name, entries);
      const dedupeKey = buildDedupeKey(userId, ipo.id, entries);

      const record = await this.notificationService.createRecord(
        {
          userId,
          ipoId: ipo.id,
          ipoName: ipo.name,
          dedupeKey,
          type: content.type,
          title: content.title,
          body: content.body,
          data: { ipoId: ipo.id, route: `/ipo/${ipo.id}` },
        },
        tx,
      );

      for (const entry of entries) {
        await tx.allotmentCheck.updateMany({
          where: {
            savedPanId: entry.savedPanId,
            ipoId: ipo.id,
            hasApplied: true,
          },
          data: {
            notifiedOutcome: entry.status,
            notifiedAt: now,
          },
        });
      }

      if (!record) return null;

      return {
        id: record.id,
        userId,
        title: content.title,
        body: content.body,
        ipoName: ipo.name,
        ipoId: ipo.id,
      };
    });
  }
}
