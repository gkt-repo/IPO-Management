import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { AllotmentStatus, NotificationType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PanService } from '../pan/pan.service';
import { PeekService } from '../peek/peek.service';
import { IpoService } from '../ipo/ipo.service';
import { NotificationService } from './notification.service';
import {
  AllotmentWatcherService,
  shouldNotifyNotAllotted,
} from './allotment-watcher.service';
import {
  buildAllotmentNotificationContent,
  buildDedupeKey,
} from './notification.service';

describe('notification content & privacy', () => {
  it('formats single and multi-PAN copy using holder labels only', () => {
    const single = buildAllotmentNotificationContent('Acme Ltd', [
      { savedPanId: 'p1', displayLabel: 'Self', status: 'ALLOTTED', allottedQuantity: 15 },
    ]);
    expect(single.type).toBe(NotificationType.ALLOTMENT_ALLOTTED);
    expect(single.title).toBe('Acme Ltd — Allotted');
    expect(single.body).toBe('Self: 15 shares allotted.');

    const mixed = buildAllotmentNotificationContent('Acme Ltd', [
      { savedPanId: 'p1', displayLabel: 'Self', status: 'ALLOTTED', allottedQuantity: 15 },
      { savedPanId: 'p2', displayLabel: 'Mom', status: 'NOT_ALLOTTED', allottedQuantity: 0 },
      { savedPanId: 'p3', displayLabel: 'PAN #3', status: 'NOT_ALLOTTED', allottedQuantity: 0 },
    ]);
    expect(mixed.type).toBe(NotificationType.ALLOTMENT_MIXED);
    expect(mixed.title).toBe('Acme Ltd — 1 of 3 PANs Allotted');
    expect(mixed.body).toBe('Self: 15 shares • Mom: Not allotted • PAN #3: Not allotted');

    const correction = buildAllotmentNotificationContent('Acme Ltd', [
      { savedPanId: 'p1', displayLabel: 'Self', status: 'ALLOTTED', allottedQuantity: 15, isCorrection: true },
    ]);
    expect(correction.title).toBe('Acme Ltd — Allotment Updated');
    expect(correction.body).toContain('Good news!');

    const allNotAllotted = buildAllotmentNotificationContent('Acme Ltd', [
      { savedPanId: 'p1', displayLabel: 'Self', status: 'NOT_ALLOTTED', allottedQuantity: 0 },
      { savedPanId: 'p2', displayLabel: 'Mom', status: 'NOT_ALLOTTED', allottedQuantity: 0 },
    ]);
    expect(allNotAllotted.type).toBe(NotificationType.ALLOTMENT_NOT_ALLOTTED);
    expect(allNotAllotted.body).toBe('No shares allotted for Self, Mom.');
  });

  it('produces order-independent deterministic dedupe keys', () => {
    const k1 = buildDedupeKey('u1', 'i1', [
      { savedPanId: 'p1', displayLabel: 'Self', status: 'ALLOTTED', allottedQuantity: 15 },
      { savedPanId: 'p2', displayLabel: 'Mom', status: 'NOT_ALLOTTED', allottedQuantity: 0 },
    ]);
    const k2 = buildDedupeKey('u1', 'i1', [
      { savedPanId: 'p2', displayLabel: 'Mom', status: 'NOT_ALLOTTED', allottedQuantity: 0 },
      { savedPanId: 'p1', displayLabel: 'Self', status: 'ALLOTTED', allottedQuantity: 15 },
    ]);
    expect(k1).toBe(k2);
  });
});

