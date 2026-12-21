import { Injectable, Logger, BadRequestException, NotFoundException, OnModuleInit } from '@nestjs/common';
import { AllotmentStatus, JobStatus, IPO } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PanService } from '../pan/pan.service';
import { PeekService, RegistrarCheckResult } from '../peek/peek.service';
import { lockUser } from '../common/user-lock';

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

      const activeChecks = checks.filter((c) => c.ipo.isActive && panMap.has(c.savedPanId));
      const tasks: RefreshCheckTask[] = activeChecks.map((c) => ({
        savedPanId: c.savedPanId,
        rawPan: panMap.get(c.savedPanId)!.rawPan,
        ipo: c.ipo,
      }));
      const unresolved = activeChecks.some((c) => c.status === 'PENDING' || c.status === 'LOOKUP_FAILED');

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
      return {
        jobId: job.id, status: job.status, totalIpos: tasks.length,
        message: tasks.length
          ? 'Allotment refresh started in background.'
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
  ) {
    return this.prisma.$transaction(async (tx) => {
      await lockUser(tx, userId);
      // Fence expired/cancelled workers before they can write any results.
      const active = await tx.refreshJob.updateMany({
        where: { id: jobId, status: JobStatus.IN_PROGRESS, heartbeatAt: { gte: new Date(Date.now() - LEASE_MS) } },
        data: { heartbeatAt: new Date() },
      });
      if (!active.count) return false;
      const pan = await tx.savedPan.findFirst({
        where: { id: savedPanId, userId },
        select: { id: true },
      });
      if (!pan) return false;
      const changed = await tx.allotmentCheck.updateMany({
        where: { savedPanId, ipoId, hasApplied: true, status: { not: AllotmentStatus.ALLOTTED } },
        data: {
          status: result.status, allottedQuantity: result.sharesAllotted,
          latestAttemptStatus: result.status, source: result.source, checkedAt: new Date(),
          errorCode: result.errorCode ?? null, diagnosticMessage: result.message,
        },
      });
      if (!changed.count) return false;
      await tx.allotmentHistory.create({ data: {
        savedPanId, ipoId, status: result.status, allottedQuantity: result.sharesAllotted,
        source: result.source, errorCode: result.errorCode ?? null, diagnosticMessage: result.message,
      } });
      return true;
    });
  }

  private async executeRefreshJob(jobId: string, userId: string, tasks: RefreshCheckTask[]) {
    try {
      const claimed = await this.prisma.refreshJob.updateMany({
        where: { id: jobId, status: JobStatus.QUEUED, heartbeatAt: { gte: new Date(Date.now() - LEASE_MS) } },
        data: { status: JobStatus.IN_PROGRESS, heartbeatAt: new Date() },
      });
      if (!claimed.count) return;
      let processedIpos = 0, allottedCount = 0, notAllottedCount = 0, pendingCount = 0, failedCount = 0;
      for (let i = 0; i < tasks.length; i += 3) {
        await Promise.all(tasks.slice(i, i + 3).map(async ({ savedPanId, rawPan, ipo }) => {
          try {
            const check = await this.prisma.allotmentCheck.findUnique({
              where: { savedPanId_ipoId: { savedPanId, ipoId: ipo.id } },
            });
            if (!check?.hasApplied) return;
            if (check.status === AllotmentStatus.ALLOTTED) { allottedCount++; return; }
            const result = await this.peekService.checkAllotment(rawPan, ipo.name, ipo.registrar, ipo.externalId ?? undefined);
            if (!await this.persistResult(jobId, userId, savedPanId, ipo.id, result)) return;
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
