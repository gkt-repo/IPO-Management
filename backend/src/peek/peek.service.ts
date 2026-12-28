import { Injectable, Logger } from '@nestjs/common';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { AllotmentStatus } from '@prisma/client';
import { cleanRegistrarIssueName, companyKey } from '../ipo/catalogue-parser';

const DISCOVERY_CACHE_TTL_MS = 5 * 60_000;

export interface RegistrarCheckResult {
  status: AllotmentStatus;
  sharesAllotted: number | null;
  message: string;
  source: string;
  errorCode?: string;
}

export interface DiscoveredIPO {
  externalId: string;
  name: string;
  registrar: string;
  officialVerificationUrl: string;
  issueType?: 'MAINBOARD' | 'SME';
}

@Injectable()
export class PeekService {
  private readonly logger = new Logger(PeekService.name);
  private readonly peekUrl = process.env.PEEK_SERVICE_URL || 'http://localhost:8000';

  private kfinClientCache: Map<string, string> = new Map([
    ['fusion cx limited', '32261845640'],
    ['jio platforms limited', '78061126051'],
    ['sollfege smart electronics limited', '47651989560'],
    ['tonbo imaging india limited', '15211216040'],
    ['vaibhav vyapaar limited', '75524247020'],
    ['zetwerk manufacturing businesses limited', '29931891190'],
  ]);
  private kfinCacheExpiry = 0;
  private mufgClientCache: Map<string, string> = new Map();
  private mufgCacheExpiry = 0;

  private matchCachedClientId(cache: Map<string, string>, nameOrId: string): string | null {
    const q = nameOrId.toLowerCase().trim();
    if (!q) return null;
    if (cache.has(q)) {
      return cache.get(q)!;
    }
    const targetKey = companyKey(q);
    if (targetKey) {
      for (const [k, v] of cache.entries()) {
        if (companyKey(k) === targetKey) {
          return v;
        }
      }
    }
    if (q.length >= 4) {
      for (const [k, v] of cache.entries()) {
        if (k.length >= 4 && (k.includes(q) || q.includes(k))) {
          return v;
        }
      }
    }
    return null;
  }

  async resolveKFintechClientId(nameOrId: string): Promise<string | null> {
    const q = nameOrId.toLowerCase().trim();
    if (!q) return null;
    const cached = this.matchCachedClientId(this.kfinClientCache, q);
    if (cached) return cached;
    // Refresh catalogue if expired
    if (Date.now() > this.kfinCacheExpiry) {
      const discovered = await this.discoverKFintechIpos();
      if (discovered.length > 0) {
        this.kfinCacheExpiry = Date.now() + DISCOVERY_CACHE_TTL_MS;
      }
      return this.matchCachedClientId(this.kfinClientCache, q);
    }
    return null;
  }

  async resolveMufgClientId(nameOrId: string): Promise<string | null> {
    const q = nameOrId.toLowerCase().trim();
    if (!q) return null;
    const cached = this.matchCachedClientId(this.mufgClientCache, q);
    if (cached) return cached;
    if (Date.now() > this.mufgCacheExpiry) {
      const discovered = await this.discoverMufgIpos();
      if (discovered.length > 0) {
        this.mufgCacheExpiry = Date.now() + DISCOVERY_CACHE_TTL_MS;
      }
      return this.matchCachedClientId(this.mufgClientCache, q);
    }
    return null;
  }