describe('shouldNotifyNotAllotted false-positive guard', () => {
  const start = new Date('2026-10-29T11:30:00Z'); // 5:00 PM IST

  it('notifies immediately on explicit zero-share record', () => {
    expect(
      shouldNotifyNotAllotted({
        errorCode: 'ZERO_SHARES_ALLOTTED',
        consecutiveNotAllotted: 1,
        ipoHasConfirmedAllotment: false,
        listingPrice: null,
        watchStartAt: start,
        now: start,
      }),
    ).toBe(true);
  });

  it('notifies immediately when another PAN on the same IPO is already ALLOTTED', () => {
    expect(
      shouldNotifyNotAllotted({
        errorCode: 'NO_RECORD_FOUND',
        consecutiveNotAllotted: 1,
        ipoHasConfirmedAllotment: true,
        listingPrice: null,
        watchStartAt: start,
        now: start,
      }),
    ).toBe(true);
  });

  it('waits for 2 consecutive empty responses and >= 1h past start (6 PM IST)', () => {
    expect(
      shouldNotifyNotAllotted({
        errorCode: 'NO_RECORD_FOUND',
        consecutiveNotAllotted: 1,
        ipoHasConfirmedAllotment: false,
        listingPrice: null,
        watchStartAt: start,
        now: new Date('2026-10-29T13:00:00Z'),
      }),
    ).toBe(false);

    expect(
      shouldNotifyNotAllotted({
        errorCode: 'NO_RECORD_FOUND',
        consecutiveNotAllotted: 2,
        ipoHasConfirmedAllotment: false,
        listingPrice: null,
        watchStartAt: start,
        now: new Date('2026-10-29T12:29:59Z'),
      }),
    ).toBe(false);

    expect(
      shouldNotifyNotAllotted({
        errorCode: 'NO_RECORD_FOUND',
        consecutiveNotAllotted: 2,
        ipoHasConfirmedAllotment: false,
        listingPrice: null,
        watchStartAt: start,
        now: new Date('2026-10-29T12:30:00Z'),
      }),
    ).toBe(true);
  });
});

