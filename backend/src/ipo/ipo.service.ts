import { Injectable, Logger, NotFoundException, BadRequestException, ServiceUnavailableException, OnModuleInit, Optional, Inject, forwardRef } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PeekService } from '../peek/peek.service';
import { MarketPriceService } from './market-price.service';
import { AllotmentStatus, IssueType, Prisma } from '@prisma/client';
import { biddingTime, ipoLifecycle } from './ipo-lifecycle';
import { CatalogueService } from './catalogue.service';
import { GmpService } from './gmp.service';
import { IpoArchiveService } from './ipo-archive.service';
import { cleanRegistrarIssueName, companyKey, CompanyFinancials, SubscriptionSnapshot } from './catalogue-parser';
import { lockUser } from '../common/user-lock';
import { ToggleAppliedDto } from './dto/toggle-applied.dto';
import { AllotmentWatcherService } from '../notifications/allotment-watcher.service';

type SavedPanSummary = {
  id: string;
  label: string | null;
  panMasked: string;
};

type CheckLike = {
  savedPanId: string;
  status: AllotmentStatus;
  hasApplied: boolean;
  allottedQuantity: number | null;
  latestAttemptStatus: AllotmentStatus;
  source: string;
  checkedAt: Date;
  errorCode: string | null;
  diagnosticMessage: string | null;
};

@Injectable()
export class IpoService implements OnModuleInit {
  private readonly logger = new Logger(IpoService.name);
  private registrarSyncInFlight?: Promise<void>;
  private lastRegistrarSyncAt = 0;
  private readonly REGISTRAR_SYNC_TTL_MS = 5 * 60_000;

  constructor(
    private readonly prisma: PrismaService,
    private readonly peekService: PeekService,
    private readonly marketPriceService: MarketPriceService,
    private readonly catalogueService: CatalogueService,
    private readonly gmpService: GmpService,
    @Optional() @Inject(forwardRef(() => AllotmentWatcherService))
    private readonly allotmentWatcherService?: AllotmentWatcherService,
    @Optional() private readonly archive?: IpoArchiveService,
  ) {}

  async onModuleInit() {
    try {
      await this.repairLegacySchedules();
    } catch (err: any) {
      this.logger.warn(`Legacy schedule repair deferred: ${err.message}`);
    }

    if (this.archive) {
      this.archive.backfillExistingSnapshots().catch((err: any) => {
        this.logger.warn(`Archive backfill deferred: ${err.message}`);
      });
    }

    // Start schedule refresh independently of registrar availability. Identity
    // discovery follows it to avoid duplicate records; then sync listed prices.
    // Always start the allotment watcher even if an initial external sync fails.
    this.catalogueService.start()
      .then(() => this.syncDynamicCataloguesIfDue(true))
      .then(() => this.marketPriceService.start())
      .then(() => this.gmpService.start())
      .catch((err) => this.logger.warn(`Initial catalogue sync: ${err.message}`))
      .finally(() => this.allotmentWatcherService?.start());
  }

  getCatalogueStatus() { return this.catalogueService.getStatus(); }
  getGmpStatus() { return this.gmpService.getStatus(); }

  private requireArchive(): IpoArchiveService {
    if (!this.archive) {
      throw new ServiceUnavailableException('IPO archive service is unavailable');
    }
    return this.archive;
  }

  getIpoHistory(id: string) { return this.requireArchive().getIpoHistory(id); }
  getDatasetSummary() { return this.requireArchive().getDatasetSummary(); }
  exportDataset(dataset?: string, format?: string) {
    return this.requireArchive().exportDataset(dataset, format);
  }

  /** Repair only exact legacy seed schedules; never overwrite imported schedules. */
  async repairLegacySchedules() {
    // Sources and the date-only timestamp convention are documented in README.md.
    const corrections = [
      ['swiggy-limited', '2026-10-01', '2026-10-05', '2024-11-06', '2024-11-08'],
      ['ola-electric-mobility-limited', '2026-08-02', '2026-08-06', '2024-08-02', '2024-08-06'],
      ['tata-technologies-limited', '2026-05-10', '2026-05-14', '2023-11-22', '2023-11-24'],
      ['ntpc-green-energy-limited', '2026-11-04', '2026-11-07', '2024-11-19', '2024-11-22'],
    ];
    for (const [slug, oldOpen, oldClose, open, close] of corrections) {
      await this.prisma.iPO.updateMany({
        where: { slug, openDate: new Date(oldOpen), closeDate: new Date(oldClose) },
        data: {
          openDate: new Date(open), closeDate: new Date(close),
          // Old seeded milestones and quotes were not sourced from an exchange.
          allotmentDate: null, listingDate: null, listingPrice: null, currentPrice: null,
        },
      });
    }
    await this.prisma.allotmentCheck.updateMany({
      where: { status: AllotmentStatus.ALLOTTED },
      data: { hasApplied: true },
    });
    // IPO.aspx is a blank ASP.NET web-service shell; repair rows saved with it to the public portal.
    await this.prisma.iPO.updateMany({
      where: { officialVerificationUrl: 'https://in.mpms.mufg.com/Initial_Offer/IPO.aspx' },
      data: { officialVerificationUrl: 'https://in.mpms.mufg.com/Initial_Offer/public-issues.html' },
    });
  }

