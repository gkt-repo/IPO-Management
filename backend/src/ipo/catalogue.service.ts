import { Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { IpoArchiveService } from './ipo-archive.service';
import {
  CatalogueIssue,
  companyKey,
  enrichGroww,
  mergeIssues,
  parseGroww,
  parseNse,
  parseNseCategorySubscription,
  SubscriptionSnapshot,
} from './catalogue-parser';
import { biddingTime, ipoLifecycle } from './ipo-lifecycle';

const INTERVAL_MS = 15 * 60_000;
const DAY_MS = 86_400_000;
const RECENTLY_CLOSED_MS = 14 * DAY_MS;
// Exchanges keep reconciling consolidated ASBA/UPI bids for ~2h after bidding closes
// (observed NSE updateTime = 19:00 IST vs 17:00 IST close), so wait 6h before freezing.
const FINALIZE_AFTER_CLOSE_MS = 6 * 3_600_000;
const MAX_DETAIL_REQUESTS = 24;
const MAX_SUBSCRIPTION_REQUESTS = 16;

// Only replace a richer NSE snapshot (bNII/sNII + share counts) with a Groww fallback
// when NSE has no timestamp or Groww is meaningfully newer (2+ hours), so a brief NSE
// timeout never flickers away granular exchange data.
const FALLBACK_STALE_MS = 2 * 3_600_000;

function canUseFallback(prev: SubscriptionSnapshot | undefined, candidate: SubscriptionSnapshot): boolean {
  if (!prev || prev.source !== 'NSE' || candidate.source === 'NSE') return true;
  if (!prev.updatedAt) return true;
  if (!candidate.updatedAt) return false;
  const prevMs = Date.parse(prev.updatedAt);
  const candMs = Date.parse(candidate.updatedAt);
  return Number.isFinite(candMs) && Number.isFinite(prevMs) && candMs - prevMs >= FALLBACK_STALE_MS;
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
  ) {}

  start() {
    this.timer ??= setInterval(() => { void this.refreshIfDue(); }, INTERVAL_MS);
    this.timer.unref();
    return this.refreshIfDue();
  }

  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
  getStatus() { return { ...this.status, isRefreshing: !!this.inFlight }; }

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
    const response = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json,text/html', Referer: 'https://www.nseindia.com/' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = await response.text();
    if (body.length > 5_000_000) throw new Error('Unexpectedly large catalogue response');
    return body;
  }

  async sync(): Promise<void> {
    const sources = [
      { url: 'https://groww.in/ipo', parse: parseGroww },
      { url: 'https://www.nseindia.com/api/public-past-issues', parse: (s: string, u: string) => parseNse(JSON.parse(s), u) },
      { url: 'https://www.nseindia.com/api/ipo-current-issue', parse: (s: string, u: string) => parseNse(JSON.parse(s), u) },
      { url: 'https://www.nseindia.com/api/all-upcoming-issues?category=ipo', parse: (s: string, u: string) => parseNse(JSON.parse(s), u) },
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
    let detailRequests = 0, subscriptionRequests = 0, updated = 0;
    for (let issue of candidates) {
      let old = byName.get(companyKey(issue.name)) ?? bySymbol.get(issue.exchangeSymbol);
      const metadata = (old?.metadata && typeof old.metadata === 'object' && !Array.isArray(old.metadata) ? old.metadata : {}) as any;
      const previousCatalogue = metadata.catalogue;
      const prevSub = (metadata.subscription && typeof metadata.subscription === 'object'
        ? metadata.subscription
        : undefined) as SubscriptionSnapshot | undefined;

      const preserveExchangeSchedule = !issue.exchangeVerified && old?.openDate && old?.closeDate &&
        (previousCatalogue?.exchangeVerified === true ||
          /^https:\/\/www\.nseindia\.com\//.test(previousCatalogue?.source ?? ''));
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
      let attemptedSubFetch = false;
      if (needsSubscription && issue.issueType === 'MAINBOARD' && (issue.exchangeVerified || preserveExchangeSchedule) &&
          /^[A-Z0-9&-]{1,25}$/i.test(issue.exchangeSymbol) && subscriptionRequests < MAX_SUBSCRIPTION_REQUESTS) {
        subscriptionRequests++;
        attemptedSubFetch = true;
        try {
          const body = await this.text(`https://www.nseindia.com/api/ipo-active-category?symbol=${encodeURIComponent(issue.exchangeSymbol)}`);
          nseSub = parseNseCategorySubscription(JSON.parse(body), now);
        } catch (error) {
          errors.push(`Subscription ${issue.exchangeSymbol}: ${error.message}`);
        }
      }

      const needsGrowwForSub = needsSubscription && !nseSub;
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
      } else if (issue.subscription && canUseFallback(nextSub, issue.subscription)) {
        nextSub = { ...issue.subscription, final: canFinalize };
      } else if (attemptedSubFetch && canFinalize && nextSub && !nextSub.final && closesAtMs !== undefined && nowMs >= closesAtMs + DAY_MS) {
        // Only auto-finalize a stale closed snapshot after we actually attempted a post-close fetch.
        nextSub = { ...nextSub, final: true };
      }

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
            !!nextSub && (!!nseSub || !!issue.subscription || nextSub.final !== effectivePrevSub?.final);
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
