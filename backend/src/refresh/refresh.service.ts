import { Injectable, Logger, BadRequestException, NotFoundException, OnModuleInit, Optional } from '@nestjs/common';
import { AllotmentStatus, JobStatus, IPO } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PanService } from '../pan/pan.service';
import { PeekService, RegistrarCheckResult } from '../peek/peek.service';
import { IpoService } from '../ipo/ipo.service';
import { allotmentReadiness } from '../ipo/ipo-lifecycle';
import { lockUser } from '../common/user-lock';
import { NotificationService } from '../notifications/notification.service';

const ACTIVE = [JobStatus.QUEUED, JobStatus.IN_PROGRESS];
const LEASE_MS = 2 * 60_000;

interface RefreshCheckTask {
  savedPanId: string;
  rawPan: string;
  ipo: IPO;
}

@Injectable()
export class RefreshService implements OnModuleInit {
  private readonly logger = new Logger(RefreshService.name);
  private readonly COOLDOWN_MS = 5 * 60_000;

  constructor(
    private readonly prisma: PrismaService,
    private readonly panService: PanService,
    private readonly peekService: PeekService,
    @Optional() private readonly ipoService?: IpoService,
    @Optional() private readonly notificationService?: NotificationService,
  ) {}

  async onModuleInit() {
    // Only expire abandoned leases, so another backend's active work survives.
    try { await this.expireJobs(); }
    catch { this.logger.warn('Refresh recovery deferred until the database is available'); }
  }

  private expireJobs(userId?: string) {
    return this.prisma.refreshJob.updateMany({
      where: { userId, status: { in: ACTIVE }, heartbeatAt: { lt: new Date(Date.now() - LEASE_MS) } },
      data: { status: JobStatus.FAILED, completedAt: new Date(), errorSummary: 'Refresh interrupted or timed out. Please retry.' },
    });
  }

