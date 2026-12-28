import { PeekService } from './peek.service';
import { AllotmentStatus } from '@prisma/client';

describe('PeekService', () => {
  let service: PeekService;

  beforeEach(() => {
    service = new PeekService();
    // Reset global.fetch
    jest.restoreAllMocks();
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('offline'));
  });

  it('should map official registrar URLs properly', () => {
    expect(service.getOfficialRegistrarUrl('KFINTECH')).toBe('https://ipostatus.kfintech.com/');
    expect(service.getOfficialRegistrarUrl('MUFG_INTIME')).toBe('https://in.mpms.mufg.com/Initial_Offer/public-issues.html');
    expect(service.getOfficialRegistrarUrl('BIGSHARE')).toBe('https://ipo.bigshareonline.com/IPO_Status.html');
  });

  it('should return LOOKUP_FAILED with CAPTCHA explanation for Bigshare without guessing allotment', async () => {
    const result = await service.checkAllotment('ABCDE1234F', 'Example IPO', 'BIGSHARE');
    expect(result.status).toBe(AllotmentStatus.LOOKUP_FAILED);
    expect(result.errorCode).toBe('CAPTCHA_REQUIRED');
    expect(result.message).toContain('interactive CAPTCHA');
  });

  it('should return NOT_SUPPORTED for unrecognized registrars', async () => {
    const result = await service.checkAllotment('ABCDE1234F', 'Example IPO', 'UNKNOWN_REGISTRAR');
    expect(result.status).toBe(AllotmentStatus.NOT_SUPPORTED);
    expect(result.errorCode).toBe('NOT_SUPPORTED');
  });

  it('should parse KFintech allotted response accurately', async () => {
    jest.spyOn(global, 'fetch').mockImplementationOnce(async () => {
      return {
        ok: true,
        json: async () => ({
          data: [
            {
              All_Shares: '50',
              App_Shares: '50',
            },
          ],
        }),
      } as any;
    });

    const result = await service.checkKFintechDirect('ABCDE1234F', '12345');
    expect(result.status).toBe(AllotmentStatus.ALLOTTED);
    expect(result.sharesAllotted).toBe(50);
  });

  it('should parse KFintech non-allotted response accurately', async () => {
    jest.spyOn(global, 'fetch').mockImplementationOnce(async () => {
      return {
        ok: true,
        json: async () => ({
          data: [
            {
              All_Shares: '0',
              App_Shares: '50',
            },
          ],
        }),
      } as any;
    });

    const result = await service.checkKFintechDirect('ABCDE1234F', '12345');
    expect(result.status).toBe(AllotmentStatus.NOT_ALLOTTED);
    expect(result.sharesAllotted).toBe(0);
  });

  it('should handle KFintech server error without reporting false non-allotment', async () => {
    jest.spyOn(global, 'fetch').mockImplementationOnce(async () => {
      return {
        ok: false,
        status: 502,
      } as any;
    });

    const result = await service.checkKFintechDirect('ABCDE1234F', '12345');
    expect(result.status).toBe(AllotmentStatus.LOOKUP_FAILED);
    expect(result.status).not.toBe(AllotmentStatus.NOT_ALLOTTED);
  });
});