  private extractIssuePrice(priceBand?: string | null): number | null {
    if (!priceBand) return null;
    const matches = priceBand.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/g);
    if (!matches || matches.length === 0) return null;
    const nums = matches.map(Number);
    return Math.max(...nums);
  }

  private extractSubscription(metadata: unknown): SubscriptionSnapshot | null {
    if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null;
    const sub = (metadata as Record<string, unknown>).subscription;
    if (!sub || typeof sub !== 'object' || Array.isArray(sub)) return null;
    const categories = (sub as Record<string, unknown>).categories;
    if (!Array.isArray(categories) || categories.length === 0) return null;
    return sub as SubscriptionSnapshot;
  }

  private extractFinancials(metadata: unknown): CompanyFinancials | null {
    if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null;
    const financials = (metadata as Record<string, unknown>).financials;
    if (!financials || typeof financials !== 'object' || Array.isArray(financials)) return null;
    const years = (financials as Record<string, unknown>).years;
    if (!Array.isArray(years) || years.length === 0) return null;
    return financials as CompanyFinancials;
  }

  syncDynamicCataloguesIfDue(force = false): Promise<void> {
    if (this.registrarSyncInFlight) return this.registrarSyncInFlight;
    if (!force && Date.now() - this.lastRegistrarSyncAt < this.REGISTRAR_SYNC_TTL_MS) {
      return Promise.resolve();
    }
    this.registrarSyncInFlight = this.syncDynamicCatalogues()
      .finally(() => { this.registrarSyncInFlight = undefined; });
    return this.registrarSyncInFlight;
  }

  private hasSchedule(ipo: { openDate?: Date | null; closeDate?: Date | null; listingDate?: Date | null }): boolean {
    return !!(ipo.openDate && ipo.closeDate) || !!ipo.listingDate;
  }

  private async mergeDuplicateIpoIntoScheduled(
    orphan: { id: string; externalId: string | null; name: string },
    target: { id: string; externalId: string | null; name: string },
    identity: { externalId: string; registrar: string; officialVerificationUrl: string },
  ) {
    const statusRank: Record<AllotmentStatus, number> = {
      [AllotmentStatus.ALLOTTED]: 4,
      [AllotmentStatus.NOT_ALLOTTED]: 3,
      [AllotmentStatus.NOT_SUPPORTED]: 2,
      [AllotmentStatus.LOOKUP_FAILED]: 1,
      [AllotmentStatus.PENDING]: 0,
    };

    await this.prisma.$transaction(async (tx) => {
      const [orphanChecks, targetChecks] = await Promise.all([
        tx.allotmentCheck.findMany({ where: { ipoId: orphan.id } }),
        tx.allotmentCheck.findMany({ where: { ipoId: target.id } }),
      ]);
      const targetByPan = new Map(targetChecks.map((c) => [c.savedPanId, c]));

      for (const oc of orphanChecks) {
        const tc = targetByPan.get(oc.savedPanId);
        if (!tc) {
          await tx.allotmentCheck.update({
            where: { id: oc.id },
            data: { ipoId: target.id },
          });
          continue;
        }
        const ocRank = statusRank[oc.status];
        const tcRank = statusRank[tc.status];
        const winner =
          ocRank > tcRank || (ocRank === tcRank && oc.checkedAt > tc.checkedAt) ? oc : tc;
        const notifiedForWinner =
          oc.notifiedOutcome === winner.status
            ? oc
            : tc.notifiedOutcome === winner.status
              ? tc
              : null;
        const latestAutoCheckedAt =
          oc.lastAutoCheckedAt && tc.lastAutoCheckedAt
            ? oc.lastAutoCheckedAt > tc.lastAutoCheckedAt
              ? oc.lastAutoCheckedAt
              : tc.lastAutoCheckedAt
            : oc.lastAutoCheckedAt ?? tc.lastAutoCheckedAt ?? null;

        await tx.allotmentCheck.update({
          where: { id: tc.id },
          data: {
            status: winner.status,
            allottedQuantity: winner.allottedQuantity,
            hasApplied: winner.status === AllotmentStatus.ALLOTTED || oc.hasApplied || tc.hasApplied,
            latestAttemptStatus: winner.latestAttemptStatus,
            source: winner.source,
            checkedAt: winner.checkedAt,
            errorCode: winner.errorCode,
            diagnosticMessage: winner.diagnosticMessage,
            notifiedOutcome: notifiedForWinner?.notifiedOutcome ?? null,
            notifiedAt: notifiedForWinner?.notifiedAt ?? null,
            consecutiveNotAllotted:
              winner.status === AllotmentStatus.NOT_ALLOTTED
                ? Math.max(oc.consecutiveNotAllotted ?? 0, tc.consecutiveNotAllotted ?? 0)
                : 0,
            lastAutoCheckedAt: latestAutoCheckedAt,
          },
        });
        await tx.allotmentCheck.delete({ where: { id: oc.id } });
      }

      await tx.allotmentHistory.updateMany({ where: { ipoId: orphan.id }, data: { ipoId: target.id } });
      await tx.notification.updateMany({ where: { ipoId: orphan.id }, data: { ipoId: target.id } });
      // Release the unique externalId before moving it onto the scheduled row.
      await tx.iPO.update({ where: { id: orphan.id }, data: { externalId: null, isActive: false } });
      await tx.iPO.update({ where: { id: target.id }, data: identity });
    });

    this.logger.log(
      `Merged undated duplicate IPO "${orphan.name}" (${orphan.id}) into scheduled "${target.name}" (${target.id}) for ${identity.registrar}:${identity.externalId}`,
    );
  }

  /**
   * Dynamically fetch live IPO catalogues from KFintech and MUFG Intime portals.
   */
  async syncDynamicCatalogues() {
    const [mufgIpos, kfinIpos] = await Promise.all([
      this.peekService.discoverMufgIpos(),
      this.peekService.discoverKFintechIpos(),
    ]);

    const allDiscovered = [...mufgIpos, ...kfinIpos];
    if (allDiscovered.length > 0) {
      this.lastRegistrarSyncAt = Date.now();
    }
    const existing = await this.prisma.iPO.findMany();

    for (const item of allDiscovered) {
      const cleanedName = cleanRegistrarIssueName(item.name);
      const slug = cleanedName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

      try {
        const itemKey = companyKey(cleanedName);
        const byExternalId = existing.find((ipo) =>
          ipo.registrar === item.registrar && ipo.externalId === item.externalId,
        );
        const nameCandidates = existing.filter(
          (ipo) => ipo.id !== byExternalId?.id && ipo.isActive && companyKey(ipo.name) === itemKey,
        );
        const scheduledByName = nameCandidates.find((ipo) => this.hasSchedule(ipo));
        const byName = scheduledByName ?? nameCandidates[0];
        const identity = {
          externalId: item.externalId,
          registrar: item.registrar,
          officialVerificationUrl: item.officialVerificationUrl,
        };
        if (
          byExternalId &&
          !this.hasSchedule(byExternalId) &&
          scheduledByName &&
          (!scheduledByName.externalId || scheduledByName.externalId === item.externalId)
        ) {
          await this.mergeDuplicateIpoIntoScheduled(byExternalId, scheduledByName, identity);
          byExternalId.externalId = null;
          byExternalId.isActive = false;
          Object.assign(scheduledByName, identity);
        } else {
          const match = byExternalId ?? byName;
          if (match) {
            await this.prisma.iPO.update({ where: { id: match.id }, data: identity });
            Object.assign(match, identity);
          } else {
            const created = await this.prisma.iPO.create({ data: {
              ...identity, name: cleanedName, slug,
              issueType: item.issueType === 'SME' ? IssueType.SME : IssueType.MAINBOARD,
              isActive: true,
            } });
            existing.push(created);
          }
        }
      } catch (err: any) {
        this.logger.warn(`Registrar identity sync failed for ${item.name} (${item.registrar}:${item.externalId}): ${err?.code ?? err?.message ?? 'unknown error'}`);
      }
    }
  }

  private async resolveTargetPans(userId: string, panId?: string): Promise<{
    allPans: SavedPanSummary[];
    targetPans: SavedPanSummary[];
  }> {
    const allPans = await this.prisma.savedPan.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, label: true, panMasked: true },
    });

    if (!panId) {
      return { allPans, targetPans: allPans };
    }

    const selected = allPans.find((p) => p.id === panId);
    if (!selected) {
      throw new NotFoundException('PAN card not found on your account');
    }

    return { allPans, targetPans: [selected] };
  }

  private formatPanCheck(pan: SavedPanSummary, check?: CheckLike) {
    const isAllotted = check?.status === AllotmentStatus.ALLOTTED;
    const hasApplied = isAllotted || (check?.hasApplied ?? false);

    return {
      panId: pan.id,
      label: pan.label,
      panMasked: pan.panMasked,
      hasApplied,
      status: isAllotted
        ? AllotmentStatus.ALLOTTED
        : hasApplied
          ? (check?.status || AllotmentStatus.PENDING)
          : 'NOT_APPLIED',
      allottedQuantity: check?.allottedQuantity ?? null,
      latestAttemptStatus: check?.latestAttemptStatus || null,
      source: check?.source || null,
      lastCheckedAt: check?.checkedAt || null,
      errorCode: check?.errorCode || null,
      diagnosticMessage: check?.diagnosticMessage || null,
    };
  }

  private aggregateChecks(checks: CheckLike[]) {
    const appliedChecks = checks.filter(
      (c) => c.status === AllotmentStatus.ALLOTTED || c.hasApplied,
    );
    const allottedChecks = checks.filter((c) => c.status === AllotmentStatus.ALLOTTED);
    const hasApplied = appliedChecks.length > 0;
    const appliedPanCount = appliedChecks.length;
    const allottedPanCount = allottedChecks.length;

    const allottedQuantity = allottedChecks.length === 0
      ? null
      : allottedChecks.some((c) => c.allottedQuantity != null)
        ? allottedChecks.reduce((sum, c) => sum + (c.allottedQuantity ?? 0), 0)
        : null;

    let status: AllotmentStatus | 'NOT_APPLIED' = 'NOT_APPLIED';
    if (allottedChecks.length > 0) {
      status = AllotmentStatus.ALLOTTED;
    } else if (hasApplied) {
      if (appliedChecks.some((c) => c.status === AllotmentStatus.PENDING)) {
        status = AllotmentStatus.PENDING;
      } else if (appliedChecks.some((c) => c.status === AllotmentStatus.LOOKUP_FAILED)) {
        status = AllotmentStatus.LOOKUP_FAILED;
      } else if (appliedChecks.some((c) => c.status === AllotmentStatus.NOT_SUPPORTED)) {
        status = AllotmentStatus.NOT_SUPPORTED;
      } else {
        status = AllotmentStatus.NOT_ALLOTTED;
      }
    }

    const latestCheck = appliedChecks
      .slice()
      .sort((a, b) => b.checkedAt.getTime() - a.checkedAt.getTime())[0] ?? null;

    const diagnosticMessage = status === AllotmentStatus.ALLOTTED
      ? (allottedChecks[0]?.diagnosticMessage ?? null)
      : status === AllotmentStatus.LOOKUP_FAILED
        ? (appliedChecks.find((c) => c.status === AllotmentStatus.LOOKUP_FAILED)?.diagnosticMessage ?? null)
        : (latestCheck?.diagnosticMessage ?? null);

    return {
      hasApplied,
      appliedPanCount,
      allottedPanCount,
      status,
      allottedQuantity,
      latestAttemptStatus: latestCheck?.latestAttemptStatus || null,
      lastCheckedAt: latestCheck?.checkedAt || null,
      diagnosticMessage,
    };
  }

  /**
   * List recent IPOs with the authenticated user's allotment statuses across saved PANs.
   */
  async listIpos(
    userId: string,
    filter?: { status?: string; issueType?: string; search?: string; panId?: string },
  ) {
    void this.catalogueService.refreshIfDue();
    const { targetPans } = await this.resolveTargetPans(userId, filter?.panId);
    const targetPanIds = targetPans.map((p) => p.id);
    const panMap = new Map(targetPans.map((p) => [p.id, p]));
    const panOrder = new Map(targetPans.map((p, idx) => [p.id, idx]));

    const whereClause: any = { isActive: true };

    if (filter?.issueType && (filter.issueType === 'MAINBOARD' || filter.issueType === 'SME')) {
      whereClause.issueType = filter.issueType as IssueType;
    }

    if (filter?.search) {
      whereClause.name = { contains: filter.search.trim(), mode: 'insensitive' };
    }

    const ipos = await this.prisma.iPO.findMany({
      where: whereClause,
      orderBy: [
        { allotmentDate: 'desc' },
        { createdAt: 'desc' },
      ],
      include: targetPanIds.length > 0
        ? {
            checks: {
              where: { savedPanId: { in: targetPanIds } },
              select: {
                id: true,
                savedPanId: true,
                status: true,
                hasApplied: true,
                allottedQuantity: true,
                latestAttemptStatus: true,
                source: true,
                checkedAt: true,
                errorCode: true,
                diagnosticMessage: true,
              },
            },
          }
        : undefined,
    });

    const now = new Date();
    // Keep the legacy query parameter working, but with strict upcoming semantics.
    const lifecycle = filter?.issueType === 'UPCOMING' ? 'UPCOMING' : filter?.status;
    const matching = ipos.filter((ipo) =>
      !['OPEN', 'CLOSED', 'UPCOMING'].includes(lifecycle ?? '') || ipoLifecycle(ipo, now) === lifecycle,
    );
    matching.sort((a, b) => {
      const date = (ipo: typeof a) => lifecycle === 'UPCOMING'
        ? biddingTime(ipo.openDate, 10)?.getTime()
        : biddingTime(ipo.closeDate, ipo.issueType === 'SME' ? 16 : 17)?.getTime()
          ?? ipo.listingDate?.getTime();
      const ascending = lifecycle === 'OPEN' || lifecycle === 'UPCOMING';
      const aTime = date(a) ?? (ascending ? Number.MAX_SAFE_INTEGER : 0);
      const bTime = date(b) ?? (ascending ? Number.MAX_SAFE_INTEGER : 0);
      return (ascending ? aTime - bTime : bTime - aTime) || a.name.localeCompare(b.name);
    });

    return matching.map((ipo) => {
      const checks = ((ipo.checks ?? []) as CheckLike[])
        .slice()
        .sort((a, b) => (panOrder.get(a.savedPanId) ?? 0) - (panOrder.get(b.savedPanId) ?? 0));
      const agg = this.aggregateChecks(checks);
      const panChecks = checks
        .filter((c) => c.status === AllotmentStatus.ALLOTTED || c.hasApplied)
        .map((c) => this.formatPanCheck(panMap.get(c.savedPanId)!, c));
      const lifecycleStatus = ipoLifecycle(ipo, now);

      return {
        id: ipo.id,
        externalId: ipo.externalId,
        name: ipo.name,
        slug: ipo.slug,
        issueType: ipo.issueType,
        isUpcoming: lifecycleStatus === 'UPCOMING',
        lifecycleStatus,
        biddingOpensAt: biddingTime(ipo.openDate, 10),
        biddingClosesAt: biddingTime(ipo.closeDate, ipo.issueType === 'SME' ? 16 : 17),
        openDate: ipo.openDate,
        closeDate: ipo.closeDate,
        priceBand: ipo.priceBand,
        issuePrice: ipo.issuePrice ?? this.extractIssuePrice(ipo.priceBand),
        listingPrice: ipo.listingPrice ?? null,
        currentPrice: ipo.currentPrice ?? null,
        symbol: ipo.symbol ?? null,
        lotSize: ipo.lotSize,
        issueSize: ipo.issueSize ?? null,
        gmpPrice: ipo.gmpPrice ?? null,
        gmpPercent: ipo.gmpPercent ?? null,
        gmpEstListingPrice: ipo.gmpEstListingPrice ?? null,
        gmpUpdatedAt: ipo.gmpUpdatedAt ?? null,
        gmpSource: ipo.gmpSource ?? null,
        subscription: this.extractSubscription(ipo.metadata),
        allotmentDate: ipo.allotmentDate,
        listingDate: ipo.listingDate,
        registrar: ipo.registrar,
        officialVerificationUrl: ipo.officialVerificationUrl || this.peekService.getOfficialRegistrarUrl(ipo.registrar),
        hasApplied: agg.hasApplied,
        appliedPanCount: agg.appliedPanCount,
        allottedPanCount: agg.allottedPanCount,
        status: agg.status,
        allottedQuantity: agg.allottedQuantity,
        latestAttemptStatus: agg.latestAttemptStatus,
        lastCheckedAt: agg.lastCheckedAt,
        diagnosticMessage: agg.diagnosticMessage,
        panChecks,
      };
    });
  }

  /**
   * Get single IPO details along with per-PAN allotment statuses and history for the user.
   */
  async getIpoDetails(id: string, userId: string, panId?: string) {
    const ipo = await this.prisma.iPO.findUnique({
      where: { id },
    });

    if (!ipo) {
      throw new NotFoundException('IPO not found');
    }

    const { allPans, targetPans } = await this.resolveTargetPans(userId, panId);
    const targetPanIds = targetPans.map((p) => p.id);
    const panMap = new Map(allPans.map((p) => [p.id, p]));

    let checks: CheckLike[] = [];
    let history: any[] = [];

    if (targetPanIds.length > 0) {
      const [rawChecks, rawHistory] = await Promise.all([
        this.prisma.allotmentCheck.findMany({
          where: {
            savedPanId: { in: targetPanIds },
            ipoId: ipo.id,
          },
        }),
        this.prisma.allotmentHistory.findMany({
          where: {
            savedPanId: { in: targetPanIds },
            ipoId: ipo.id,
          },
          orderBy: { timestamp: 'desc' },
          take: 50,
        }),
      ]);

      checks = rawChecks;
      history = rawHistory.map((item) => {
        const pan = panMap.get(item.savedPanId);
        return {
          ...item,
          panMasked: pan?.panMasked ?? null,
          panLabel: pan?.label ?? null,
        };
      });
    }

    const checkByPan = new Map(checks.map((c) => [c.savedPanId, c]));
    const panChecks = targetPans.map((pan) =>
      this.formatPanCheck(pan, checkByPan.get(pan.id)),
    );
    const agg = this.aggregateChecks(checks);

    return {
      ipo: {
        ...ipo,
        lifecycleStatus: ipoLifecycle(ipo),
        biddingOpensAt: biddingTime(ipo.openDate, 10),
        biddingClosesAt: biddingTime(ipo.closeDate, ipo.issueType === 'SME' ? 16 : 17),
        issuePrice: ipo.issuePrice ?? this.extractIssuePrice(ipo.priceBand),
        listingPrice: ipo.listingPrice ?? null,
        currentPrice: ipo.currentPrice ?? null,
        symbol: ipo.symbol ?? null,
        issueSize: ipo.issueSize ?? null,
        gmpPrice: ipo.gmpPrice ?? null,
        gmpPercent: ipo.gmpPercent ?? null,
        gmpEstListingPrice: ipo.gmpEstListingPrice ?? null,
        gmpUpdatedAt: ipo.gmpUpdatedAt ?? null,
        gmpSource: ipo.gmpSource ?? null,
        subscription: this.extractSubscription(ipo.metadata),
        financials: this.extractFinancials(ipo.metadata),
        officialVerificationUrl: ipo.officialVerificationUrl || this.peekService.getOfficialRegistrarUrl(ipo.registrar),
      },
      userPans: allPans.map((pan) => ({ id: pan.id, label: pan.label, masked: pan.panMasked })),
      panChecks,
      currentCheck: agg.hasApplied
        ? {
            status: agg.status,
            hasApplied: agg.hasApplied,
            allottedQuantity: agg.allottedQuantity,
            latestAttemptStatus: agg.latestAttemptStatus,
            checkedAt: agg.lastCheckedAt,
            diagnosticMessage: agg.diagnosticMessage,
            appliedPanCount: agg.appliedPanCount,
            allottedPanCount: agg.allottedPanCount,
          }
        : null,
      hasApplied: agg.hasApplied,
      appliedPanCount: agg.appliedPanCount,
      allottedPanCount: agg.allottedPanCount,
      history,
    };
  }

  private async upsertAppliedStateForPan(
    tx: Prisma.TransactionClient,
    savedPanId: string,
    ipoId: string,
    existingCheck: { status: AllotmentStatus; hasApplied: boolean } | undefined,
    wantApplied: boolean,
  ) {
    if (existingCheck?.status === AllotmentStatus.ALLOTTED) {
      return;
    }

    if (existingCheck && existingCheck.hasApplied === wantApplied) {
      return;
    }

    if (existingCheck) {
      const shouldReset =
        !wantApplied || existingCheck.status === AllotmentStatus.NOT_ALLOTTED;
      await tx.allotmentCheck.update({
        where: { savedPanId_ipoId: { savedPanId, ipoId } },
        data: {
          hasApplied: wantApplied,
          status: wantApplied
            ? (existingCheck.status === AllotmentStatus.NOT_ALLOTTED ? AllotmentStatus.PENDING : existingCheck.status)
            : AllotmentStatus.PENDING,
          ...(shouldReset
            ? {
                consecutiveNotAllotted: 0,
                notifiedOutcome: null,
                notifiedAt: null,
              }
            : {}),
        },
      });
    } else if (wantApplied) {
      await tx.allotmentCheck.create({
        data: {
          savedPanId,
          ipoId,
          hasApplied: true,
          status: AllotmentStatus.PENDING,
          source: 'MANUAL_APPLIED',
        },
      });
    }
  }

  /**
   * Toggle or set applied state for one or multiple saved PANs on an IPO.
   * Confirmed ALLOTTED PANs cannot be un-applied.
   */
  async toggleApplied(ipoId: string, userId: string, dto?: ToggleAppliedDto) {
    const ipo = await this.prisma.iPO.findUnique({ where: { id: ipoId } });
    if (!ipo) {
      throw new NotFoundException('IPO not found');
    }

    return this.prisma.$transaction(async (tx) => {
      await lockUser(tx, userId);

      const savedPans = await tx.savedPan.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
        select: { id: true, label: true, panMasked: true },
      });
      if (savedPans.length === 0) {
        throw new BadRequestException('Please add a PAN card before marking applied IPOs');
      }

      const panIds = savedPans.map((p) => p.id);
      const existingChecks = await tx.allotmentCheck.findMany({
        where: { savedPanId: { in: panIds }, ipoId: ipo.id },
      });
      const checkByPan = new Map(existingChecks.map((c) => [c.savedPanId, c]));

      if (dto?.selectedPanIds !== undefined) {
        const validSet = new Set(panIds);
        for (const id of dto.selectedPanIds) {
          if (!validSet.has(id)) {
            throw new NotFoundException('PAN card not found on your account');
          }
        }
        const selectedSet = new Set(dto.selectedPanIds);
        for (const pan of savedPans) {
          const existing = checkByPan.get(pan.id);
          await this.upsertAppliedStateForPan(tx, pan.id, ipo.id, existing, selectedSet.has(pan.id));
        }
      } else if (dto?.panId) {
        const targetPan = savedPans.find((p) => p.id === dto.panId);
        if (!targetPan) {
          throw new NotFoundException('PAN card not found on your account');
        }
        const existing = checkByPan.get(targetPan.id);
        if (existing?.status === AllotmentStatus.ALLOTTED) {
          return {
            success: true,
            panId: targetPan.id,
            hasApplied: true,
            status: AllotmentStatus.ALLOTTED,
            message: 'This IPO is confirmed ALLOTTED for this PAN and will always remain applied.',
          };
        }
        const nextApplied = dto.applied ?? !(existing?.hasApplied ?? false);
        await this.upsertAppliedStateForPan(tx, targetPan.id, ipo.id, existing, nextApplied);
      } else {
        // No panId specified: toggle single PAN, or toggle all non-allotted PANs
        const allApplied = savedPans.every((p) => {
          const c = checkByPan.get(p.id);
          return c?.status === AllotmentStatus.ALLOTTED || (c?.hasApplied ?? false);
        });
        const nextApplied = dto?.applied ?? !allApplied;
        for (const pan of savedPans) {
          await this.upsertAppliedStateForPan(tx, pan.id, ipo.id, checkByPan.get(pan.id), nextApplied);
        }
      }

      const panOrder = new Map(savedPans.map((p, idx) => [p.id, idx]));
      const updatedChecks = await tx.allotmentCheck.findMany({
        where: { savedPanId: { in: panIds }, ipoId: ipo.id },
      });
      updatedChecks.sort(
        (a, b) => (panOrder.get(a.savedPanId) ?? 0) - (panOrder.get(b.savedPanId) ?? 0),
      );
      const updatedMap = new Map(updatedChecks.map((c) => [c.savedPanId, c]));
      const agg = this.aggregateChecks(updatedChecks);
      const panChecks = updatedChecks
        .filter((c) => c.status === AllotmentStatus.ALLOTTED || c.hasApplied)
        .map((c) => {
          const pan = savedPans.find((p) => p.id === c.savedPanId)!;
          return this.formatPanCheck(pan, c);
        });

      if (dto?.panId) {
        const singleCheck = updatedMap.get(dto.panId);
        const singleApplied = singleCheck?.status === AllotmentStatus.ALLOTTED || (singleCheck?.hasApplied ?? false);
        return {
          success: true,
          panId: dto.panId,
          hasApplied: singleApplied,
          status: singleCheck?.status === AllotmentStatus.ALLOTTED
            ? AllotmentStatus.ALLOTTED
            : singleApplied
              ? (singleCheck?.status || AllotmentStatus.PENDING)
              : 'NOT_APPLIED',
          aggregatedHasApplied: agg.hasApplied,
          aggregatedStatus: agg.status,
          appliedPanCount: agg.appliedPanCount,
          allottedPanCount: agg.allottedPanCount,
          panChecks,
        };
      }

      return {
        success: true,
        hasApplied: agg.hasApplied,
        status: agg.status,
        appliedPanCount: agg.appliedPanCount,
        allottedPanCount: agg.allottedPanCount,
        panChecks,
      };
    });
  }

  /**
   * Triggers background sync of stock exchange listing prices for all active IPOs.
   */
  async syncListingPrices() {
    return this.marketPriceService.syncListingPrices();
  }

  /**
   * Dashboard summary counts across all saved PANs or a specific selected PAN.
   */
  async getDashboardSummary(userId: string, panId?: string) {
    const { allPans, targetPans } = await this.resolveTargetPans(userId, panId);

    if (allPans.length === 0) {
      return {
        hasPan: false,
        panCount: 0,
        selectedPanId: null,
        maskedPan: null,
        pans: [],
        panSummaries: [],
        counts: {
          allotted: 0,
          notAllotted: 0,
          pending: 0,
          lookupFailed: 0,
          notSupported: 0,
          total: 0,
        },
        lastScanAt: null,
        activeJob: null,
      };
    }

    const allPanIds = allPans.map((p) => p.id);
    const targetSet = new Set(targetPans.map((p) => p.id));

    const [allChecks, activeJob] = await Promise.all([
      this.prisma.allotmentCheck.findMany({
        where: { savedPanId: { in: allPanIds }, ipo: { isActive: true } },
        select: {
          savedPanId: true,
          status: true,
          hasApplied: true,
          checkedAt: true,
        },
      }),
      this.prisma.refreshJob.findFirst({
        where: {
          userId,
          status: { in: ['QUEUED', 'IN_PROGRESS'] },
        },
        orderBy: { startedAt: 'desc' },
      }),
    ]);

    const perPanStats = new Map<
      string,
      {
        allottedCount: number;
        notAllottedCount: number;
        pendingCount: number;
        lastScanAt: Date | null;
      }
    >();
    for (const pan of allPans) {
      perPanStats.set(pan.id, {
        allottedCount: 0,
        notAllottedCount: 0,
        pendingCount: 0,
        lastScanAt: null,
      });
    }

    let allottedCount = 0;
    let notAllottedCount = 0;
    let pendingCount = 0;
    let lastScanAt: Date | null = null;

    for (const check of allChecks) {
      const stat = perPanStats.get(check.savedPanId);
      const isAllotted = check.status === AllotmentStatus.ALLOTTED;
      const isNotAllotted =
        check.hasApplied && check.status === AllotmentStatus.NOT_ALLOTTED;
      const isPending = check.hasApplied && !isAllotted && !isNotAllotted;

      if (stat) {
        if (isAllotted) stat.allottedCount++;
        else if (isNotAllotted) stat.notAllottedCount++;
        else if (isPending) stat.pendingCount++;
        if (check.checkedAt && (!stat.lastScanAt || check.checkedAt > stat.lastScanAt)) {
          stat.lastScanAt = check.checkedAt;
        }
      }

      if (targetSet.has(check.savedPanId)) {
        if (isAllotted) allottedCount++;
        else if (isNotAllotted) notAllottedCount++;
        else if (isPending) pendingCount++;
        if (check.checkedAt && (!lastScanAt || check.checkedAt > lastScanAt)) {
          lastScanAt = check.checkedAt;
        }
      }
    }

    const panSummaries = allPans.map((pan) => {
      const stat = perPanStats.get(pan.id)!;
      return {
        panId: pan.id,
        label: pan.label,
        panMasked: pan.panMasked,
        allottedCount: stat.allottedCount,
        notAllottedCount: stat.notAllottedCount,
        pendingCount: stat.pendingCount,
        lastScanAt: stat.lastScanAt,
      };
    });

    const selectedPan = panId ? targetPans[0] : null;
    const maskedPan = selectedPan
      ? selectedPan.panMasked
      : allPans.length === 1
        ? allPans[0].panMasked
        : `${allPans.length} PANs`;

    return {
      hasPan: true,
      panCount: allPans.length,
      selectedPanId: selectedPan?.id ?? null,
      maskedPan,
      pans: allPans.map((p) => ({ id: p.id, label: p.label, panMasked: p.panMasked })),
      panSummaries,
      counts: {
        allotted: allottedCount,
        notAllotted: notAllottedCount,
        pending: pendingCount,
        lookupFailed: 0,
        notSupported: 0,
        total: allottedCount + notAllottedCount + pendingCount,
      },
      lastScanAt,
      activeJob: activeJob
        ? {
            id: activeJob.id,
            status: activeJob.status,
            totalIpos: activeJob.totalIpos,
            processedIpos: activeJob.processedIpos,
            startedAt: activeJob.startedAt,
          }
        : null,
    };
  }
}