  /**
   * Primary check method: calls PEEK FastAPI service with timeout and retry,
   * with automatic fallback to direct registrar adapters if PEEK service is unreachable.
   */
  async checkAllotment(
    rawPan: string,
    ipoName: string,
    registrarName: string,
    externalId?: string,
  ): Promise<RegistrarCheckResult> {
    // 1. Attempt check via PEEK FastAPI service
    const normalizedReg = (registrarName || '').toUpperCase();
    const peekRegistrar = normalizedReg.includes('KFIN')
      ? 'kfintech'
      : (normalizedReg.includes('MUFG') || normalizedReg.includes('LINK'))
        ? 'mufg_intime'
        : null;
    const peekQuery = externalId && peekRegistrar && /^\d+$/.test(externalId)
      ? `${peekRegistrar}:${externalId}`
      : ipoName;
    try {
      const peekResult = await this.queryPeekService(rawPan, peekQuery);
      if (peekResult) {
        return peekResult;
      }
    } catch (err) {
      this.logger.debug(`PEEK service query bypassed/failed (${err.message}). Using native registrar adapter.`);
    }

    // 2. Direct Registrar Adapter Execution
    if (normalizedReg.includes('KFIN')) {
      return this.checkKFintechDirect(rawPan, externalId, ipoName);
    } else if (normalizedReg.includes('MUFG') || normalizedReg.includes('LINK')) {
      return this.checkMufgDirect(rawPan, externalId, ipoName);
    } else if (normalizedReg.includes('BIGSHARE')) {
      // Bigshare is CAPTCHA protected - as verified in PEEK, cannot be bypassed automatically
      return {
        status: AllotmentStatus.LOOKUP_FAILED,
        sharesAllotted: null,
        message: 'Bigshare automated lookup requires interactive CAPTCHA verification. Please use the official verification link.',
        source: 'BIGSHARE_CAPTCHA_REQUIRED',
        errorCode: 'CAPTCHA_REQUIRED',
      };
    } else if (!normalizedReg || normalizedReg === 'UNKNOWN') {
      return {
        status: AllotmentStatus.PENDING,
        sharesAllotted: null,
        message: 'Registrar is not confirmed yet for this IPO. Allotment will be checked once published.',
        source: 'REGISTRAR_PENDING',
        errorCode: 'NOT_PUBLISHED_YET',
      };
    } else {
      return {
        status: AllotmentStatus.NOT_SUPPORTED,
        sharesAllotted: null,
        message: `Automated lookups are not currently supported for registrar ${registrarName}. Please check via official registrar link.`,
        source: 'REGISTRAR_NOT_SUPPORTED',
        errorCode: 'NOT_SUPPORTED',
      };
    }
  }

