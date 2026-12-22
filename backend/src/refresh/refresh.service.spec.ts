import { RefreshService } from './refresh.service';
import { PanService } from '../pan/pan.service';

const flush = () => new Promise<void>(resolve => setImmediate(resolve));
const ipo = { id: 'ipo-1', name: 'Example', registrar: 'KFINTECH', isActive: true };
const result = { status: 'ALLOTTED', sharesAllotted: 10, source: 'TEST', message: 'Shares allotted' };

// Transaction queue models the per-user PostgreSQL row lock. No registrar call
// occurs while this lock is held, so PAN deletion can race an open request.
function fixture(initialPans = [{ id: 'pan-old', userId: 'user', label: 'Self', encryptedPan: 'ABCDE1234F', panMasked: 'ABCDE****F' }]) {
  const savedPans: any[] = initialPans.map(p => ({ ...p }));
  let checks: any[] = savedPans.map(p => ({
    savedPanId: p.id,
    ipoId: ipo.id,
    ipo,
    hasApplied: true,
    status: 'PENDING',
  }));
  let queue = Promise.resolve();
  const jobs: any[] = [], history: any[] = [];
  const matches = (job: any, where: any) => (!where.id || job.id === where.id) &&
    (!where.userId || job.userId === where.userId) &&
    (!where.status || (typeof where.status === 'string' ? job.status === where.status : where.status.in.includes(job.status))) &&
    (!where.heartbeatAt?.lt || job.heartbeatAt < where.heartbeatAt.lt) &&
    (!where.heartbeatAt?.gte || job.heartbeatAt >= where.heartbeatAt.gte);

  const matchSavedPan = (p: any, where: any = {}) =>
    (!where.id || (typeof where.id === 'string' ? p.id === where.id : where.id.in.includes(p.id))) &&
    (!where.userId || p.userId === where.userId) &&
    (!where.panFingerprint || p.panFingerprint === where.panFingerprint);

  const matchCheck = (c: any, where: any = {}) =>
    (!where.savedPanId || (typeof where.savedPanId === 'string' ? c.savedPanId === where.savedPanId : where.savedPanId.in.includes(c.savedPanId))) &&
    (!where.ipoId || c.ipoId === where.ipoId) &&
    (where.hasApplied === undefined || c.hasApplied === where.hasApplied) &&
    (!where.status || (typeof where.status === 'string' ? c.status === where.status : c.status !== where.status.not));

  const db: any = {
    $queryRaw: jest.fn(async () => []),
    $transaction: jest.fn(fn => {
      const run = queue.then(() => fn(db));
      queue = run.then(() => undefined, () => undefined);
      return run;
    }),
    savedPan: {
      findMany: jest.fn(async ({ where } = {}) => savedPans.filter(p => matchSavedPan(p, where))),
      findFirst: jest.fn(async ({ where } = {}) => savedPans.find(p => matchSavedPan(p, where)) ?? null),
      delete: jest.fn(async ({ where }) => {
        const idx = savedPans.findIndex(p => p.id === where.id);
        if (idx >= 0) savedPans.splice(idx, 1);
        checks = checks.filter(c => c.savedPanId !== where.id);
        for (let i = history.length - 1; i >= 0; i--) {
          if (history[i].savedPanId === where.id) history.splice(i, 1);
        }
      }),
      create: jest.fn(async ({ data }) => {
        const p = { id: `pan-${savedPans.length + 1}`, ...data };
        savedPans.push(p);
        return p;
      }),
    },
    refreshJob: {
      findFirst: jest.fn(async ({ where }) => jobs.find(j => matches(j, where)) ?? null),
      create: jest.fn(async ({ data }) => { const j = { id: `job-${jobs.length}`, ...data }; jobs.push(j); return j; }),
      updateMany: jest.fn(async ({ where, data }) => {
        const targets = jobs.filter(j => matches(j, where));
        targets.forEach(j => Object.assign(j, data)); return { count: targets.length };
      }),
    },
    allotmentCheck: {
      findMany: jest.fn(async ({ where } = {}) => checks.filter(c => matchCheck(c, where))),
      findUnique: jest.fn(async ({ where }) => {
        const key = where.savedPanId_ipoId;
        return checks.find(c => c.savedPanId === key.savedPanId && c.ipoId === key.ipoId) ?? null;
      }),
      updateMany: jest.fn(async ({ where, data }) => {
        const targets = checks.filter(c => matchCheck(c, where));
        targets.forEach(c => Object.assign(c, data));
        return { count: targets.length };
      }),
    },
    allotmentHistory: { create: jest.fn(async ({ data }) => { history.push(data); }) },
  };
  const encryption: any = { sanitizePan: x => x, encryptPan: x => x, decryptPan: x => x, maskPan: () => 'masked', generateHmacFingerprint: x => x };
  const pan = new PanService(db, encryption);
  const peek: any = { checkAllotment: jest.fn(async () => result) };
  const service = new RefreshService(db, pan, peek);
  return {
    db, pan, peek, service, jobs, history,
    getCheck: (panId = 'pan-old') => checks.find(c => c.savedPanId === panId) ?? null,
    getChecks: () => checks,
  };
}