  async triggerRefresh(userId: string, force = false, panId?: string) {
    await this.expireJobs(userId);
    let work: { jobId: string; tasks: RefreshCheckTask[] } | undefined;
    const response = await this.prisma.$transaction(async (tx) => {
      await lockUser(tx, userId);
      const pans = await this.panService.getDecryptedPansForInternalJob(
        userId,
        panId ? [panId] : undefined,
        tx,
      );
      if (panId && pans.length === 0) {
        throw new NotFoundException('PAN card not found on your account');
      }
      if (pans.length === 0) {
        throw new BadRequestException('Please add a PAN card before running an allotment refresh');
      }

      const existing = await tx.refreshJob.findFirst({
        where: { userId, status: { in: ACTIVE } }, orderBy: { startedAt: 'desc' },
      });
      if (existing) return {
        jobId: existing.id, status: existing.status, totalIpos: existing.totalIpos,
        message: 'A refresh job is already in progress.', isDuplicate: true,
      };

      const panMap = new Map(pans.map((p) => [p.id, p]));
      const checks = await tx.allotmentCheck.findMany({
        where: {
          savedPanId: { in: pans.map((p) => p.id) },
          hasApplied: true,
          status: { not: AllotmentStatus.ALLOTTED },
        },
        include: { ipo: true },
      });

      const activeChecks = checks.filter(
        (c) =>
          c.ipo.isActive &&
          panMap.has(c.savedPanId) &&
          // Skip conclusive zero-share NOT_ALLOTTED checks on automatic app-open refreshes;
          // explicit manual refreshes (force=true) and empty NO_RECORD_FOUND checks can still re-check.
          (force ||
            !(c.status === AllotmentStatus.NOT_ALLOTTED && c.errorCode === 'ZERO_SHARES_ALLOTTED')),
      );
      const now = new Date();
      const eligibleChecks: typeof activeChecks = [];
      const deferredChecks: { check: (typeof activeChecks)[number]; reason: string; message: string }[] = [];

      for (const check of activeChecks) {
        const readiness = allotmentReadiness(check.ipo, now);
        if ('reason' in readiness) {
          deferredChecks.push({ check, reason: readiness.reason, message: readiness.message });
        } else {
          eligibleChecks.push(check);
        }
      }

      for (const { check, reason, message } of deferredChecks) {
        const statusChanged = check.status !== AllotmentStatus.PENDING;
        if (statusChanged || check.errorCode !== reason || check.diagnosticMessage !== message) {
          const updated = await tx.allotmentCheck.updateMany({
            where: {
              savedPanId: check.savedPanId,
              ipoId: check.ipoId,
              hasApplied: true,
              status: { not: AllotmentStatus.ALLOTTED },
            },
            data: {
              status: AllotmentStatus.PENDING,
              allottedQuantity: null,
              latestAttemptStatus: AllotmentStatus.PENDING,
              errorCode: reason,
              diagnosticMessage: message,
            },
          });
          if (updated.count && statusChanged) {
            await tx.allotmentHistory.create({
              data: {
                savedPanId: check.savedPanId,
                ipoId: check.ipoId,
                status: AllotmentStatus.PENDING,
                allottedQuantity: null,
                source: 'ALLOTMENT_NOT_DUE',
                errorCode: reason,
                diagnosticMessage: message,
              },
            });
          }
        }
      }

      const tasks: RefreshCheckTask[] = eligibleChecks.map((c) => ({
        savedPanId: c.savedPanId,
        rawPan: panMap.get(c.savedPanId)!.rawPan,
        ipo: c.ipo,
      }));
      const unresolved = eligibleChecks.some(
        (c) =>
          c.status === AllotmentStatus.LOOKUP_FAILED ||
          (c.status === AllotmentStatus.PENDING && c.errorCode !== 'NOT_PUBLISHED_YET'),
      );

      if (!force && !unresolved) {
        const last = await tx.refreshJob.findFirst({
          where: { userId, status: JobStatus.COMPLETED }, orderBy: { completedAt: 'desc' },
        });
        const remaining = last?.completedAt ? this.COOLDOWN_MS - (Date.now() - last.completedAt.getTime()) : 0;
        if (remaining > 0) return {
          jobId: last!.id, status: JobStatus.COMPLETED,
          message: 'Recent refresh completed.', cooldownRemainingSeconds: Math.ceil(remaining / 1000),
        };
      }

      const job = await tx.refreshJob.create({ data: {
        userId, status: tasks.length ? JobStatus.QUEUED : JobStatus.COMPLETED,
        totalIpos: tasks.length, heartbeatAt: new Date(),
        completedAt: tasks.length ? null : new Date(),
      } });
      if (tasks.length) work = { jobId: job.id, tasks };
      const deferredCount = deferredChecks.length;
      return {
        jobId: job.id, status: job.status, totalIpos: tasks.length,
        message: tasks.length
          ? 'Allotment refresh started in background.'
          : deferredCount > 0
            ? `Allotment isn't open yet for ${deferredCount} applied check${deferredCount === 1 ? '' : 's'}. Results will be checked on or after the allotment date.`
            : 'All applied IPOs are up to date. No pending scans needed.',
      };
    });
    // Never dispatch work until the admission transaction has committed.
    if (work) {
      const { jobId, tasks } = work;
      setImmediate(() => { void this.executeRefreshJob(jobId, userId, tasks); });
    }
    return response;
  }

  async getJobProgress(jobId: string, userId: string) {
    await this.expireJobs(userId);
    const job = await this.prisma.refreshJob.findFirst({ where: { id: jobId, userId } });
    if (!job) throw new NotFoundException('Refresh job not found');
    return job;
  }

