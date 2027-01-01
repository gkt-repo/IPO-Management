import { Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { IpoArchiveService } from './ipo-archive.service';
import {
  IpoGuruFetchTarget,
  IpoGuruSubscriptionService,
  matchIpoGuruSubscription,
} from './ipoguru-subscription.service';
import {
  canReplaceSubscription,
  CatalogueIssue,
  companyKey,
  enrichGroww,
  IposMarketsDemand,
  mergeIssues,
  mergeSubscriptionDemand,
  parseGroww,
  parseIposMarketsSubscription,
  parseNse,
  parseNseCategorySubscription,
  SubscriptionSnapshot,
} from './catalogue-parser';
import { biddingTime, ipoLifecycle, istDayKey } from './ipo-lifecycle';

const INTERVAL_MS = 15 * 60_000;
const DAY_MS = 86_400_000;
const RECENTLY_CLOSED_MS = 14 * DAY_MS;
// Exchanges keep reconciling consolidated ASBA/UPI bids for ~2h after bidding closes
// (observed NSE updateTime = 19:00 IST vs 17:00 IST close), so wait 6h before freezing.
const FINALIZE_AFTER_CLOSE_MS = 6 * 3_600_000;
const MAX_DETAIL_REQUESTS = 24;
const MAX_SUBSCRIPTION_REQUESTS = 16;
const MAX_IPOS_MARKETS_REQUESTS = 16;
const IST_OFFSET_MS = 330 * 60_000;
const SNAPSHOT_3PM_START_MIN_IST = 14 * 60 + 50; // 14:50 IST
const SNAPSHOT_3PM_END_MIN_IST = 15 * 60 + 25; // 15:25 IST
const SNAPSHOT_3PM_TARGET_MIN_IST = 15 * 60; // 15:00 IST

function subSourceRank(source?: string): number {
  if (source === 'NSE') return 4;
  if (source === 'IPOGURU') return 3;
  if (source === 'IPOS_MARKETS') return 2;
  return 1;
}

function hasCategoryTimes(sub?: SubscriptionSnapshot): boolean {
  return !!sub && sub.categories.some((c) => c.key === 'QIB' || c.key === 'NII' || c.key === 'RETAIL');
}

function next3pmSnapshot(
  prevRaw: unknown,
  candidate: SubscriptionSnapshot | undefined,
  closeDate: Date,
  now: Date,
): Record<string, unknown> | undefined {
  if (!candidate) return undefined;
  const closeDayKey = istDayKey(closeDate);
  if (istDayKey(now) !== closeDayKey) return undefined;
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const minuteOfDay = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  if (minuteOfDay < SNAPSHOT_3PM_START_MIN_IST || minuteOfDay > SNAPSHOT_3PM_END_MIN_IST) {
    return undefined;
  }

  const candDist = Math.abs(minuteOfDay - SNAPSHOT_3PM_TARGET_MIN_IST);
  const prev = prevRaw && typeof prevRaw === 'object' && !Array.isArray(prevRaw)
    ? (prevRaw as { closeDate?: string; source?: string; capturedAt?: string })
    : undefined;
  if (prev && prev.closeDate === closeDayKey) {
    const prevRank = subSourceRank(prev.source);
    const candRank = subSourceRank(candidate.source);
    if (candRank < prevRank) return undefined;
    if (candRank === prevRank && prev.capturedAt) {
      const prevMs = Date.parse(prev.capturedAt);
      if (Number.isFinite(prevMs)) {
        const prevIst = new Date(prevMs + IST_OFFSET_MS);
        const prevDist = Math.abs(prevIst.getUTCHours() * 60 + prevIst.getUTCMinutes() - SNAPSHOT_3PM_TARGET_MIN_IST);
        if (candDist >= prevDist) return undefined;
      }
    }
  }

  return {
    ...candidate,
    final: false,
    closeDate: closeDayKey,
    capturedAt: now.toISOString(),
  };
}

@Injectable()
export class CatalogueService implements OnModuleDestroy {
  private readonly logger = new Logger(CatalogueService.name);
  private timer?: ReturnType<typeof setInterval>;
  private inFlight?: Promise<void>;
  private lastAttempt = 0;
  private status: { lastSuccessAt: string | null; sources: string[]; errors: string[]; updated: number } = {
    lastSuccessAt: null, sources: [], errors: [], updated: 0,
  };

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly archive?: IpoArchiveService,
    @Optional() private readonly ipoGuruSubscription?: IpoGuruSubscriptionService,
  ) {}

  start() {
    this.timer ??= setInterval(() => { void this.refreshIfDue(); }, INTERVAL_MS);
    this.timer.unref();
    return this.refreshIfDue();
  }

  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
  getStatus() {
    return {
      ...this.status,
      isRefreshing: !!this.inFlight,
      ...(this.ipoGuruSubscription ? { ipoGuruSubscription: this.ipoGuruSubscription.getCachedStatus() } : {}),
    };
  }

  refreshIfDue(force = false): Promise<void> {
    if (this.inFlight) return this.inFlight;
    if (!force && Date.now() - this.lastAttempt < INTERVAL_MS) return Promise.resolve();
    this.lastAttempt = Date.now();
    this.inFlight = this.sync().catch((error) => {
      this.status.errors = [`Catalogue refresh failed: ${error.message}`];
      this.logger.warn(this.status.errors[0]);
    }).finally(() => { this.inFlight = undefined; });
    return this.inFlight;
  }

  private async text(url: string): Promise<string> {
    const headers: Record<string, string> = {
      'User-Agent': 'Mozilla/5.0',
      Accept: 'application/json,text/html',
    };
    if (/nseindia\.(?:com|in)/i.test(url)) {
      headers.Referer = 'https://www.nseindia.in/';
    }
    const response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = await response.text();
    if (body.length > 5_000_000) throw new Error('Unexpectedly large catalogue response');
    return body;
  }

  private async fetchIposMarketsDemand(symbol: string, now: Date): Promise<IposMarketsDemand | undefined> {
    const response = await fetch(
      `https://ipos.markets/api/v1/subscription/${encodeURIComponent(symbol.toUpperCase())}.json`,
      {
        headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
        signal: AbortSignal.timeout(12_000),
      },
    );
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = await response.text();
    if (body.length > 1_000_000) throw new Error('Unexpectedly large ipos.markets response');
    return parseIposMarketsSubscription(JSON.parse(body), now);
  }

  async sync(): Promise<void> {
    const sources = [
      { url: 'https://groww.in/ipo', parse: parseGroww },
      { url: 'https://www.nseindia.in/api/public-past-issues', parse: (s: string, u: string) => parseNse(JSON.parse(s), u) },
      { url: 'https://www.nseindia.in/api/ipo-current-issue', parse: (s: string, u: string) => parseNse(JSON.parse(s), u) },
      { url: 'https://www.nseindia.in/api/all-upcoming-issues?category=ipo', parse: (s: string, u: string) => parseNse(JSON.parse(s), u) },
    ];
    const results = await Promise.allSettled(sources.map(async ({ url, parse }) => parse(await this.text(url), url)));
    const issues: CatalogueIssue[] = [];
    const succeeded: string[] = [], errors: string[] = [];
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') { issues.push(...result.value); succeeded.push(sources[index].url); }
      else errors.push(`${sources[index].url}: ${result.reason.message}`);
    });
    if (!issues.length) throw new Error(errors.join('; ') || 'Sources returned no valid schedules');

    const existing = await this.prisma.iPO.findMany();
    const byName = new Map(existing.map((ipo) => [companyKey(ipo.name), ipo]));
    const bySymbol = new Map<string, typeof existing[number]>();
    for (const ipo of existing) {
      const meta = ipo.metadata as any;
      if (meta?.catalogue?.exchangeSymbol) bySymbol.set(meta.catalogue.exchangeSymbol, ipo);
      if (ipo.symbol) bySymbol.set(ipo.symbol.replace(/\.(NS|BO)$/, ''), ipo);
    }
    const candidates = mergeIssues(issues).filter((issue) =>
      issue.closeDate.getTime() >= Date.now() - 120 * DAY_MS || byName.has(companyKey(issue.name)) || bySymbol.has(issue.exchangeSymbol),
    );
    const now = new Date();
    const nowMs = now.getTime();
    // Refresh a bounded number of detail pages. Existing wrong schedules and
    // current issues go first; successful details are reused for one day.
    candidates.sort((a, b) => Number(byName.has(companyKey(b.name))) - Number(byName.has(companyKey(a.name))) || b.closeDate.getTime() - a.closeDate.getTime());
    let detailRequests = 0, subscriptionRequests = 0, iposMarketsRequests = 0, updated = 0;

    interface PreparedCandidate {
      issue: CatalogueIssue;
      old: typeof existing[number] | undefined;
      metadata: any;
      previousCatalogue: any;
      prevSub: SubscriptionSnapshot | undefined;
      preserveExchangeSchedule: boolean;
      lifecycle: ReturnType<typeof ipoLifecycle>;
      changedSchedule: boolean | undefined;
      closesAtMs: number | undefined;
      canFinalize: boolean;
      needsSubscription: boolean;
      searchId: string | undefined;
      hasValidSearchId: boolean;
      needsGrowwMetadata: boolean;
      nseSub: SubscriptionSnapshot | undefined;
      iposMarketsDemand: IposMarketsDemand | undefined;
      attemptedSubFetch: boolean;
    }

    const prepared: PreparedCandidate[] = [];
    const ipoGuruTargets: IpoGuruFetchTarget[] = [];
    const todayIstKey = istDayKey(now);

    for (let issue of candidates) {
      const old = byName.get(companyKey(issue.name)) ?? bySymbol.get(issue.exchangeSymbol);
      const metadata = (old?.metadata && typeof old.metadata === 'object' && !Array.isArray(old.metadata) ? old.metadata : {}) as any;
      const previousCatalogue = metadata.catalogue;
      const prevSub = (metadata.subscription && typeof metadata.subscription === 'object'
        ? metadata.subscription
        : undefined) as SubscriptionSnapshot | undefined;

      const preserveExchangeSchedule = !issue.exchangeVerified && old?.openDate && old?.closeDate &&
        (previousCatalogue?.exchangeVerified === true ||
          /^https:\/\/www\.nseindia\.(?:com|in)\//.test(previousCatalogue?.source ?? ''));
      if (preserveExchangeSchedule) {
        issue = { ...issue, issueType: old.issueType, openDate: old.openDate!, closeDate: old.closeDate!,
          listingDate: old.listingDate ?? issue.listingDate,
          allotmentDate: old.allotmentDate ?? issue.allotmentDate };
      }

      const lifecycle = ipoLifecycle(issue, now);
      const changedSchedule = old && (old.openDate?.getTime() !== issue.openDate.getTime() || old.closeDate?.getTime() !== issue.closeDate.getTime());
      const closesAtMs = biddingTime(issue.closeDate, issue.issueType === 'SME' ? 16 : 17)?.getTime();
      const canFinalize = lifecycle === 'CLOSED' && closesAtMs !== undefined && nowMs >= closesAtMs + FINALIZE_AFTER_CLOSE_MS;
      const isRecentlyClosed = lifecycle === 'CLOSED' && issue.closeDate.getTime() >= nowMs - RECENTLY_CLOSED_MS;
      const subAttemptRaw = metadata.catalogue?.subCheckedAt ?? prevSub?.checkedAt;
      const lastSubAttemptMs = subAttemptRaw ? Date.parse(subAttemptRaw) : NaN;
      const elapsedSinceSubAttempt = Number.isFinite(lastSubAttemptMs) ? nowMs - lastSubAttemptMs : Infinity;
      const needsSubscription =
        (lifecycle === 'OPEN' && (elapsedSinceSubAttempt >= INTERVAL_MS || prevSub?.final === true)) ||
        (isRecentlyClosed && !canFinalize && (elapsedSinceSubAttempt >= INTERVAL_MS || prevSub?.final === true)) ||
        (isRecentlyClosed && canFinalize && (
          (prevSub && !prevSub.final && elapsedSinceSubAttempt >= INTERVAL_MS) ||
          (!prevSub && elapsedSinceSubAttempt >= DAY_MS)
        ));

      const searchId = issue.searchId ?? metadata.catalogue?.searchId ?? undefined;
      const hasValidSearchId = !!searchId && /^[a-z0-9-]+$/.test(searchId);
      const needsGrowwMetadata =
        !metadata.catalogue?.detailsCheckedAt ||
        nowMs - Date.parse(metadata.catalogue.detailsCheckedAt) > DAY_MS ||
        (old?.issueSize == null && !metadata.catalogue?.issueSizeChecked) ||
        (!metadata.financials && !metadata.catalogue?.financialsChecked);

      let nseSub: SubscriptionSnapshot | undefined;
      let iposMarketsDemand: IposMarketsDemand | undefined;
      let attemptedSubFetch = false;
      const hasValidSymbol = /^[A-Z0-9&-]{1,25}$/i.test(issue.exchangeSymbol);
      if (needsSubscription && issue.issueType === 'MAINBOARD' && (issue.exchangeVerified || preserveExchangeSchedule) &&
          hasValidSymbol && subscriptionRequests < MAX_SUBSCRIPTION_REQUESTS) {
        subscriptionRequests++;
        attemptedSubFetch = true;
        try {
          const body = await this.text(`https://www.nseindia.in/api/ipo-active-category?symbol=${encodeURIComponent(issue.exchangeSymbol)}`);
          nseSub = parseNseCategorySubscription(JSON.parse(body), now);
        } catch (error) {
          errors.push(`Subscription ${issue.exchangeSymbol}: ${error.message}`);
        }
      }

      if (needsSubscription && hasValidSymbol && iposMarketsRequests < MAX_IPOS_MARKETS_REQUESTS) {
        iposMarketsRequests++;
        try {
          iposMarketsDemand = await this.fetchIposMarketsDemand(issue.exchangeSymbol, now);
          if (iposMarketsDemand?.subscription) attemptedSubFetch = true;
        } catch (error) {
          errors.push(`ipos.markets ${issue.exchangeSymbol}: ${error.message}`);
        }
      }

      if (needsSubscription && !nseSub) {
        ipoGuruTargets.push({
          board: issue.issueType === 'SME' ? 'SME' : 'MAINBOARD',
          status: lifecycle === 'OPEN' ? 'open' : 'closed',
          isClosingDay: istDayKey(issue.closeDate) === todayIstKey,
        });
      }

      prepared.push({
        issue, old, metadata, previousCatalogue, prevSub, preserveExchangeSchedule: !!preserveExchangeSchedule,
        lifecycle, changedSchedule, closesAtMs, canFinalize, needsSubscription,
        searchId, hasValidSearchId, needsGrowwMetadata, nseSub, iposMarketsDemand, attemptedSubFetch,
      });
    }

    const ipoGuruItems = this.ipoGuruSubscription && ipoGuruTargets.length
      ? await this.ipoGuruSubscription.fetchTargets(ipoGuruTargets, now)
      : [];

    for (const entry of prepared) {
      let { issue, old, attemptedSubFetch } = entry;
      const {
        metadata, previousCatalogue, prevSub, preserveExchangeSchedule,
        lifecycle, changedSchedule, closesAtMs, canFinalize, needsSubscription,
        searchId, hasValidSearchId, needsGrowwMetadata, nseSub, iposMarketsDemand,
      } = entry;

      const ipoGuruSub = needsSubscription && !nseSub
        ? matchIpoGuruSubscription(ipoGuruItems, {
            name: issue.name,
            exchangeSymbol: issue.exchangeSymbol,
            issueType: issue.issueType,
            openDate: issue.openDate,
            slug: old?.slug,
          })?.subscription
        : undefined;
      if (ipoGuruSub) attemptedSubFetch = true;

      const needsGrowwForSub =
        needsSubscription &&
        !nseSub &&
        !ipoGuruSub &&
        !hasCategoryTimes(iposMarketsDemand?.subscription);
      if (hasValidSearchId && detailRequests < MAX_DETAIL_REQUESTS && (needsGrowwMetadata || needsGrowwForSub)) {
        detailRequests++;
        if (needsGrowwForSub) attemptedSubFetch = true;
        try {
          const issueWithSearch = issue.searchId ? issue : { ...issue, searchId };
          issue = enrichGroww(issueWithSearch, await this.text(`https://groww.in/ipo/${searchId}`), now);
        } catch (error) { errors.push(`Details ${issue.exchangeSymbol}: ${error.message}`); }
      }

      old ??= byName.get(companyKey(issue.name));
      const fallbackMeta = (!prevSub && old?.metadata && typeof old.metadata === 'object' && !Array.isArray(old.metadata))
        ? (old.metadata as any)
        : undefined;
      const effectivePrevSub = prevSub ?? (fallbackMeta?.subscription && typeof fallbackMeta.subscription === 'object'
        ? fallbackMeta.subscription as SubscriptionSnapshot
        : undefined);
      let nextSub: SubscriptionSnapshot | undefined = (changedSchedule && lifecycle === 'UPCOMING') ? undefined : effectivePrevSub;
      if (nseSub) {
        nextSub = { ...nseSub, final: canFinalize };
      } else if (ipoGuruSub && canReplaceSubscription(nextSub, ipoGuruSub)) {
        nextSub = { ...ipoGuruSub, final: canFinalize };
      } else if (iposMarketsDemand?.subscription && canReplaceSubscription(nextSub, iposMarketsDemand.subscription)) {
        nextSub = { ...iposMarketsDemand.subscription, final: canFinalize };
      } else if (issue.subscription && canReplaceSubscription(nextSub, issue.subscription)) {
        nextSub = { ...issue.subscription, final: canFinalize };
      } else if (attemptedSubFetch && canFinalize && nextSub && !nextSub.final && closesAtMs !== undefined && nowMs >= closesAtMs + DAY_MS) {
        // Only auto-finalize a stale closed snapshot after we actually attempted a post-close fetch.
        nextSub = { ...nextSub, final: true };
      }

      if (nextSub && iposMarketsDemand) {
        nextSub = mergeSubscriptionDemand(nextSub, iposMarketsDemand);
      }

      const captured3pm = lifecycle === 'OPEN'
        ? next3pmSnapshot(metadata.subscriptionAt3pm, nextSub, issue.closeDate, now)
        : undefined;

      const demandMeta = iposMarketsDemand
        ? {
            source: iposMarketsDemand.source,
            symbol: iposMarketsDemand.symbol ?? null,
            asOf: iposMarketsDemand.asOf,
            final: iposMarketsDemand.final ?? null,
            basis: iposMarketsDemand.basis ?? null,
            totalOffered: iposMarketsDemand.totalOffered ?? null,
            totalBid: iposMarketsDemand.totalBid ?? null,
            totalTimes: iposMarketsDemand.totalTimes ?? null,
            totalApplications: iposMarketsDemand.totalApplications ?? null,
            categories: iposMarketsDemand.categories,
          }
        : undefined;

      const data = {
        issueType: issue.issueType, openDate: issue.openDate, closeDate: issue.closeDate,
        listingDate: issue.listingDate ?? (changedSchedule ? null : undefined),
        allotmentDate: issue.allotmentDate ?? (changedSchedule ? null : undefined),
        priceBand: issue.priceBand ?? (issue.issuePrice ? `₹${issue.issuePrice}` : undefined),
        issuePrice: issue.issuePrice, lotSize: issue.lotSize ?? (changedSchedule ? null : undefined),
        issueSize: issue.issueSize ?? (changedSchedule ? null : undefined),
        registrar: issue.registrar ?? old?.registrar ?? 'UNKNOWN',
        officialVerificationUrl: issue.officialVerificationUrl ?? old?.officialVerificationUrl ?? '',
        symbol: issue.exchangeVerified ? `${issue.exchangeSymbol}.NS` : undefined,
        // A confirmed future listing cannot have a traded listing price yet.
        ...(issue.listingDate && issue.listingDate > now ? { listingPrice: null, currentPrice: null } : {}),
        metadata: {
          ...metadata,
          catalogue: {
            ...metadata.catalogue,
            source: preserveExchangeSchedule ? previousCatalogue.source : issue.source,
            exchangeVerified: !!(issue.exchangeVerified || preserveExchangeSchedule),
            supplementalSource: preserveExchangeSchedule ? issue.source : null,
            exchangeSymbol: issue.exchangeSymbol,
            verifiedAt: preserveExchangeSchedule ? previousCatalogue.verifiedAt ?? null : now.toISOString(),
            detailsCheckedAt: issue.detailsCheckedAt ?? metadata.catalogue?.detailsCheckedAt ?? null,
            issueSizeChecked: issue.issueSizeChecked ?? metadata.catalogue?.issueSizeChecked ?? false,
            financialsChecked: issue.financialsChecked ?? metadata.catalogue?.financialsChecked ?? false,
            searchId: issue.searchId ?? metadata.catalogue?.searchId ?? null,
            subCheckedAt: attemptedSubFetch ? now.toISOString() : (metadata.catalogue?.subCheckedAt ?? null),
          },
          ...(nextSub ? { subscription: nextSub } : (changedSchedule && lifecycle === 'UPCOMING' ? { subscription: null } : {})),
          ...(captured3pm ? { subscriptionAt3pm: captured3pm } : (changedSchedule && lifecycle === 'UPCOMING' ? { subscriptionAt3pm: null } : {})),
          ...(demandMeta ? { subscriptionDemand: demandMeta } : {}),
          ...(issue.financials ? { financials: issue.financials } : {}),
        },
      };
      try {
        let savedId: string;
        if (old) {
          await this.prisma.iPO.update({ where: { id: old.id }, data });
          savedId = old.id;
        } else {
          const slug = issue.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
          const created = await this.prisma.iPO.create({ data: { ...data, name: issue.name, slug, isActive: true } });
          byName.set(companyKey(issue.name), created);
          bySymbol.set(issue.exchangeSymbol, created);
          savedId = created.id;
        }
        updated++;

        if (this.archive) {
          const shouldRecordSub =
            !!nextSub && (!!nseSub || !!ipoGuruSub || !!iposMarketsDemand?.subscription || !!issue.subscription || nextSub.final !== effectivePrevSub?.final);
          if (shouldRecordSub && nextSub) {
            try {
              await this.archive.recordSubscriptionSnapshot(savedId, nextSub, {
                openDate: issue.openDate,
                closeDate: issue.closeDate,
                now,
              });
            } catch (archiveErr: any) {
              this.logger.warn(`Subscription snapshot archive failed for ${issue.exchangeSymbol}: ${archiveErr.message}`);
            }
          }
          if (issue.financials) {
            try {
              await this.archive.recordFinancialSnapshots(savedId, issue.financials);
            } catch (archiveErr: any) {
              this.logger.warn(`Financial snapshot archive failed for ${issue.exchangeSymbol}: ${archiveErr.message}`);
            }
          }
        }
      } catch (error) {
        errors.push(`Save ${issue.exchangeSymbol}: ${error.code ?? 'database error'}`);
      }
    }
    // This exact record was a fabricated seed with a fake registrar identifier.
    // Archive it, retaining all relationships and any existing user history.
    await this.prisma.iPO.updateMany({
      where: { slug: 'apex-cloud-automation-sme-limited', externalId: 'MUFG_APEXSME', openDate: new Date('2026-11-15'), closeDate: new Date('2026-11-18') },
      data: { isActive: false },
    });
    this.status = { lastSuccessAt: updated ? new Date().toISOString() : this.status.lastSuccessAt, sources: succeeded, errors, updated };
    this.logger.log(`Catalogue refreshed: ${updated} issues, ${succeeded.length} sources, ${errors.length} errors`);
    for (const error of errors) this.logger.warn(error);
  }
}