describe('registrar response validation', () => {
  const fetchOriginal = global.fetch;
  afterEach(() => { global.fetch = fetchOriginal; });
  it.each([
    { error: 'Temporarily unavailable' }, { data: null }, { data: [{}] },
    { data: [{ All_Shares: 'pending' }] }, { data: [{ All_Shares: '-1' }] },
    { data: [{ All_Shares: '12oops' }] }, { data: [{ All_Shares: null, App_Shares: '50' }] },
  ])('rejects incomplete KFintech results: %j', async payload => {
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => payload })) as any;
    const result = await new PeekService().checkKFintechDirect('ABCDE1234F', '123');
    expect(result.status).toBe('LOOKUP_FAILED');
    expect(result.sharesAllotted).toBeNull();
  });
  it('does not treat an HTML 404 as a confirmed negative', async () => {
    global.fetch = jest.fn(async () => ({ ok: false, status: 404, json: async () => { throw new Error('HTML'); } })) as any;
    expect((await new PeekService().checkKFintechDirect('ABCDE1234F', '123')).status).toBe('LOOKUP_FAILED');
  });
  it.each([
    {}, { d: 'Maintenance' }, { d: '<NewDataSet><Table><NAME>Test</NAME></Table></NewDataSet>' },
    { d: '<NewDataSet><Table><ALLOT>pending</ALLOT></Table></NewDataSet>' },
    { d: '<NewDataSet><Table><ALLOT>0</ALLOT></NewDataSet>' },
  ])('rejects incomplete MUFG results: %j', async payload => {
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => payload })) as any;
    expect((await new PeekService().checkMufgDirect('ABCDE1234F', '123')).status).toBe('LOOKUP_FAILED');
  });
  it.each([['0', 'NOT_ALLOTTED', 0], ['1,000', 'ALLOTTED', 1000]])('accepts explicit MUFG count %s', async (count, status, quantity) => {
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ d: `<NewDataSet><Table><ALLOT>${count}</ALLOT></Table></NewDataSet>` }) })) as any;
    const result = await new PeekService().checkMufgDirect('ABCDE1234F', '123');
    expect(result.status).toBe(status);
    expect(result.sharesAllotted).toBe(quantity);
  });

  it('returns null for empty KFintech lookup instead of matching first cache entry', async () => {
    expect(await new PeekService().resolveKFintechClientId('   ')).toBeNull();
  });

  it('retries KFintech discovery when previous attempt returned no issues', async () => {
    const svc = new PeekService();
    const discoverSpy = jest.spyOn(svc, 'discoverKFintechIpos').mockResolvedValue([]);
    await svc.resolveKFintechClientId('brand-new-unknown-ipo');
    await svc.resolveKFintechClientId('brand-new-unknown-ipo');
    expect(discoverSpy).toHaveBeenCalledTimes(2);
  });

  it('sends registrar-qualified numeric client ID to PEEK service', async () => {
    const fetchSpy = jest.fn(async () => ({
      ok: true,
      json: async () => ({ status: 'allotted', shares_allotted: 10, registrar: 'mufg_intime', message: 'ok' }),
    })) as any;
    global.fetch = fetchSpy;
    const result = await new PeekService().checkAllotment('ABCDE1234F', 'Example IPO', 'MUFG_INTIME', '12345');
    expect(result.status).toBe('ALLOTTED');
    expect(JSON.parse(fetchSpy.mock.calls[0][1].body)).toEqual({ pan: 'ABCDE1234F', ipo: 'mufg_intime:12345' });
  });

  it('sends IPO name to PEEK when externalId is non-numeric', async () => {
    const fetchSpy = jest.fn(async () => ({
      ok: true,
      json: async () => ({ status: 'allotted', shares_allotted: 10, registrar: 'kfintech', message: 'ok' }),
    })) as any;
    global.fetch = fetchSpy;
    const result = await new PeekService().checkAllotment('ABCDE1234F', 'Example IPO', 'KFINTECH', 'KFIN_OLD');
    expect(result.status).toBe('ALLOTTED');
    expect(JSON.parse(fetchSpy.mock.calls[0][1].body)).toEqual({ pan: 'ABCDE1234F', ipo: 'Example IPO' });
  });

  it('returns PENDING (NOT_PUBLISHED_YET) for exact UNKNOWN registrar', async () => {
    const result = await new PeekService().checkAllotment('ABCDE1234F', 'Example IPO', 'UNKNOWN');
    expect(result.status).toBe(AllotmentStatus.PENDING);
    expect(result.errorCode).toBe('NOT_PUBLISHED_YET');
  });

  it('returns PENDING when KFintech catalogue is fetched live and issue is not listed yet', async () => {
    const svc = new PeekService();
    jest.spyOn(svc, 'discoverKFintechIpos').mockResolvedValue([
      { externalId: '999', name: 'Other IPO', registrar: 'KFINTECH', officialVerificationUrl: 'https://ipostatus.kfintech.com/' },
    ]);
    const result = await svc.checkKFintechDirect('ABCDE1234F', undefined, 'Brand New IPO');
    expect(result.status).toBe(AllotmentStatus.PENDING);
    expect(result.errorCode).toBe('NOT_PUBLISHED_YET');
  });

  it('returns LOOKUP_FAILED when KFintech discovery fails and no clientId is known', async () => {
    const svc = new PeekService();
    jest.spyOn(svc, 'discoverKFintechIpos').mockResolvedValue([]);
    const result = await svc.checkKFintechDirect('ABCDE1234F', undefined, 'Brand New IPO');
    expect(result.status).toBe(AllotmentStatus.LOOKUP_FAILED);
    expect(result.errorCode).toBe('MISSING_CLIENT_ID');
  });

  it('resolves MUFG clientId dynamically and returns PENDING when live catalogue lacks the issue', async () => {
    const svc = new PeekService();
    jest.spyOn(svc, 'discoverMufgIpos').mockImplementation(async () => {
      (svc as any).mufgClientCache.set('other limited', '555');
      return [
        { externalId: '555', name: 'Other Limited', registrar: 'MUFG_INTIME', officialVerificationUrl: 'https://in.mpms.mufg.com/Initial_Offer/public-issues.html' },
      ];
    });
    const missing = await svc.checkMufgDirect('ABCDE1234F', undefined, 'Unpublished IPO');
    expect(missing.status).toBe(AllotmentStatus.PENDING);
    expect(missing.errorCode).toBe('NOT_PUBLISHED_YET');

    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ d: '<NewDataSet><Table><ALLOT>25</ALLOT></Table></NewDataSet>' }),
    })) as any;
    const found = await svc.checkMufgDirect('ABCDE1234F', undefined, 'Other Ltd');
    expect(found.status).toBe(AllotmentStatus.ALLOTTED);
    expect(found.sharesAllotted).toBe(25);
  });

  it('returns LOOKUP_FAILED when MUFG discovery fails and no clientId is known', async () => {
    const svc = new PeekService();
    jest.spyOn(svc, 'discoverMufgIpos').mockResolvedValue([]);
    const result = await svc.checkMufgDirect('ABCDE1234F', undefined, 'Unpublished IPO');
    expect(result.status).toBe(AllotmentStatus.LOOKUP_FAILED);
    expect(result.errorCode).toBe('MISSING_CLIENT_ID');
  });

  it('distinguishes NO_RECORD_FOUND from ZERO_SHARES_ALLOTTED for PEEK and native adapters', async () => {
    const svc = new PeekService();

    // PEEK not_applied -> NO_RECORD_FOUND
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ status: 'not_applied', shares_allotted: null, registrar: 'kfintech', message: 'none' }),
    })) as any;
    expect(await svc.checkAllotment('ABCDE1234F', 'Test IPO', 'KFINTECH', '123')).toMatchObject({
      status: AllotmentStatus.NOT_ALLOTTED,
      sharesAllotted: 0,
      errorCode: 'NO_RECORD_FOUND',
    });

    // PEEK not_allotted with 0 shares -> ZERO_SHARES_ALLOTTED
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ status: 'not_allotted', shares_allotted: 0, registrar: 'mufg_intime', message: 'zero' }),
    })) as any;
    expect(await svc.checkAllotment('ABCDE1234F', 'Test IPO', 'MUFG_INTIME', '123')).toMatchObject({
      status: AllotmentStatus.NOT_ALLOTTED,
      sharesAllotted: 0,
      errorCode: 'ZERO_SHARES_ALLOTTED',
    });

    // KFintech native empty data -> NO_RECORD_FOUND
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ data: [] }),
    })) as any;
    expect(await svc.checkKFintechDirect('ABCDE1234F', '123')).toMatchObject({
      status: AllotmentStatus.NOT_ALLOTTED,
      errorCode: 'NO_RECORD_FOUND',
    });

    // KFintech native 0 shares -> ZERO_SHARES_ALLOTTED
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ data: [{ All_Shares: '0' }] }),
    })) as any;
    expect(await svc.checkKFintechDirect('ABCDE1234F', '123')).toMatchObject({
      status: AllotmentStatus.NOT_ALLOTTED,
      errorCode: 'ZERO_SHARES_ALLOTTED',
    });

    // MUFG native empty dataset -> NO_RECORD_FOUND
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ d: '<NewDataSet />' }),
    })) as any;
    expect(await svc.checkMufgDirect('ABCDE1234F', '123')).toMatchObject({
      status: AllotmentStatus.NOT_ALLOTTED,
      errorCode: 'NO_RECORD_FOUND',
    });

    // MUFG native 0 shares -> ZERO_SHARES_ALLOTTED
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ d: '<NewDataSet><Table><ALLOT>0</ALLOT></Table></NewDataSet>' }),
    })) as any;
    expect(await svc.checkMufgDirect('ABCDE1234F', '123')).toMatchObject({
      status: AllotmentStatus.NOT_ALLOTTED,
      errorCode: 'ZERO_SHARES_ALLOTTED',
    });
  });

  it('normalizes MUFG registrar names with InvIT and year suffixes during discovery', async () => {
    const svc = new PeekService();
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({
        d: '<NewDataSet>'
          + '<Table><company_id>11992</company_id><companyname>NDR Invit Trust - Invit IPO-2026</companyname></Table>'
          + '<Table><company_id>11991</company_id><companyname>Anjali Labtech Limited - IPO</companyname></Table>'
          + '</NewDataSet>',
      }),
    })) as any;

    const discovered = await svc.discoverMufgIpos();
    expect(discovered).toEqual([
      {
        externalId: '11992',
        name: 'NDR Invit Trust',
        registrar: 'MUFG_INTIME',
        officialVerificationUrl: 'https://in.mpms.mufg.com/Initial_Offer/public-issues.html',
        issueType: 'MAINBOARD',
      },
      {
        externalId: '11991',
        name: 'Anjali Labtech Limited',
        registrar: 'MUFG_INTIME',
        officialVerificationUrl: 'https://in.mpms.mufg.com/Initial_Offer/public-issues.html',
        issueType: 'MAINBOARD',
      },
    ]);
  });
});