  private async persistResult(
    jobId: string,
    userId: string,
    savedPanId: string,
    ipoId: string,
    result: RegistrarCheckResult,
  ): Promise<{ persisted: boolean; notification?: { id: string; title: string; body: string; ipoName: string } }> {
    return this.prisma.$transaction(async (tx) => {
      await lockUser(tx, userId);
      // Fence expired/cancelled workers before they can write any results.
      const active = await tx.refreshJob.updateMany({
        where: { id: jobId, status: JobStatus.IN_PROGRESS, heartbeatAt: { gte: new Date(Date.now() - LEASE_MS) } },
        data: { heartbeatAt: new Date() },
      });
      if (!active.count) return { persisted: false };
      const pan = await tx.savedPan.findFirst({
        where: { id: savedPanId, userId },
        select: { id: true },
      });
      if (!pan) return { persisted: false };
      const existing = await tx.allotmentCheck.findUnique({
        where: { savedPanId_ipoId: { savedPanId, ipoId } },
        select: { status: true, latestAttemptStatus: true, errorCode: true, allottedQuantity: true },
      });
      const prevStatus = existing?.status;
      const prevAttemptStatus = existing?.latestAttemptStatus;
      const prevErrorCode = existing?.errorCode ?? null;
      const prevAllottedQty = existing?.allottedQuantity ?? null;
      const changed = await tx.allotmentCheck.updateMany({
        where: { savedPanId, ipoId, hasApplied: true, status: { not: AllotmentStatus.ALLOTTED } },
        data: {
          status: result.status, allottedQuantity: result.sharesAllotted,
          latestAttemptStatus: result.status, source: result.source,
          ...(result.source !== 'ALLOTMENT_NOT_DUE' ? { checkedAt: new Date() } : {}),
          errorCode: result.errorCode ?? null, diagnosticMessage: result.message,
        },
      });
      if (!changed.count) return { persisted: false };
      const outcomeChanged =
        !existing ||
        prevStatus !== result.status ||
        prevAttemptStatus !== result.status ||
        prevErrorCode !== (result.errorCode ?? null) ||
        prevAllottedQty !== (result.sharesAllotted ?? null);
      if (outcomeChanged) {
        await tx.allotmentHistory.create({ data: {
          savedPanId, ipoId, status: result.status, allottedQuantity: result.sharesAllotted,
          source: result.source, errorCode: result.errorCode ?? null, diagnosticMessage: result.message,
        } });
      }
      let notification: { id: string; title: string; body: string; ipoName: string } | undefined;
      if (this.notificationService) {
        if (result.status === AllotmentStatus.ALLOTTED) {
          notification = (await this.notificationService.markManualAllottedNotified(
            userId, ipoId, savedPanId, result.sharesAllotted, tx,
          )) ?? undefined;
        } else if (
          result.status === AllotmentStatus.NOT_ALLOTTED &&
          result.errorCode === 'ZERO_SHARES_ALLOTTED' &&
          typeof this.notificationService.markManualNotAllottedNotified === 'function'
        ) {
          notification = (await this.notificationService.markManualNotAllottedNotified(
            userId, ipoId, savedPanId, tx,
          )) ?? undefined;
        }
      }
      return { persisted: true, notification };
    });
  }

