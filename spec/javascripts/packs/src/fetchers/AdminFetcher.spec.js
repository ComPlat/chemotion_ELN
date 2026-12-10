import AdminFetcher from 'src/fetchers/AdminFetcher';
import expect from 'expect';
import sinon from 'sinon';
describe('AdminFetcher.olsTermDisableEnable', () => {
  let fetchStub;
  const params = { owl_name: 'chebi', enableIds: ['1|x'], disableIds: [] };

  beforeEach(() => {
    fetchStub = sinon.stub(global, 'fetch');
  });

  afterEach(() => {
    fetchStub.restore();
  });

  it('sends the params as a JSON body to the enable/disable endpoint', async () => {
    fetchStub.resolves(new Response(null, { status: 204 }));

    await AdminFetcher.olsTermDisableEnable(params);

    sinon.assert.calledOnce(fetchStub);
    const [url, options] = fetchStub.firstCall.args;
    expect(url).toEqual('/api/v1/admin/olsEnableDisable/');
    expect(options.method).toEqual('POST');
    expect(JSON.parse(options.body)).toEqual(params);
  });

  it('resolves true on a 204 (success), reading the HTTP status not the parsed body', async () => {
    // A 204 has an empty body; the fix reads response.ok, never response.json().
    fetchStub.resolves(new Response(null, { status: 204 }));

    const result = await AdminFetcher.olsTermDisableEnable(params);

    expect(result).toBe(true);
  });

  it('resolves true for any 2xx success (response.ok), not strictly 204', async () => {
    fetchStub.resolves(new Response(JSON.stringify({ ok: true }), { status: 200 }));

    const result = await AdminFetcher.olsTermDisableEnable(params);

    expect(result).toBe(true);
  });

  it('rejects with the import-first message when BAO has not been imported', async () => {
    const message = 'Import the BAO ontology before changing term visibility.';
    fetchStub.resolves(new Response(JSON.stringify({ error: message }), { status: 422 }));

    await expect(AdminFetcher.olsTermDisableEnable(params)).rejects.toThrow(message);
  });

  it('uses a readable fallback when the error response is not JSON', async () => {
    fetchStub.resolves(new Response('Internal Server Error', { status: 500 }));

    await expect(AdminFetcher.olsTermDisableEnable(params)).rejects.toThrow('Unable to update ontology terms.');
  });

  it('propagates network errors to the caller', async () => {
    fetchStub.rejects(new Error('Network request failed'));

    await expect(AdminFetcher.olsTermDisableEnable(params)).rejects.toThrow('Network request failed');
  });
});

describe('AdminFetcher.fetchInstitutionLlmProviders', () => {
  let fetchStub;

  beforeEach(() => { fetchStub = sinon.stub(global, 'fetch'); });
  afterEach(() => { fetchStub.restore(); });

  it('resolves the providers of a successful answer', async () => {
    fetchStub.resolves(new Response(JSON.stringify({ providers: [{ id: 1 }] }), { status: 200 }));

    expect(await AdminFetcher.fetchInstitutionLlmProviders()).toEqual([{ id: 1 }]);
  });

  it('rejects a failed load instead of reporting no providers', async () => {
    fetchStub.resolves(new Response('Internal Server Error', { status: 500 }));

    await expect(AdminFetcher.fetchInstitutionLlmProviders()).rejects.toThrow('HTTP 500');
  });
});