describe('AllotmentWatcherService', () => {
  function makeHarness(overrides?: { ipo?: any; checks?: any[]; pans?: any[]; peekResult?: any }) {
    const ipo = overrides?.ipo ?? {
      id: 'ipo-1',
      name: 'Acme Ltd',
      registrar: 'KFINTECH',
      externalId: '123456',
      isActive: true,
      openDate: new Date('2026-10-26'),
      closeDate: new Date('2026-10-28'),
      allotmentDate: new Date('2026-10-29'),
      listingDate: new Date('2026-11-02'),
      listingPrice: null,
      issueType: 'MAINBOARD',
    };
    const pans = overrides?.pans ?? [
      { id: 'pan-1', userId: 'u1', label: 'Self', rawPan: 'ABCDE1234F', maskedPan: 'ABCDE****F' },
      { id: 'pan-2', userId: 'u1', label: null, rawPan: 'FGHIJ5678K', maskedPan: 'FGHIJ****K' },
    ];
    const checks = overrides?.checks ?? [
      {
        savedPanId: 'pan-1',
        ipoId: ipo.id,
        hasApplied: true,
        status: AllotmentStatus.PENDING,
        allottedQuantity: null,
        latestAttemptStatus: AllotmentStatus.PENDING,
        errorCode: null,
        consecutiveNotAllotted: 0,
        lastAutoCheckedAt: null,
        notifiedOutcome: null,
        notifiedAt: null,
        savedPan: { id: 'pan-1', userId: 'u1' },
      },
      {
        savedPanId: 'pan-2',
        ipoId: ipo.id,
        hasApplied: true,
        status: AllotmentStatus.PENDING,
        allottedQuantity: null,
        latestAttemptStatus: AllotmentStatus.PENDING,
        errorCode: null,
        consecutiveNotAllotted: 0,
        lastAutoCheckedAt: null,
        notifiedOutcome: null,
        notifiedAt: null,
        savedPan: { id: 'pan-2', userId: 'u1' },
      },
    ];
    const notifications: any[] = [];
    const deliveries: any[] = [];
    const history: any[] = [];

    const tx: any = {
      $queryRaw: jest.fn(async () => [{ id: 'u1' }]),
      savedPan: {
        findFirst: jest.fn(async ({ where }: any) => pans.find((p) => p.id === where.id && p.userId === where.userId) ?? null),
        findMany: jest.fn(async ({ where }: any) => pans.filter((p) => p.userId === where.userId).map((p) => ({ id: p.id, label: p.label }))),
      },
      allotmentCheck: {
        findUnique: jest.fn(async ({ where }: any) => {
          const { savedPanId, ipoId } = where.savedPanId_ipoId;
          return checks.find((c) => c.savedPanId === savedPanId && c.ipoId === ipoId) ?? null;
        }),
        findMany: jest.fn(async ({ where }: any) =>
          checks.filter((c) => where.savedPanId.in.includes(c.savedPanId) && c.ipoId === where.ipoId && c.hasApplied),
        ),
        update: jest.fn(async ({ where, data }: any) => {
          const { savedPanId, ipoId } = where.savedPanId_ipoId;
          const target = checks.find((c) => c.savedPanId === savedPanId && c.ipoId === ipoId);
          if (target) Object.assign(target, data);
          return target;
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          let count = 0;
          for (const c of checks) {
            if (c.savedPanId === where.savedPanId && c.ipoId === where.ipoId && c.hasApplied === where.hasApplied) {
              Object.assign(c, data);
              count++;
            }
          }
          return { count };
        }),
      },
      allotmentHistory: {
        create: jest.fn(async ({ data }: any) => { history.push(data); return data; }),
      },
    };

    const prisma: any = {
      iPO: {
        findMany: jest.fn(async () => [ipo]),
      },
      allotmentCheck: {
        findMany: jest.fn(async () => checks.filter((c) => c.ipoId === ipo.id && c.hasApplied && c.notifiedOutcome == null)),
        count: jest.fn(async ({ where }: any) => checks.filter((c) => c.ipoId === where.ipoId && c.status === where.status).length),
      },
      $transaction: jest.fn(async (fn: any) => fn(tx)),
    };

    const panService: any = {
      getDecryptedPansForInternalJob: jest.fn(async (_userId: string, panIds: string[]) =>
        pans.filter((p) => panIds.includes(p.id)),
      ),
    };

    const peekService: any = {
      checkAllotment: jest.fn(
        overrides?.peekResult ??
          (async (rawPan: string) =>
            rawPan === 'ABCDE1234F'
              ? { status: AllotmentStatus.ALLOTTED, sharesAllotted: 15, message: 'Allotted', source: 'PEEK_KFINTECH' }
              : { status: AllotmentStatus.NOT_ALLOTTED, sharesAllotted: 0, message: 'None', source: 'PEEK_KFINTECH', errorCode: 'NO_RECORD_FOUND' }),
      ),
    };

    const notificationService: any = {
      createRecord: jest.fn(async (input: any) => {
        if (notifications.some((n) => n.dedupeKey === input.dedupeKey)) return null;
        const rec = { id: `n-${notifications.length + 1}`, ...input };
        notifications.push(rec);
        return { id: rec.id };
      }),
      deliverNotification: jest.fn(async (id: string, payload: any) => {
        deliveries.push({ id, ...payload });
        return { pushStatus: 'SENT', emailStatus: 'SKIPPED' };
      }),
    };

    const ipoService: any = {
      syncDynamicCataloguesIfDue: jest.fn(async () => undefined),
    };

    const watcher = new AllotmentWatcherService(prisma, panService, peekService, notificationService, ipoService);
    return { watcher, checks, notifications, deliveries, history, peekService, ipoService };
  }

  it('skips non-auto-checkable registrars (Bigshare) without calling PEEK', async () => {
    const h = makeHarness({
      ipo: {
        id: 'ipo-big',
        name: 'Bigshare IPO',
        registrar: 'BIGSHARE',
        externalId: '999',
        isActive: true,
        openDate: new Date('2026-10-26'),
        closeDate: new Date('2026-10-28'),
        allotmentDate: new Date('2026-10-29'),
        listingDate: new Date('2026-11-02'),
        listingPrice: null,
        issueType: 'MAINBOARD',
      },
    });
    await h.watcher.executeCycle(new Date('2026-10-29T12:00:00Z'));
    expect(h.peekService.checkAllotment).not.toHaveBeenCalled();
    expect(h.deliveries).toHaveLength(0);
  });

  it('runs discovery gate and sends zero PAN queries when externalId is not numeric', async () => {
    const h = makeHarness({
      ipo: {
        id: 'ipo-no-id',
        name: 'Unpublished IPO',
        registrar: 'KFINTECH',
        externalId: null,
        isActive: true,
        openDate: new Date('2026-10-26'),
        closeDate: new Date('2026-10-28'),
        allotmentDate: new Date('2026-10-29'),
        listingDate: new Date('2026-11-02'),
        listingPrice: null,
        issueType: 'MAINBOARD',
      },
    });
    await h.watcher.executeCycle(new Date('2026-10-29T12:00:00Z'));
    expect(h.ipoService.syncDynamicCataloguesIfDue).toHaveBeenCalledTimes(1);
    expect(h.peekService.checkAllotment).not.toHaveBeenCalled();
    expect(h.deliveries).toHaveLength(0);
  });

  it('groups multi-PAN outcomes into one privacy-safe notification and does not duplicate', async () => {
    const h = makeHarness();
    const now = new Date('2026-10-29T12:00:00Z'); // 5:30 PM IST
    await h.watcher.executeCycle(now);

    expect(h.deliveries).toHaveLength(1);
    expect(h.deliveries[0].title).toBe('Acme Ltd — 1 of 2 PANs Allotted');
    expect(h.deliveries[0].body).toBe('Self: 15 shares • PAN #2: Not allotted');
    expect(h.deliveries[0].body).not.toContain('ABCDE');
    expect(h.deliveries[0].body).not.toContain('FGHIJ');
    expect(h.deliveries[0].data).toEqual({ ipoId: 'ipo-1', route: '/ipo/ipo-1' });

    // Second tick finds nothing left unnotified.
    await h.watcher.executeCycle(new Date('2026-10-29T13:00:00Z'));
    expect(h.deliveries).toHaveLength(1);
  });

  it('suppresses first empty NO_RECORD_FOUND and notifies after 2nd check >= 6 PM IST', async () => {
    const h = makeHarness({
      peekResult: async () => ({
        status: AllotmentStatus.NOT_ALLOTTED,
        sharesAllotted: 0,
        message: 'No record',
        source: 'PEEK_KFINTECH',
        errorCode: 'NO_RECORD_FOUND',
      }),
    });

    // 5:00 PM IST: first empty check -> no notification
    await h.watcher.executeCycle(new Date('2026-10-29T11:30:00Z'));
    expect(h.deliveries).toHaveLength(0);
    expect(h.checks[0].consecutiveNotAllotted).toBe(1);

    // 6:05 PM IST: second empty check past grace hour -> notifies once
    await h.watcher.executeCycle(new Date('2026-10-29T12:35:00Z'));
    expect(h.deliveries).toHaveLength(1);
    expect(h.deliveries[0].title).toBe('Acme Ltd — Not Allotted');
    expect(h.deliveries[0].body).toBe('No shares allotted for Self, PAN #2.');
  });

  it('runs discovery for UNKNOWN registrar IPOs and proceeds once resolved', async () => {
    const ipoRow: any = {
      id: 'ipo-unknown',
      name: 'Mystery IPO',
      registrar: 'UNKNOWN',
      externalId: null,
      isActive: true,
      openDate: new Date('2026-10-26'),
      closeDate: new Date('2026-10-28'),
      allotmentDate: new Date('2026-10-29'),
      listingDate: new Date('2026-11-02'),
      listingPrice: null,
      issueType: 'MAINBOARD',
      createdAt: new Date('2026-10-26T00:00:00Z'),
    };
    const h = makeHarness({
      ipo: ipoRow,
      checks: [
        {
          savedPanId: 'pan-1',
          ipoId: ipoRow.id,
          hasApplied: true,
          status: AllotmentStatus.PENDING,
          allottedQuantity: null,
          latestAttemptStatus: AllotmentStatus.PENDING,
          errorCode: null,
          consecutiveNotAllotted: 0,
          lastAutoCheckedAt: null,
          notifiedOutcome: null,
          notifiedAt: null,
          savedPan: { id: 'pan-1', userId: 'u1' },
        },
      ],
    });
    h.ipoService.syncDynamicCataloguesIfDue.mockImplementation(async () => {
      ipoRow.registrar = 'KFINTECH';
      ipoRow.externalId = '777888';
    });

    await h.watcher.executeCycle(new Date('2026-10-29T12:00:00Z'));
    expect(h.ipoService.syncDynamicCataloguesIfDue).toHaveBeenCalledTimes(1);
    expect(h.peekService.checkAllotment).toHaveBeenCalledTimes(1);
    expect(h.deliveries).toHaveLength(1);
    expect(h.deliveries[0].title).toBe('Mystery IPO — Allotted');
  });

  it('re-checks NO_RECORD_FOUND after 2h and sends a correction alert if later ALLOTTED', async () => {
    let callNum = 0;
    const h = makeHarness({
      checks: [
        {
          savedPanId: 'pan-1',
          ipoId: 'ipo-1',
          hasApplied: true,
          status: AllotmentStatus.NOT_ALLOTTED,
          allottedQuantity: 0,
          latestAttemptStatus: AllotmentStatus.NOT_ALLOTTED,
          errorCode: 'NO_RECORD_FOUND',
          consecutiveNotAllotted: 2,
          lastAutoCheckedAt: new Date('2026-10-29T12:30:00Z'),
          notifiedOutcome: 'NOT_ALLOTTED',
          notifiedAt: new Date('2026-10-29T12:30:00Z'),
          savedPan: { id: 'pan-1', userId: 'u1' },
        },
      ],
      peekResult: async () => {
        callNum++;
        return {
          status: AllotmentStatus.ALLOTTED,
          sharesAllotted: 15,
          message: 'Allotted!',
          source: 'PEEK_KFINTECH',
        };
      },
    });
    // Override mock findMany to mirror the Prisma OR filter for NO_RECORD_FOUND safety re-checks.
    (h.watcher as any).prisma.allotmentCheck.findMany = jest.fn(async () => h.checks);

    // 1h later -> still inside 2h safety recheck cooldown
    await h.watcher.executeCycle(new Date('2026-10-29T13:30:00Z'));
    expect(callNum).toBe(0);

    // 2h later (with jitter slack) -> re-checks and sends correction notification
    await h.watcher.executeCycle(new Date('2026-10-29T14:29:30Z'));
    expect(callNum).toBe(1);
    expect(h.deliveries).toHaveLength(1);
    expect(h.deliveries[0].title).toBe('Acme Ltd — Allotment Updated');
    expect(h.deliveries[0].body).toContain('Good news!');
  });

  it('tolerates timer jitter so a 9m30s peak tick still runs', async () => {
    const h = makeHarness({
      checks: [
        {
          savedPanId: 'pan-1',
          ipoId: 'ipo-1',
          hasApplied: true,
          status: AllotmentStatus.PENDING,
          allottedQuantity: null,
          latestAttemptStatus: AllotmentStatus.PENDING,
          errorCode: null,
          consecutiveNotAllotted: 0,
          lastAutoCheckedAt: new Date('2026-10-29T11:30:00Z'),
          notifiedOutcome: null,
          notifiedAt: null,
          savedPan: { id: 'pan-1', userId: 'u1' },
        },
      ],
    });
    await h.watcher.executeCycle(new Date('2026-10-29T11:39:30Z'));
    expect(h.peekService.checkAllotment).toHaveBeenCalledTimes(1);
  });

  it('watches recent NO_SCHEDULE IPOs when numeric registrar clientId is known', async () => {
    const h = makeHarness({
      ipo: {
        id: 'ipo-nosched',
        name: 'Direct IPO',
        registrar: 'MUFG_INTIME',
        externalId: '555666',
        isActive: true,
        openDate: null,
        closeDate: null,
        allotmentDate: null,
        listingDate: null,
        listingPrice: null,
        issueType: 'MAINBOARD',
        createdAt: new Date('2026-10-29T10:00:00Z'),
      },
      checks: [
        {
          savedPanId: 'pan-1',
          ipoId: 'ipo-nosched',
          hasApplied: true,
          status: AllotmentStatus.PENDING,
          allottedQuantity: null,
          latestAttemptStatus: AllotmentStatus.PENDING,
          errorCode: null,
          consecutiveNotAllotted: 0,
          lastAutoCheckedAt: null,
          notifiedOutcome: null,
          notifiedAt: null,
          savedPan: { id: 'pan-1', userId: 'u1' },
        },
      ],
    });
    await h.watcher.executeCycle(new Date('2026-10-29T12:00:00Z'));
    expect(h.peekService.checkAllotment).toHaveBeenCalledTimes(1);
    expect(h.deliveries).toHaveLength(1);
  });

  it('resolves IpoService via forwardRef when NestJS constructs AllotmentWatcherService', async () => {
    const mockIpoService = { syncDynamicCataloguesIfDue: jest.fn(async () => undefined) };
    const moduleRef = await Test.createTestingModule({
      providers: [
        AllotmentWatcherService,
        { provide: PrismaService, useValue: {} },
        { provide: PanService, useValue: {} },
        { provide: PeekService, useValue: {} },
        { provide: NotificationService, useValue: {} },
        { provide: IpoService, useValue: mockIpoService },
      ],
    }).compile();

    const watcher = moduleRef.get(AllotmentWatcherService);
    expect((watcher as any).ipoService).toBe(mockIpoService);
    await moduleRef.close();
  });
});

