import { NotFoundException } from '@nestjs/common';
import { AllotmentStatus } from '@prisma/client';
import { IpoService } from './ipo.service';

describe('IPO listing filters, legacy data repair, and multi-PAN aggregation', () => {
  let prisma: any;
  let service: IpoService;
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-10-28T08:00:00Z'));
    prisma = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      $transaction: jest.fn((fn) => fn(prisma)),
      savedPan: { findMany: jest.fn().mockResolvedValue([]) },
      iPO: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      allotmentCheck: {
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn(),
        update: jest.fn(),
        create: jest.fn(),
      },
      allotmentHistory: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      refreshJob: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };
    service = new IpoService(
      prisma,
      { getOfficialRegistrarUrl: () => '' } as any,
      {} as any,
      { refreshIfDue: jest.fn() } as any,
      { start: jest.fn().mockResolvedValue(undefined), getStatus: jest.fn() } as any,
    );
    const ipo = (id: string, open: string, close: string) => ({
      id, name: id, issueType: 'SME', openDate: new Date(open), closeDate: new Date(close),
      allotmentDate: new Date('2026-11-10'), listingDate: null, listingPrice: null,
    });
    prisma.iPO.findMany.mockResolvedValue([
      ipo('closed', '2026-10-20', '2026-10-23'),
      ipo('upcoming-later', '2026-11-05', '2026-11-08'),
      ipo('open', '2026-10-26', '2026-10-28'),
      ipo('upcoming-soon', '2026-11-01', '2026-11-04'),
    ]);
  });
  afterEach(() => jest.useRealTimers());

  it('filters lifecycle independently of board and preserves allotment status', async () => {
    const result = await service.listIpos('user', { issueType: 'SME', status: 'OPEN' });
    expect(prisma.iPO.findMany.mock.calls[0][0].where).toEqual({ isActive: true, issueType: 'SME' });
    expect(result.map((ipo) => ipo.id)).toEqual(['open']);
    expect(result[0]).toMatchObject({ lifecycleStatus: 'OPEN', status: 'NOT_APPLIED', isUpcoming: false });
  });

  it('legacy Upcoming excludes open and awaiting-allotment issues', async () => {
    const result = await service.listIpos('user', { issueType: 'UPCOMING' });
    expect(result.map((ipo) => ipo.id)).toEqual(['upcoming-soon', 'upcoming-later']);
  });

  it('corrects only exact known-bad seeds and repairs blank MUFG IPO.aspx URLs', async () => {
    await service.repairLegacySchedules();
    expect(prisma.iPO.updateMany).toHaveBeenCalledTimes(5);
    expect(prisma.iPO.updateMany).toHaveBeenCalledWith({
      where: { slug: 'ntpc-green-energy-limited', openDate: new Date('2026-11-04'), closeDate: new Date('2026-11-07') },
      data: { openDate: new Date('2024-11-19'), closeDate: new Date('2024-11-22'), allotmentDate: null, listingDate: null, listingPrice: null, currentPrice: null },
    });
    expect(prisma.iPO.updateMany).toHaveBeenCalledWith({
      where: { officialVerificationUrl: 'https://in.mpms.mufg.com/Initial_Offer/IPO.aspx' },
      data: { officialVerificationUrl: 'https://in.mpms.mufg.com/Initial_Offer/public-issues.html' },
    });
  });

  it('aggregates allotted shares and per-PAN statuses across multiple PANs', async () => {
    prisma.savedPan.findMany.mockResolvedValue([
      { id: 'pan-1', label: 'Self', panMasked: 'ABCDE****F' },
      { id: 'pan-2', label: 'Mom', panMasked: 'XYZPA****Q' },
    ]);
    prisma.iPO.findMany.mockResolvedValue([
      {
        id: 'ipo-multi',
        name: 'Multi PAN Tech',
        slug: 'multi-pan-tech',
        issueType: 'MAINBOARD',
        openDate: new Date('2026-10-20'),
        closeDate: new Date('2026-10-23'),
        registrar: 'KFINTECH',
        checks: [
          {
            savedPanId: 'pan-1',
            status: AllotmentStatus.ALLOTTED,
            hasApplied: true,
            allottedQuantity: 12,
            latestAttemptStatus: AllotmentStatus.ALLOTTED,
            source: 'PEEK_KFINTECH',
            checkedAt: new Date('2026-10-25T10:00:00Z'),
            errorCode: null,
            diagnosticMessage: 'Allotted 12',
          },
          {
            savedPanId: 'pan-2',
            status: AllotmentStatus.NOT_ALLOTTED,
            hasApplied: true,
            allottedQuantity: 0,
            latestAttemptStatus: AllotmentStatus.NOT_ALLOTTED,
            source: 'PEEK_KFINTECH',
            checkedAt: new Date('2026-10-25T11:00:00Z'),
            errorCode: null,
            diagnosticMessage: 'Not allotted',
          },
        ],
      },
    ]);

    const result = await service.listIpos('user');
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      hasApplied: true,
      appliedPanCount: 2,
      allottedPanCount: 1,
      status: AllotmentStatus.ALLOTTED,
      allottedQuantity: 12,
    });
    expect(result[0].panChecks).toHaveLength(2);
    expect(result[0].panChecks[0]).toMatchObject({ panId: 'pan-1', label: 'Self', status: AllotmentStatus.ALLOTTED });
    expect(result[0].panChecks[1]).toMatchObject({ panId: 'pan-2', label: 'Mom', status: AllotmentStatus.NOT_ALLOTTED });
  });

  it('computes dashboard summary across all PANs and per-PAN breakdown', async () => {
    prisma.savedPan.findMany.mockResolvedValue([
      { id: 'pan-1', label: 'Self', panMasked: 'ABCDE****F', updatedAt: new Date() },
      { id: 'pan-2', label: 'Mom', panMasked: 'XYZPA****Q', updatedAt: new Date() },
    ]);
    prisma.allotmentCheck.findMany.mockResolvedValue([
      { savedPanId: 'pan-1', status: AllotmentStatus.ALLOTTED, hasApplied: true, checkedAt: new Date('2026-10-25T10:00:00Z') },
      { savedPanId: 'pan-1', status: AllotmentStatus.PENDING, hasApplied: true, checkedAt: new Date('2026-10-25T11:00:00Z') },
      { savedPanId: 'pan-2', status: AllotmentStatus.ALLOTTED, hasApplied: true, checkedAt: new Date('2026-10-25T12:00:00Z') },
      { savedPanId: 'pan-2', status: AllotmentStatus.NOT_ALLOTTED, hasApplied: true, checkedAt: new Date('2026-10-25T13:00:00Z') },
    ]);

    const allSummary = await service.getDashboardSummary('user');
    expect(allSummary.hasPan).toBe(true);
    expect(allSummary.panCount).toBe(2);
    expect(allSummary.counts.allotted).toBe(2);
    expect(allSummary.counts.notAllotted).toBe(1);
    expect(allSummary.counts.pending).toBe(1);
    expect(allSummary.counts.total).toBe(4);
    expect(allSummary.panSummaries).toHaveLength(2);
    expect(allSummary.panSummaries[0]).toMatchObject({ panId: 'pan-1', allottedCount: 1, notAllottedCount: 0, pendingCount: 1 });
    expect(allSummary.panSummaries[1]).toMatchObject({ panId: 'pan-2', allottedCount: 1, notAllottedCount: 1, pendingCount: 0 });

    const pan1Summary = await service.getDashboardSummary('user', 'pan-1');
    expect(pan1Summary.selectedPanId).toBe('pan-1');
    expect(pan1Summary.counts.allotted).toBe(1);
    expect(pan1Summary.counts.notAllotted).toBe(0);
    expect(pan1Summary.counts.pending).toBe(1);

    const pan2Summary = await service.getDashboardSummary('user', 'pan-2');
    expect(pan2Summary.counts.allotted).toBe(1);
    expect(pan2Summary.counts.notAllotted).toBe(1);
    expect(pan2Summary.counts.pending).toBe(0);

    await expect(service.getDashboardSummary('user', 'unknown-pan')).rejects.toThrow(NotFoundException);
  });

  it('updates selected PANs on an IPO without unapplying ALLOTTED PANs', async () => {
    prisma.iPO.findUnique.mockResolvedValue({ id: 'ipo-1', name: 'Test IPO' });
    prisma.savedPan.findMany.mockResolvedValue([
      { id: 'pan-1', label: 'Self', panMasked: 'ABCDE****F' },
      { id: 'pan-2', label: 'Mom', panMasked: 'XYZPA****Q' },
    ]);
    prisma.allotmentCheck.findMany
      .mockResolvedValueOnce([
        { savedPanId: 'pan-1', ipoId: 'ipo-1', status: AllotmentStatus.ALLOTTED, hasApplied: true },
        { savedPanId: 'pan-2', ipoId: 'ipo-1', status: AllotmentStatus.PENDING, hasApplied: true },
      ])
      .mockResolvedValueOnce([
        { savedPanId: 'pan-1', ipoId: 'ipo-1', status: AllotmentStatus.ALLOTTED, hasApplied: true, allottedQuantity: 10, latestAttemptStatus: AllotmentStatus.ALLOTTED, source: 'TEST', checkedAt: new Date(), errorCode: null, diagnosticMessage: null },
        { savedPanId: 'pan-2', ipoId: 'ipo-1', status: AllotmentStatus.PENDING, hasApplied: false, allottedQuantity: null, latestAttemptStatus: AllotmentStatus.PENDING, source: 'MANUAL', checkedAt: new Date(), errorCode: null, diagnosticMessage: null },
      ]);

    const res = await service.toggleApplied('ipo-1', 'user', { selectedPanIds: [] });
    expect(prisma.allotmentCheck.update).toHaveBeenCalledWith({
      where: { savedPanId_ipoId: { savedPanId: 'pan-2', ipoId: 'ipo-1' } },
      data: {
        hasApplied: false,
        status: AllotmentStatus.PENDING,
        consecutiveNotAllotted: 0,
        notifiedOutcome: null,
        notifiedAt: null,
      },
    });
    expect(prisma.allotmentCheck.update).toHaveBeenCalledTimes(1);
    expect(res.appliedPanCount).toBe(1);
    expect(res.allottedPanCount).toBe(1);
  });

  it('preserves NOT_ALLOTTED status on unchanged PANs and sorts returned panChecks', async () => {
    prisma.iPO.findUnique.mockResolvedValue({ id: 'ipo-1', name: 'Test IPO' });
    prisma.savedPan.findMany.mockResolvedValue([
      { id: 'pan-1', label: 'Self', panMasked: 'ABCDE****F' },
      { id: 'pan-2', label: 'Mom', panMasked: 'XYZPA****Q' },
    ]);
    const now = new Date();
    prisma.allotmentCheck.findMany
      .mockResolvedValueOnce([
        { savedPanId: 'pan-1', ipoId: 'ipo-1', status: AllotmentStatus.NOT_ALLOTTED, hasApplied: true },
      ])
      .mockResolvedValueOnce([
        { savedPanId: 'pan-2', ipoId: 'ipo-1', status: AllotmentStatus.PENDING, hasApplied: true, allottedQuantity: null, latestAttemptStatus: AllotmentStatus.PENDING, source: 'MANUAL_APPLIED', checkedAt: now, errorCode: null, diagnosticMessage: null },
        { savedPanId: 'pan-1', ipoId: 'ipo-1', status: AllotmentStatus.NOT_ALLOTTED, hasApplied: true, allottedQuantity: 0, latestAttemptStatus: AllotmentStatus.NOT_ALLOTTED, source: 'TEST', checkedAt: now, errorCode: null, diagnosticMessage: 'Not allotted' },
      ]);

    const res = await service.toggleApplied('ipo-1', 'user', { selectedPanIds: ['pan-1', 'pan-2'] });
    expect(prisma.allotmentCheck.update).not.toHaveBeenCalled();
    expect(prisma.allotmentCheck.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ savedPanId: 'pan-2', ipoId: 'ipo-1', hasApplied: true }),
    }));
    expect(res.panChecks.map((c: any) => c.panId)).toEqual(['pan-1', 'pan-2']);
    expect(res.panChecks[0].status).toBe(AllotmentStatus.NOT_ALLOTTED);
  });

  it('excludes inactive IPOs from dashboard summary counts', async () => {
    prisma.savedPan.findMany.mockResolvedValue([
      { id: 'pan-1', label: 'Self', panMasked: 'ABCDE****F' },
    ]);
    prisma.allotmentCheck.findMany.mockResolvedValue([]);

    await service.getDashboardSummary('user');
    expect(prisma.allotmentCheck.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { savedPanId: { in: ['pan-1'] }, ipo: { isActive: true } },
    }));
  });

  it('exposes issueSize in listIpos and getIpoDetails responses', async () => {
    prisma.iPO.findMany.mockResolvedValue([
      {
        id: 'ipo-size',
        name: 'Sized IPO Limited',
        slug: 'sized-ipo-limited',
        issueType: 'MAINBOARD',
        openDate: new Date('2026-10-26'),
        closeDate: new Date('2026-10-28'),
        lotSize: 18,
        issueSize: 3067200000,
        registrar: 'KFINTECH',
      },
    ]);
    const list = await service.listIpos('user');
    expect(list[0].issueSize).toBe(3067200000);

    prisma.iPO.findUnique.mockResolvedValue({
      id: 'ipo-size',
      name: 'Sized IPO Limited',
      slug: 'sized-ipo-limited',
      issueType: 'MAINBOARD',
      openDate: new Date('2026-10-26'),
      closeDate: new Date('2026-10-28'),
      lotSize: 18,
      issueSize: 3067200000,
      registrar: 'KFINTECH',
      officialVerificationUrl: '',
    });
    const detail = await service.getIpoDetails('ipo-size', 'user');
    expect(detail.ipo.issueSize).toBe(3067200000);
  });

  it('exposes subscription breakdown in listIpos and getIpoDetails responses', async () => {
    const subscription = {
      source: 'NSE',
      totalTimes: 8.55,
      categories: [
        { key: 'QIB', label: 'QIB', times: 12.43, sharesOffered: 749000, sharesBid: 9311274 },
        { key: 'TOTAL', label: 'Total', times: 8.55 },
      ],
      updatedAt: '2026-10-28T13:30:00.000Z',
      checkedAt: '2026-10-28T13:35:00.000Z',
      final: false,
    };
    const record = {
      id: 'ipo-sub',
      name: 'Subscribed IPO Limited',
      slug: 'subscribed-ipo-limited',
      issueType: 'MAINBOARD',
      openDate: new Date('2026-10-26'),
      closeDate: new Date('2026-10-28'),
      registrar: 'KFINTECH',
      officialVerificationUrl: '',
      metadata: { subscription },
    };
    prisma.iPO.findMany.mockResolvedValue([record]);
    const list = await service.listIpos('user');
    expect(list[0].subscription).toEqual(subscription);

    prisma.iPO.findUnique.mockResolvedValue(record);
    const detail = await service.getIpoDetails('ipo-sub', 'user');
    expect(detail.ipo.subscription).toEqual(subscription);
  });

  it('exposes company financials in getIpoDetails response only', async () => {
    const financials = {
      source: 'GROWW',
      unit: 'CR',
      checkedAt: '2026-10-28T13:35:00.000Z',
      years: [
        { year: '2024', revenue: 223.19, profit: 90.06, totalAssets: 316.45 },
        { year: '2025', revenue: 472.5, profit: 146.79, totalAssets: 580.04 },
      ],
    };
    const record = {
      id: 'ipo-fin',
      name: 'Financial IPO Limited',
      slug: 'financial-ipo-limited',
      issueType: 'MAINBOARD',
      openDate: new Date('2026-10-26'),
      closeDate: new Date('2026-10-28'),
      registrar: 'KFINTECH',
      officialVerificationUrl: '',
      metadata: { financials },
    };
    prisma.iPO.findMany.mockResolvedValue([record]);
    const list = await service.listIpos('user');
    expect((list[0] as any).financials).toBeUndefined();

    prisma.iPO.findUnique.mockResolvedValue(record);
    const detail = await service.getIpoDetails('ipo-fin', 'user');
    expect(detail.ipo.financials).toEqual(financials);
  });

  it('merges an undated MUFG orphan duplicate into its scheduled IPO without losing checks or history', async () => {
    const order: string[] = [];
    const scheduled: any = {
      id: 'ipo-scheduled',
      name: 'NDR INVIT Trust',
      slug: 'ndr-invit-trust',
      issueType: 'MAINBOARD',
      openDate: new Date('2026-12-18'),
      closeDate: new Date('2026-12-22'),
      allotmentDate: new Date('2026-12-28'),
      listingDate: new Date('2026-12-31'),
      externalId: null,
      registrar: 'MUFG_INTIME',
      officialVerificationUrl: 'https://in.mpms.mufg.com/Initial_Offer/public-issues.html',
      isActive: true,
    };
    const orphan: any = {
      id: 'ipo-orphan',
      name: 'NDR Invit Trust - Invit IPO-2026',
      slug: 'ndr-invit-trust-invit-ipo-2026',
      issueType: 'MAINBOARD',
      openDate: null,
      closeDate: null,
      allotmentDate: null,
      listingDate: null,
      externalId: '11992',
      registrar: 'MUFG_INTIME',
      officialVerificationUrl: 'https://in.mpms.mufg.com/Initial_Offer/public-issues.html',
      isActive: true,
    };
    const orphanChecks = [
      {
        id: 'oc-1',
        savedPanId: 'pan-1',
        ipoId: 'ipo-orphan',
        status: AllotmentStatus.ALLOTTED,
        allottedQuantity: 103,
        hasApplied: true,
        latestAttemptStatus: AllotmentStatus.ALLOTTED,
        source: 'MUFG_NATIVE',
        checkedAt: new Date('2026-12-28T12:00:00Z'),
        errorCode: null,
        diagnosticMessage: 'Allotted 103',
        notifiedOutcome: null,
        notifiedAt: null,
        consecutiveNotAllotted: 0,
        lastAutoCheckedAt: new Date('2026-12-28T12:00:00Z'),
      },
      {
        id: 'oc-2',
        savedPanId: 'pan-2',
        ipoId: 'ipo-orphan',
        status: AllotmentStatus.PENDING,
        allottedQuantity: null,
        hasApplied: true,
        latestAttemptStatus: AllotmentStatus.PENDING,
        source: 'MANUAL_APPLIED',
        checkedAt: new Date('2026-12-28T11:00:00Z'),
        errorCode: null,
        diagnosticMessage: null,
        notifiedOutcome: null,
        notifiedAt: null,
        consecutiveNotAllotted: 0,
        lastAutoCheckedAt: null,
      },
    ];
    const targetChecks = [
      {
        id: 'tc-1',
        savedPanId: 'pan-1',
        ipoId: 'ipo-scheduled',
        status: AllotmentStatus.NOT_ALLOTTED,
        allottedQuantity: 0,
        hasApplied: true,
        latestAttemptStatus: AllotmentStatus.NOT_ALLOTTED,
        source: 'MUFG_NATIVE',
        checkedAt: new Date('2026-12-28T11:30:00Z'),
        errorCode: 'NO_RECORD_FOUND',
        diagnosticMessage: 'No record',
        notifiedOutcome: 'NOT_ALLOTTED',
        notifiedAt: new Date('2026-12-28T11:31:00Z'),
        consecutiveNotAllotted: 2,
        lastAutoCheckedAt: new Date('2026-12-28T11:30:00Z'),
      },
    ];

    prisma.iPO.findMany.mockResolvedValue([orphan, scheduled]);
    prisma.iPO.update = jest.fn(async ({ where, data }) => {
      order.push(`ipo.update:${where.id}:${data.externalId}`);
      const row = where.id === 'ipo-orphan' ? orphan : scheduled;
      Object.assign(row, data);
      return row;
    });
    prisma.allotmentCheck.findMany
      .mockResolvedValueOnce(orphanChecks)
      .mockResolvedValueOnce(targetChecks);
    prisma.allotmentCheck.update = jest.fn().mockResolvedValue({});
    prisma.allotmentCheck.delete = jest.fn().mockResolvedValue({});
    prisma.allotmentHistory.updateMany = jest.fn().mockResolvedValue({ count: 1 });
    prisma.notification = { updateMany: jest.fn().mockResolvedValue({ count: 1 }) };

    const peek = {
      getOfficialRegistrarUrl: () => '',
      discoverMufgIpos: jest.fn().mockResolvedValue([
        {
          externalId: '11992',
          name: 'NDR Invit Trust',
          registrar: 'MUFG_INTIME',
          officialVerificationUrl: 'https://in.mpms.mufg.com/Initial_Offer/public-issues.html',
          issueType: 'MAINBOARD',
        },
      ]),
      discoverKFintechIpos: jest.fn().mockResolvedValue([]),
    } as any;
    const svc = new IpoService(prisma, peek, {} as any, { refreshIfDue: jest.fn() } as any, { start: jest.fn(), getStatus: jest.fn() } as any);

    await svc.syncDynamicCatalogues();

    // Unique externalId must be cleared on the orphan before updating the scheduled row.
    expect(order).toEqual([
      'ipo.update:ipo-orphan:null',
      'ipo.update:ipo-scheduled:11992',
    ]);
    expect(orphan.isActive).toBe(false);
    expect(orphan.externalId).toBeNull();
    expect(scheduled.externalId).toBe('11992');
    expect(prisma.allotmentCheck.update).toHaveBeenCalledWith({
      where: { id: 'tc-1' },
      data: expect.objectContaining({
        status: AllotmentStatus.ALLOTTED,
        allottedQuantity: 103,
        hasApplied: true,
        notifiedOutcome: null,
        notifiedAt: null,
        consecutiveNotAllotted: 0,
      }),
    });
    expect(prisma.allotmentCheck.delete).toHaveBeenCalledWith({ where: { id: 'oc-1' } });
    expect(prisma.allotmentCheck.update).toHaveBeenCalledWith({
      where: { id: 'oc-2' },
      data: { ipoId: 'ipo-scheduled' },
    });
    expect(prisma.allotmentHistory.updateMany).toHaveBeenCalledWith({
      where: { ipoId: 'ipo-orphan' },
      data: { ipoId: 'ipo-scheduled' },
    });
    expect(prisma.notification.updateMany).toHaveBeenCalledWith({
      where: { ipoId: 'ipo-orphan' },
      data: { ipoId: 'ipo-scheduled' },
    });
  });

  it('does not overwrite a conflicting externalId on the scheduled row during duplicate check', async () => {
    const scheduled: any = {
      id: 'ipo-scheduled',
      name: 'NDR INVIT Trust',
      openDate: new Date('2026-12-18'),
      closeDate: new Date('2026-12-22'),
      externalId: '99999',
      registrar: 'KFINTECH',
      isActive: true,
    };
    const orphan: any = {
      id: 'ipo-orphan',
      name: 'NDR Invit Trust - Invit IPO-2026',
      openDate: null,
      closeDate: null,
      externalId: '11992',
      registrar: 'MUFG_INTIME',
      isActive: true,
    };
    prisma.iPO.findMany.mockResolvedValue([orphan, scheduled]);
    prisma.iPO.update = jest.fn(async ({ where, data }) => ({ where, data }));
    const peek = {
      getOfficialRegistrarUrl: () => '',
      discoverMufgIpos: jest.fn().mockResolvedValue([
        {
          externalId: '11992',
          name: 'NDR Invit Trust',
          registrar: 'MUFG_INTIME',
          officialVerificationUrl: 'https://in.mpms.mufg.com/Initial_Offer/public-issues.html',
          issueType: 'MAINBOARD',
        },
      ]),
      discoverKFintechIpos: jest.fn().mockResolvedValue([]),
    } as any;
    const svc = new IpoService(prisma, peek, {} as any, { refreshIfDue: jest.fn() } as any, { start: jest.fn(), getStatus: jest.fn() } as any);

    await svc.syncDynamicCatalogues();

    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.iPO.update).toHaveBeenCalledWith({
      where: { id: 'ipo-orphan' },
      data: expect.objectContaining({ externalId: '11992', registrar: 'MUFG_INTIME' }),
    });
    expect(scheduled.externalId).toBe('99999');
  });
});