  /**
   * Query the PEEK FastAPI microservice.
   */
  private async queryPeekService(rawPan: string, ipoQuery: string): Promise<RegistrarCheckResult | null> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      const res = await fetch(`${this.peekUrl}/check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pan: rawPan, ipo: ipoQuery }),
        signal: controller.signal,
      });

      if (!res.ok) {
        if (res.status === 404) {
          return null; // Not found in PEEK cache, proceed to native adapter
        }
        return {
          status: AllotmentStatus.LOOKUP_FAILED,
          sharesAllotted: null,
          message: `PEEK service returned HTTP ${res.status}`,
          source: 'PEEK_SERVICE_HTTP_ERROR',
          errorCode: `HTTP_${res.status}`,
        };
      }

      const data = await res.json();
      return this.mapPeekStatus(data);
    } catch (err) {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }

  private mapPeekStatus(data: any): RegistrarCheckResult {
    const statusStr = (data.status || '').toLowerCase();
    let status: AllotmentStatus = AllotmentStatus.LOOKUP_FAILED;
    let errorCode: string | undefined;
    const rawQuantity = this.shareCount(data.shares_allotted);

    if (statusStr === 'allotted') {
      status = AllotmentStatus.ALLOTTED;
    } else if (statusStr === 'not_applied') {
      status = AllotmentStatus.NOT_ALLOTTED;
      errorCode = 'NO_RECORD_FOUND';
    } else if (statusStr === 'not_allotted') {
      status = AllotmentStatus.NOT_ALLOTTED;
      errorCode = rawQuantity === 0 ? 'ZERO_SHARES_ALLOTTED' : 'NO_RECORD_FOUND';
    } else if (statusStr === 'lookup_failed') {
      status = AllotmentStatus.LOOKUP_FAILED;
    }

    if (status === AllotmentStatus.ALLOTTED && (rawQuantity === null || rawQuantity === 0)) {
      return this.invalidResponse('PEEK_SERVICE');
    }
    return {
      status,
      sharesAllotted: status === AllotmentStatus.NOT_ALLOTTED ? (rawQuantity ?? 0) : rawQuantity,
      message: data.message || 'Lookup completed',
      source: `PEEK_${data.registrar || 'REGISTRAR'}`.toUpperCase(),
      ...(errorCode ? { errorCode } : {}),
    };
  }

  private shareCount(value: unknown): number | null {
    if (typeof value !== 'string' && typeof value !== 'number') return null;
    const text = String(value).trim();
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(text)) return null;
    const count = Number(text.replace(/,/g, ''));
    return Number.isSafeInteger(count) && count >= 0 ? count : null;
  }

  private invalidResponse(source: string): RegistrarCheckResult {
    return { status: AllotmentStatus.LOOKUP_FAILED, sharesAllotted: null,
      message: 'Registrar returned an unrecognized or incomplete result. Please retry or verify on its official portal.',
      source, errorCode: 'INVALID_RESPONSE' };
  }

  /**
   * Direct native KFintech adapter (verified live in PEEK).
   */
  async checkKFintechDirect(rawPan: string, clientId?: string, ipoName?: string): Promise<RegistrarCheckResult> {
    let targetClientId = clientId;

    // Dynamically resolve numeric clientId if missing or contains placeholder string
    if (!targetClientId || !/^\d+$/.test(targetClientId)) {
      const resolved = await this.resolveKFintechClientId(ipoName || clientId || '');
      if (resolved) {
        targetClientId = resolved;
      }
    }

    if (!targetClientId || !/^\d+$/.test(targetClientId)) {
      if (this.kfinCacheExpiry > Date.now()) {
        return {
          status: AllotmentStatus.PENDING,
          sharesAllotted: null,
          message: 'This IPO is not listed on KFintech yet. Allotment will be checked again once published.',
          source: 'KFINTECH_NATIVE',
          errorCode: 'NOT_PUBLISHED_YET',
        };
      }
      return {
        status: AllotmentStatus.LOOKUP_FAILED,
        sharesAllotted: null,
        message: 'KFintech numeric client ID could not be identified for this issue.',
        source: 'KFINTECH_NATIVE',
        errorCode: 'MISSING_CLIENT_ID',
      };
    }

    const apiUrl = 'https://0uz601ms56.execute-api.ap-south-1.amazonaws.com/prod/api/query?type=pan';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);

    try {
      const res = await fetch(apiUrl, {
        method: 'GET',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:155.0) Gecko/20100101 Firefox/155.0',
          'Accept': 'application/json, text/plain, */*',
          'reqparam': rawPan,
          'client_id': targetClientId,
          'Origin': 'https://ipostatus.kfintech.com',
          'Referer': 'https://ipostatus.kfintech.com/',
        },
        signal: controller.signal,
      });

      if (!res.ok) {
        if (res.status === 404) {
          const errJson = await res.json().catch(() => null);
          const errStr = JSON.stringify(errJson || '').toLowerCase();
          if (errStr.includes('record not found') || errStr.includes('no record')) {
            return {
              status: AllotmentStatus.NOT_ALLOTTED,
              sharesAllotted: 0,
              message: 'No allotment record found for this PAN on KFintech.',
              source: 'KFINTECH_NATIVE',
              errorCode: 'NO_RECORD_FOUND',
            };
          }
        }
        return {
          status: AllotmentStatus.LOOKUP_FAILED,
          sharesAllotted: null,
          message: `KFintech server returned HTTP ${res.status}`,
          source: 'KFINTECH_NATIVE',
          errorCode: `HTTP_${res.status}`,
        };
      }

      const json = await res.json();
      const records = json?.data;

      if (!Array.isArray(records)) return this.invalidResponse('KFINTECH_NATIVE');
      if (records.length === 0) {
        // Record not found / not applied
        return {
          status: AllotmentStatus.NOT_ALLOTTED,
          sharesAllotted: 0,
          message: 'No allotment record found for this PAN.',
          source: 'KFINTECH_NATIVE',
          errorCode: 'NO_RECORD_FOUND',
        };
      }

      const rec = records[0];
      const allotted = this.shareCount(rec?.All_Shares);
      if (allotted === null) return this.invalidResponse('KFINTECH_NATIVE');

      if (allotted > 0) {
        return {
          status: AllotmentStatus.ALLOTTED,
          sharesAllotted: allotted,
          message: `Congratulations! ${allotted} shares allotted.`,
          source: 'KFINTECH_NATIVE',
        };
      } else {
        return {
          status: AllotmentStatus.NOT_ALLOTTED,
          sharesAllotted: 0,
          message: 'Applied, but no shares were allotted.',
          source: 'KFINTECH_NATIVE',
          errorCode: 'ZERO_SHARES_ALLOTTED',
        };
      }
    } catch (err: any) {
      return {
        status: AllotmentStatus.LOOKUP_FAILED,
        sharesAllotted: null,
        message: `KFintech request failed: ${err.name === 'AbortError' ? 'Request timed out' : err.message}`,
        source: 'KFINTECH_NATIVE',
        errorCode: err.name || 'NETWORK_ERROR',
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Direct native MUFG Intime adapter (formerly Link Intime, verified live in PEEK).
   */
  async checkMufgDirect(rawPan: string, clientId?: string, ipoName?: string): Promise<RegistrarCheckResult> {
    let targetClientId = clientId;
    if (!targetClientId || !/^\d+$/.test(targetClientId)) {
      const resolved = await this.resolveMufgClientId(ipoName || clientId || '');
      if (resolved) {
        targetClientId = resolved;
      }
    }

    if (!targetClientId || !/^\d+$/.test(targetClientId)) {
      if (this.mufgCacheExpiry > Date.now()) {
        return {
          status: AllotmentStatus.PENDING,
          sharesAllotted: null,
          message: 'This IPO is not listed on MUFG Intime yet. Allotment will be checked again once published.',
          source: 'MUFG_NATIVE',
          errorCode: 'NOT_PUBLISHED_YET',
        };
      }
      return {
        status: AllotmentStatus.LOOKUP_FAILED,
        sharesAllotted: null,
        message: 'MUFG Intime company ID is missing for this issue.',
        source: 'MUFG_NATIVE',
        errorCode: 'MISSING_CLIENT_ID',
      };
    }

    const url = 'https://in.mpms.mufg.com/Initial_Offer/IPO.aspx/SearchOnPan';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        },
        body: JSON.stringify({
          clientid: targetClientId,
          PAN: rawPan,
          IFSC: '',
          CHKVAL: '1',
          token: '',
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        return {
          status: AllotmentStatus.LOOKUP_FAILED,
          sharesAllotted: null,
          message: `MUFG server returned HTTP ${res.status}`,
          source: 'MUFG_NATIVE',
          errorCode: `HTTP_${res.status}`,
        };
      }

      const json = await res.json();
      const rawXml = typeof json?.d === 'string' ? json.d.trim() : '';
      if (XMLValidator.validate(rawXml) !== true) return this.invalidResponse('MUFG_NATIVE');
      const parsed = new XMLParser({ parseTagValue: false, processEntities: false }).parse(rawXml);
      if (!Object.hasOwn(parsed, 'NewDataSet')) return this.invalidResponse('MUFG_NATIVE');
      const dataset = parsed.NewDataSet;
      if (dataset === '') {
        return { status: AllotmentStatus.NOT_ALLOTTED, sharesAllotted: 0,
          message: 'No allotment record found for this PAN.', source: 'MUFG_NATIVE', errorCode: 'NO_RECORD_FOUND' };
      }
      const row = Array.isArray(dataset?.Table) ? dataset.Table[0] : dataset?.Table;
      const allotted = this.shareCount(row?.ALLOT);
      if (allotted === null) return this.invalidResponse('MUFG_NATIVE');
      if (allotted > 0) {
        return {
          status: AllotmentStatus.ALLOTTED,
          sharesAllotted: allotted,
          message: `Congratulations! ${allotted} shares allotted.`,
          source: 'MUFG_NATIVE',
        };
      } else {
        return {
          status: AllotmentStatus.NOT_ALLOTTED,
          sharesAllotted: 0,
          message: 'Applied, but zero shares were allotted.',
          source: 'MUFG_NATIVE',
          errorCode: 'ZERO_SHARES_ALLOTTED',
        };
      }
    } catch (err: any) {
      return {
        status: AllotmentStatus.LOOKUP_FAILED,
        sharesAllotted: null,
        message: `MUFG Intime request failed: ${err.name === 'AbortError' ? 'Request timed out' : err.message}`,
        source: 'MUFG_NATIVE',
        errorCode: err.name || 'NETWORK_ERROR',
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Discover live IPOs dynamically from MUFG Intime portal.
   */
  async discoverMufgIpos(): Promise<DiscoveredIPO[]> {
    try {
      const res = await fetch('https://in.mpms.mufg.com/Initial_Offer/IPO.aspx/GetDetails', {
        signal: AbortSignal.timeout(15_000),
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0',
        },
        body: JSON.stringify({}),
      });

      if (!res.ok) return [];
      const json = await res.json();
      const xml = json?.d || '';

      const items: DiscoveredIPO[] = [];
      const tableRegex = /<Table>([\s\S]*?)<\/Table>/g;
      let match;
      while ((match = tableRegex.exec(xml)) !== null) {
        const tableContent = match[1];
        const idMatch = tableContent.match(/<company_id>([^<]+)<\/company_id>/);
        const nameMatch = tableContent.match(/<companyname>([^<]+)<\/companyname>/);
        if (idMatch && nameMatch) {
          const clientId = idMatch[1].trim();
          const name = cleanRegistrarIssueName(nameMatch[1]);
          this.mufgClientCache.set(name.toLowerCase(), clientId);
          items.push({
            externalId: clientId,
            name,
            registrar: 'MUFG_INTIME',
            officialVerificationUrl: 'https://in.mpms.mufg.com/Initial_Offer/public-issues.html',
            issueType: name.toUpperCase().includes('SME') ? 'SME' : 'MAINBOARD',
          });
        }
      }
      return items;
    } catch (err) {
      this.logger.warn(`MUFG dynamic discovery error: ${err.message}`);
      return [];
    }
  }

  /**
   * Discover live IPOs dynamically from KFintech portal.
   */
  async discoverKFintechIpos(): Promise<DiscoveredIPO[]> {
    try {
      const pageRes = await fetch('https://ipostatus.kfintech.com/', {
        signal: AbortSignal.timeout(15_000),
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        },
      });
      if (!pageRes.ok) return [];
      const html = await pageRes.text();
      const bundleMatch = html.match(/(static\/js\/main\.[a-zA-Z0-9]+\.js)/);
      if (!bundleMatch) return [];

      const bundleUrl = `https://ipostatus.kfintech.com/${bundleMatch[1]}`;
      const bundleRes = await fetch(bundleUrl, {
        signal: AbortSignal.timeout(15_000),
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
          'Referer': 'https://ipostatus.kfintech.com/',
        },
      });
      if (!bundleRes.ok) return [];
      const bundle = await bundleRes.text();