describe('refresh admission and recovery (Multi-PAN)', () => {
  it('deduplicates two concurrent requests, even from separate service instances', async () => {
    const f = fixture();
    const second = new RefreshService(f.db, f.pan, f.peek);
    const [a, b] = await Promise.all([f.service.triggerRefresh('user', true), second.triggerRefresh('user', true)]);
    expect(a.jobId).toBe(b.jobId);
    expect(b.isDuplicate).toBe(true);
    expect(f.jobs).toHaveLength(1);
    expect(f.db.$queryRaw).toHaveBeenCalled();
    await flush();
    expect(f.peek.checkAllotment).toHaveBeenCalledTimes(1);
    expect(f.jobs[0].status).toBe('COMPLETED');
  });

  it('refreshes multiple PANs in a single job and records independent outcomes', async () => {
    const f = fixture([
      { id: 'pan-1', userId: 'user', label: 'Self', encryptedPan: 'ABCDE1234F', panMasked: 'ABCDE****F' },
      { id: 'pan-2', userId: 'user', label: 'Mom', encryptedPan: 'XYZPA5678Q', panMasked: 'XYZPA****Q' },
    ]);
    f.peek.checkAllotment.mockImplementation(async (rawPan: string) => {
      if (rawPan === 'ABCDE1234F') {
        return { status: 'ALLOTTED', sharesAllotted: 14, source: 'TEST', message: 'Allotted 14' };
      }
      return { status: 'NOT_ALLOTTED', sharesAllotted: 0, source: 'TEST', message: 'Not allotted' };
    });

    const response = await f.service.triggerRefresh('user', true);
    expect(response.totalIpos).toBe(2);
    await flush();

    expect(f.peek.checkAllotment).toHaveBeenCalledTimes(2);
    expect(f.getCheck('pan-1').status).toBe('ALLOTTED');
    expect(f.getCheck('pan-1').allottedQuantity).toBe(14);
    expect(f.getCheck('pan-2').status).toBe('NOT_ALLOTTED');
    expect(f.getCheck('pan-2').allottedQuantity).toBe(0);
    expect(f.history).toHaveLength(2);
    expect(f.jobs[0].status).toBe('COMPLETED');
    expect(f.jobs[0].allottedCount).toBe(1);
    expect(f.jobs[0].notAllottedCount).toBe(1);
  });

  it('can refresh a specific PAN via panId without scanning other PANs', async () => {
    const f = fixture([
      { id: 'pan-1', userId: 'user', label: 'Self', encryptedPan: 'ABCDE1234F', panMasked: 'ABCDE****F' },
      { id: 'pan-2', userId: 'user', label: 'Mom', encryptedPan: 'XYZPA5678Q', panMasked: 'XYZPA****Q' },
    ]);

    const response = await f.service.triggerRefresh('user', true, 'pan-2');
    expect(response.totalIpos).toBe(1);
    await flush();

    expect(f.peek.checkAllotment).toHaveBeenCalledTimes(1);
    expect(f.peek.checkAllotment).toHaveBeenCalledWith('XYZPA5678Q', 'Example', 'KFINTECH', undefined);
    expect(f.getCheck('pan-1').status).toBe('PENDING');
    expect(f.getCheck('pan-2').status).toBe('ALLOTTED');
  });

  it('discards an old-PAN result after delete during lookup', async () => {
    const f = fixture();
    let release!: (value: any) => void;
    f.peek.checkAllotment.mockImplementation(() => new Promise(r => { release = r; }));
    await f.service.triggerRefresh('user', true);
    await flush();
    await f.pan.deleteSavedPan('user', 'pan-old');
    release(result);
    await flush();
    expect(f.getCheck('pan-old')).toBeNull();
    expect(f.history).toHaveLength(0);
    expect(f.jobs[0].status).toBe('FAILED');
  });

  it('marks a progress-write failure FAILED and allows a new refresh', async () => {
    const f = fixture();
    const update = f.db.refreshJob.updateMany.getMockImplementation();
    f.db.refreshJob.updateMany.mockImplementation(async args => {
      if ('processedIpos' in args.data) throw new Error('database interrupted');
      return update(args);
    });
    await f.service.triggerRefresh('user', true);
    await flush();
    expect(f.jobs[0].status).toBe('FAILED');
    f.db.refreshJob.updateMany.mockImplementation(update);
    const next = await f.service.triggerRefresh('user', true);
    expect(next.jobId).not.toBe(f.jobs[0].id);
    await flush();
  });

  it('expires a crashed worker and rejects its delayed result after recovery', async () => {
    const f = fixture();
    let release!: (value: any) => void;
    f.peek.checkAllotment.mockImplementationOnce(() => new Promise(r => { release = r; }));
    await f.service.triggerRefresh('user', true);
    await flush();
    f.jobs[0].heartbeatAt = new Date(Date.now() - 121_000);
    const progress = await f.service.getJobProgress(f.jobs[0].id, 'user');
    expect(progress.status).toBe('FAILED');
    const next = await f.service.triggerRefresh('user', true);
    expect(next.jobId).not.toBe(f.jobs[0].id);
    release({ ...result, sharesAllotted: 999 });
    await flush();
    expect(f.getCheck().allottedQuantity).toBe(10);
    expect(f.history).toHaveLength(1);
  });

  it('keeps confirmed allotments when another result arrives late', async () => {
    const f = fixture();
    let release!: (value: any) => void;
    f.peek.checkAllotment.mockImplementation(() => new Promise(r => { release = r; }));
    await f.service.triggerRefresh('user', true);
    await flush();
    Object.assign(f.getCheck(), { status: 'ALLOTTED', allottedQuantity: 20 });
    release({ ...result, status: 'LOOKUP_FAILED', sharesAllotted: null });
    await flush();
    expect(f.getCheck().status).toBe('ALLOTTED');
    expect(f.getCheck().allottedQuantity).toBe(20);
    expect(f.history).toHaveLength(0);
  });

  it('respects cooldown for settled checks', async () => {
    const f = fixture();
    f.getCheck().status = 'NOT_ALLOTTED';
    f.jobs.push({ id: 'recent', userId: 'user', status: 'COMPLETED', completedAt: new Date() });
    const response = await f.service.triggerRefresh('user');
    expect(response.jobId).toBe('recent');
    expect(response.cooldownRemainingSeconds).toBeGreaterThan(0);
  });

  it('respects cooldown for NOT_PUBLISHED_YET pending checks when not forced', async () => {
    const f = fixture();
    Object.assign(f.getCheck(), { status: 'PENDING', errorCode: 'NOT_PUBLISHED_YET' });
    f.jobs.push({ id: 'recent', userId: 'user', status: 'COMPLETED', completedAt: new Date() });
    const response = await f.service.triggerRefresh('user');
    expect(response.jobId).toBe('recent');
    expect(response.cooldownRemainingSeconds).toBeGreaterThan(0);
  });

  it('skips open or pre-allotment IPOs and heals prior LOOKUP_FAILED back to PENDING', async () => {
    const f = fixture();
    const futureOpen = new Date(Date.now() - 3600_000);
    const futureClose = new Date(Date.now() + 24 * 3600_000);
    Object.assign(f.getCheck(), {
      status: 'LOOKUP_FAILED',
      errorCode: 'MISSING_CLIENT_ID',
      ipo: { ...ipo, openDate: futureOpen, closeDate: futureClose },
    });

    const response = await f.service.triggerRefresh('user', true);
    expect(response.totalIpos).toBe(0);
    expect(response.status).toBe('COMPLETED');
    expect(response.message).toContain("Allotment isn't open yet");
    expect(f.peek.checkAllotment).not.toHaveBeenCalled();
    expect(f.getCheck().status).toBe('PENDING');
    expect(f.getCheck().errorCode).toBe('BIDDING_OPEN');
    expect(f.history).toHaveLength(1);
    expect(f.history[0].source).toBe('ALLOTMENT_NOT_DUE');
  });

  it('syncs registrar catalogues and reloads IPO externalId before checking missing IDs', async () => {
    const f = fixture();
    const updatedIpo = { ...ipo, externalId: '77777' };
    f.db.iPO = { findMany: jest.fn(async () => [updatedIpo]) };
    const ipoService: any = { syncDynamicCataloguesIfDue: jest.fn(async () => undefined) };
    const service = new RefreshService(f.db, f.pan, f.peek, ipoService);

    await service.triggerRefresh('user', true);
    await flush();

    expect(ipoService.syncDynamicCataloguesIfDue).toHaveBeenCalledTimes(1);
    expect(f.db.iPO.findMany).toHaveBeenCalledWith({ where: { id: { in: ['ipo-1'] } } });
    expect(f.peek.checkAllotment).toHaveBeenCalledWith('ABCDE1234F', 'Example', 'KFINTECH', '77777');
  });

  it('continues checking even if registrar catalogue sync fails', async () => {
    const f = fixture();
    const ipoService: any = { syncDynamicCataloguesIfDue: jest.fn(async () => { throw new Error('network down'); }) };
    const service = new RefreshService(f.db, f.pan, f.peek, ipoService);

    await service.triggerRefresh('user', true);
    await flush();

    expect(ipoService.syncDynamicCataloguesIfDue).toHaveBeenCalledTimes(1);
    expect(f.peek.checkAllotment).toHaveBeenCalledTimes(1);
    expect(f.jobs[0].status).toBe('COMPLETED');
  });

  it('defers check inside executeRefreshJob if catalogue sync updates allotmentDate into the future', async () => {
    const f = fixture();
    const futureAllotment = new Date(Date.now() + 2 * 24 * 3600_000);
    const updatedIpo = {
      ...ipo,
      openDate: new Date(Date.now() - 4 * 24 * 3600_000),
      closeDate: new Date(Date.now() - 2 * 24 * 3600_000),
      allotmentDate: futureAllotment,
    };
    f.db.iPO = { findMany: jest.fn(async () => [updatedIpo]) };
    const ipoService: any = { syncDynamicCataloguesIfDue: jest.fn(async () => undefined) };
    const service = new RefreshService(f.db, f.pan, f.peek, ipoService);

    await service.triggerRefresh('user', true);
    await flush();

    expect(f.peek.checkAllotment).not.toHaveBeenCalled();
    expect(f.getCheck().status).toBe('PENDING');
    expect(f.getCheck().errorCode).toBe('AWAITING_ALLOTMENT_DATE');
    expect(f.history).toHaveLength(1);
    expect(f.history[0].source).toBe('ALLOTMENT_NOT_DUE');
    expect(f.jobs[0].pendingCount).toBe(1);
    expect(f.jobs[0].status).toBe('COMPLETED');
  });

  it('notifies immediately on conclusive ZERO_SHARES_ALLOTTED during manual refresh', async () => {
    const f = fixture();
    const notificationService: any = {
      markManualAllottedNotified: jest.fn(async () => null),
      markManualNotAllottedNotified: jest.fn(async () => ({
        id: 'n-1',
        title: 'Example — Not Allotted',
        body: 'Self: No shares allotted.',
        ipoName: 'Example',
      })),
      deliverNotification: jest.fn(async () => ({ pushStatus: 'SENT', emailStatus: 'SKIPPED' })),
    };
    f.peek.checkAllotment.mockResolvedValue({
      status: 'NOT_ALLOTTED',
      sharesAllotted: 0,
      source: 'PEEK_MUFG_INTIME',
      errorCode: 'ZERO_SHARES_ALLOTTED',
      message: 'Applied, but no shares were allotted.',
    });
    const service = new RefreshService(f.db, f.pan, f.peek, undefined, notificationService);

    await service.triggerRefresh('user', true);
    await flush();

    expect(notificationService.markManualNotAllottedNotified).toHaveBeenCalledTimes(1);
    expect(notificationService.deliverNotification).toHaveBeenCalledWith(
      'n-1',
      expect.objectContaining({
        userId: 'user',
        title: 'Example — Not Allotted',
      }),
    );
  });

  it('does not notify immediately on NO_RECORD_FOUND during manual refresh', async () => {
    const f = fixture();
    const notificationService: any = {
      markManualAllottedNotified: jest.fn(async () => null),
      markManualNotAllottedNotified: jest.fn(async () => null),
      deliverNotification: jest.fn(async () => ({ pushStatus: 'SENT', emailStatus: 'SKIPPED' })),
    };
    f.peek.checkAllotment.mockResolvedValue({
      status: 'NOT_ALLOTTED',
      sharesAllotted: 0,
      source: 'PEEK_MUFG_INTIME',
      errorCode: 'NO_RECORD_FOUND',
      message: 'No application was found.',
    });
    const service = new RefreshService(f.db, f.pan, f.peek, undefined, notificationService);

    await service.triggerRefresh('user', true);
    await flush();

    expect(notificationService.markManualNotAllottedNotified).not.toHaveBeenCalled();
    expect(notificationService.deliverNotification).not.toHaveBeenCalled();
  });

  it('skips conclusive ZERO_SHARES_ALLOTTED on app-open refresh (force=false) and still allows force=true', async () => {
    const f = fixture();
    Object.assign(f.getCheck(), {
      status: 'NOT_ALLOTTED',
      latestAttemptStatus: 'NOT_ALLOTTED',
      errorCode: 'ZERO_SHARES_ALLOTTED',
      allottedQuantity: 0,
    });
    f.peek.checkAllotment.mockResolvedValue({
      status: 'NOT_ALLOTTED',
      sharesAllotted: 0,
      source: 'PEEK_MUFG_INTIME',
      errorCode: 'ZERO_SHARES_ALLOTTED',
      message: 'Applied, but no shares were allotted.',
    });

    const autoRes = await f.service.triggerRefresh('user', false);
    expect(autoRes.totalIpos).toBe(0);
    expect(autoRes.status).toBe('COMPLETED');
    await flush();
    expect(f.peek.checkAllotment).not.toHaveBeenCalled();

    const manualRes = await f.service.triggerRefresh('user', true);
    expect(manualRes.totalIpos).toBe(1);
    await flush();
    expect(f.peek.checkAllotment).toHaveBeenCalledTimes(1);
    // Unchanged result updates checkedAt without appending a duplicate history row.
    expect(f.history).toHaveLength(0);
  });
});