  private async executeRefreshJob(jobId: string, userId: string, tasks: RefreshCheckTask[]) {
    try {
      const claimed = await this.prisma.refreshJob.updateMany({
        where: { id: jobId, status: JobStatus.QUEUED, heartbeatAt: { gte: new Date(Date.now() - LEASE_MS) } },
        data: { status: JobStatus.IN_PROGRESS, heartbeatAt: new Date() },
      });
      if (!claimed.count) return;
      const missingIds = [...new Set(
        tasks
          .filter(({ ipo }) => !ipo.registrar || ipo.registrar === 'UNKNOWN' || !ipo.externalId || !/^\d+$/.test(ipo.externalId))
          .map(({ ipo }) => ipo.id),
      )];
      let resolvedTasks = tasks;
      if (missingIds.length > 0 && this.ipoService) {
        try {
          await this.ipoService.syncDynamicCataloguesIfDue();
          const refreshedIpos = await this.prisma.iPO.findMany({ where: { id: { in: missingIds } } });
          const ipoById = new Map(refreshedIpos.map((item) => [item.id, item]));
          resolvedTasks = tasks.map((task) => ({
            ...task,
            ipo: ipoById.get(task.ipo.id) ?? task.ipo,
          }));
        } catch (err: any) {
          this.logger.warn(`Registrar catalogue sync before refresh failed: ${err?.message ?? 'unknown error'}`);
        }
      }
      let processedIpos = 0, allottedCount = 0, notAllottedCount = 0, pendingCount = 0, failedCount = 0;
      for (let i = 0; i < resolvedTasks.length; i += 3) {
        await Promise.all(resolvedTasks.slice(i, i + 3).map(async ({ savedPanId, rawPan, ipo }) => {
          try {
            const check = await this.prisma.allotmentCheck.findUnique({
              where: { savedPanId_ipoId: { savedPanId, ipoId: ipo.id } },
            });
            if (!check?.hasApplied) return;
            if (check.status === AllotmentStatus.ALLOTTED) { allottedCount++; return; }
            const readiness = allotmentReadiness(ipo, new Date());
            if ('reason' in readiness) {
              if (
                check.status !== AllotmentStatus.PENDING ||
                check.errorCode !== readiness.reason ||
                check.diagnosticMessage !== readiness.message
              ) {
                const outcome = await this.persistResult(jobId, userId, savedPanId, ipo.id, {
                  status: AllotmentStatus.PENDING,
                  sharesAllotted: null,
                  source: 'ALLOTMENT_NOT_DUE',
                  errorCode: readiness.reason,
                  message: readiness.message,
                });
                if (!outcome.persisted) return;
              }
              pendingCount++;
              return;
            }
            const result = await this.peekService.checkAllotment(rawPan, ipo.name, ipo.registrar, ipo.externalId ?? undefined);
            const outcome = await this.persistResult(jobId, userId, savedPanId, ipo.id, result);
            if (!outcome.persisted) return;
            if (outcome.notification && this.notificationService) {
              void this.notificationService.deliverNotification(outcome.notification.id, {
                userId,
                title: outcome.notification.title,
                body: outcome.notification.body,
                ipoName: outcome.notification.ipoName,
                data: { ipoId: ipo.id, route: `/ipo/${ipo.id}` },
              }).catch((err: any) => {
                this.logger.warn(`Manual refresh notification delivery failed: ${err?.message ?? 'unknown error'}`);
              });
            }
            if (result.status === AllotmentStatus.ALLOTTED) allottedCount++;
            else if (result.status === AllotmentStatus.NOT_ALLOTTED) notAllottedCount++;
            else if (result.status === AllotmentStatus.PENDING) pendingCount++;
            else failedCount++;
          } catch {
            failedCount++;
          } finally { processedIpos++; }
        }));
        const progress = await this.prisma.refreshJob.updateMany({
          where: { id: jobId, status: JobStatus.IN_PROGRESS, heartbeatAt: { gte: new Date(Date.now() - LEASE_MS) } },
          data: { processedIpos, allottedCount, notAllottedCount, pendingCount, failedCount, heartbeatAt: new Date() },
        });
        if (!progress.count) return;
      }
      await this.prisma.refreshJob.updateMany({
        where: { id: jobId, status: JobStatus.IN_PROGRESS },
        data: { status: JobStatus.COMPLETED, completedAt: new Date() },
      });
    } catch {
      try {
        await this.prisma.refreshJob.updateMany({
          where: { id: jobId, status: { in: ACTIVE } },
          data: { status: JobStatus.FAILED, completedAt: new Date(), errorSummary: 'Refresh interrupted. Please retry.' },
        });
      } catch {
        // If the database is down, lease expiry makes the next request recoverable.
        this.logger.warn(`Refresh job ${jobId} will be recovered when its lease expires`);
      }
    }
  }
}