describe('NotificationService.retryFailedDeliveries', () => {
  it('retries only the failed channel without duplicating an already SENT channel', async () => {
    const { NotificationService } = await import('./notification.service');
    const updated: any[] = [];
    const prisma: any = {
      notification: {
        findMany: jest.fn(async () => [
          {
            id: 'n-retry',
            userId: 'u1',
            title: 'Acme — Allotted',
            body: 'Self: 15 shares allotted.',
            data: { ipoId: 'ipo-1', route: '/ipo/ipo-1' },
            pushStatus: 'SENT',
            emailStatus: 'FAILED',
            ipo: { name: 'Acme' },
          },
        ]),
        update: jest.fn(async ({ data }: any) => { updated.push(data); }),
      },
      user: {
        findUnique: jest.fn(async () => ({
          email: 'user@example.com',
          fullName: 'User',
          pushNotificationsEnabled: true,
          emailNotificationsEnabled: true,
        })),
      },
      deviceToken: { findMany: jest.fn(async () => [{ token: 't1' }]) },
    };
    const pushService: any = {
      isConfigured: () => true,
      sendToTokens: jest.fn(async () => ({ sentCount: 1, failedCount: 0, invalidTokens: [] })),
    };
    const emailService: any = {
      isConfigured: () => true,
      sendAllotmentNotification: jest.fn(async () => undefined),
    };

    const svc = new NotificationService(prisma, pushService, emailService);
    await svc.retryFailedDeliveries(new Date('2026-10-29T13:00:00Z'));

    expect(pushService.sendToTokens).not.toHaveBeenCalled();
    expect(emailService.sendAllotmentNotification).toHaveBeenCalledTimes(1);
    expect(updated[0]).toMatchObject({ pushStatus: 'SENT', emailStatus: 'SENT' });
  });

  it('keeps push PENDING (or FAILED) when no active device tokens exist yet, and SKIPPED when disabled', async () => {
    const { NotificationService } = await import('./notification.service');
    const updated: any[] = [];
    const userState = { pushNotificationsEnabled: true, emailNotificationsEnabled: false };
    const prisma: any = {
      notification: { update: jest.fn(async ({ data }: any) => { updated.push(data); }) },
      user: { findUnique: jest.fn(async () => ({ email: 'u@example.com', fullName: 'U', ...userState })) },
      deviceToken: { findMany: jest.fn(async () => []) },
    };
    const pushService: any = { isConfigured: () => true, sendToTokens: jest.fn() };
    const emailService: any = { isConfigured: () => false, sendAllotmentNotification: jest.fn() };
    const svc = new NotificationService(prisma, pushService, emailService);

    await svc.deliverNotification('n1', { userId: 'u1', title: 'T', body: 'B', ipoName: 'Acme' });
    await svc.deliverNotification(
      'n2',
      { userId: 'u1', title: 'T', body: 'B', ipoName: 'Acme' },
      { pushStatus: 'FAILED' as any },
    );
    userState.pushNotificationsEnabled = false;
    await svc.deliverNotification('n3', { userId: 'u1', title: 'T', body: 'B', ipoName: 'Acme' });

    expect(updated[0].pushStatus).toBe('PENDING');
    expect(updated[1].pushStatus).toBe('FAILED');
    expect(updated[2].pushStatus).toBe('SKIPPED');
  });

  it('notifies immediately on manual ZERO_SHARES_ALLOTTED and ignores NO_RECORD_FOUND', async () => {
    const { NotificationService } = await import('./notification.service');
    const created: any[] = [];
    const checkState: any = {
      hasApplied: true,
      status: AllotmentStatus.NOT_ALLOTTED,
      errorCode: 'NO_RECORD_FOUND',
      notifiedOutcome: null,
    };
    const tx: any = {
      allotmentCheck: {
        findUnique: jest.fn(async () => ({ ...checkState })),
        update: jest.fn(async ({ data }: any) => { Object.assign(checkState, data); }),
      },
      iPO: { findUnique: jest.fn(async () => ({ name: 'Carlsberg India Ltd' })) },
      savedPan: { findMany: jest.fn(async () => [{ id: 'p1', label: 'Self' }]) },
      notification: {
        create: jest.fn(async ({ data }: any) => { created.push(data); return { id: 'n-manual' }; }),
      },
    };
    const svc = new NotificationService({} as any, { isConfigured: () => true } as any, { isConfigured: () => false } as any);

    expect(await svc.markManualNotAllottedNotified('u1', 'ipo-1', 'p1', tx)).toBeNull();
    expect(created).toHaveLength(0);

    checkState.errorCode = 'ZERO_SHARES_ALLOTTED';
    const result = await svc.markManualNotAllottedNotified('u1', 'ipo-1', 'p1', tx);
    expect(result).toMatchObject({ id: 'n-manual', title: 'Carlsberg India Ltd — Not Allotted' });
    expect(checkState.notifiedOutcome).toBe('NOT_ALLOTTED');

    // Second call is idempotent.
    expect(await svc.markManualNotAllottedNotified('u1', 'ipo-1', 'p1', tx)).toBeNull();
  });
});