      const items: DiscoveredIPO[] = [];
      const regex = /"clientId":"([^"]+)","name":"([^"]+)"/g;
      let match;
      while ((match = regex.exec(bundle)) !== null) {
        const clientId = match[1].trim();
        const name = cleanRegistrarIssueName(match[2]);
        this.kfinClientCache.set(name.toLowerCase(), clientId);
        items.push({
          externalId: clientId,
          name,
          registrar: 'KFINTECH',
          officialVerificationUrl: 'https://ipostatus.kfintech.com/',
          issueType: name.toUpperCase().includes('SME') ? 'SME' : 'MAINBOARD',
        });
      }
      return items;
    } catch (err) {
      this.logger.warn(`KFintech dynamic discovery error: ${err.message}`);
      return [];
    }
  }

  /**
   * Return official verification URL for a given registrar.
   */
  getOfficialRegistrarUrl(registrar: string): string {
    const reg = (registrar || '').toUpperCase();
    if (reg.includes('KFIN')) {
      return 'https://ipostatus.kfintech.com/';
    } else if (reg.includes('MUFG') || reg.includes('LINK')) {
      return 'https://in.mpms.mufg.com/Initial_Offer/public-issues.html';
    } else if (reg.includes('BIGSHARE')) {
      return 'https://ipo.bigshareonline.com/IPO_Status.html';
    } else if (reg.includes('SKYLINE')) {
      return 'https://www.skylinerta.com/ipo.php';
    } else if (reg.includes('MAASHITLA')) {
      return 'https://maashitla.com/allotment-status/public-issues';
    }
    return 'https://www.chittorgarh.com/ipo/ipo_allotment_status.asp';
  }
}
