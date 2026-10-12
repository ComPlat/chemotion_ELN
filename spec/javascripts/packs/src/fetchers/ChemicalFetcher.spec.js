import ChemicalFetcher, { SDS_STILL_QUEUED } from 'src/fetchers/ChemicalFetcher';
import expect from 'expect';
import sinon from 'sinon';
describe('ChemicalFetcher methods', () => {
  let fetchStub;

  beforeEach(() => {
    // Create a stub for the fetch method
    fetchStub = sinon.stub(global, 'fetch');
  });

  afterEach(() => {
    // Restore the original fetch method after each test
    fetchStub.restore();
  });

  describe('fetch chemical', () => {
    const sampleId = 19;
    it('should fetch chemical', async () => {
      const expectedResponse = {
        id: 1,
        cas: '50-00-0',
        chemical_data: [{ price: '30' }],
        sample_id: 19
      };

      fetchStub.resolves(new Response(JSON.stringify(expectedResponse)));

      const result = await ChemicalFetcher.fetchChemical(sampleId, 'sample');

      sinon.assert.calledOnce(fetchStub);
      expect(result.id).toEqual(expectedResponse.id);
      expect(result.cas).toEqual(expectedResponse.cas);
      expect(result.chemical_data).toEqual(expectedResponse.chemical_data);
    });
  });

  describe('create', () => {
    const inputData = {
      cas: '50-00-0',
      chemical_data: [{ status: 'Out of stock' }],
      sample_id: 19
    };
    it('should create a new chemical', async () => {
      const expectedResponse = {
        id: 1,
        cas: '50-00-0',
        chemical_data: [{ status: 'Out of stock' }],
        sample_id: 19
      };

      fetchStub.resolves(new Response(JSON.stringify(expectedResponse)));

      const result = await ChemicalFetcher.create(inputData);

      sinon.assert.calledOnce(fetchStub);
      expect(result).toEqual(expectedResponse);
    });

    it('should handle fetch error', async () => {
      // Stub ChemicalFetcher.create
      const createStub = sinon.stub(ChemicalFetcher, 'create').callsFake(async (input) => {
        await fetch('/api/v1/chemicals/create', {
          credentials: 'same-origin',
          method: 'post',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(input)
        });
      });
      // Setup fetchStub to reject with a specific error
      fetchStub.rejects(new Error('Fetch error'));
      try {
        await ChemicalFetcher.create(inputData);
        // If the code execution reaches here, the test should fail
        throw new Error('Failed to create chemical');
      } catch (error) {
        // Restore original method
        createStub.restore();
        sinon.assert.calledOnce(fetchStub);
        expect(error.message).toEqual('Fetch error');
      }
    });
  });

  describe('update', () => {
    const params = {
      cas: '50-00-0',
      chemical_data: [{ status: 'Out of stock' }],
      sample_id: 19,
      type: 'sample'
    };
    it('should update chemical entry', async () => {
      const expectedResponse = {
        id: 1,
        cas: '50-00-0',
        chemical_data: [{ status: 'Out of stock' }],
        sample_id: 19
      };

      fetchStub.resolves(new Response(JSON.stringify(expectedResponse)));

      const result = await ChemicalFetcher.update(params);

      const { type, ...expectedBody } = params;
      sinon.assert.calledOnce(fetchStub);
      expect(result).toEqual(expectedResponse);
    });
  });

  describe('fetchSafetySheets', () => {
    const queryParams = {
      id: 1,
      vendor: 'Merck',
      queryOption: 'cas',
      language: 'en',
      string: '50-00-0'
    };
    it('should fetch safety data sheets', async () => {
      const expectedResponse = {
        merck_link: {
          merck_link: 'https://www.sigmaaldrich.com/DE/en/sds/sial/252549',
          merck_product_link: 'https://www.sigmaaldrich.com/US/en/product/sial/252549',
          merck_product_number: '252549'
        }
      };

      fetchStub.resolves(new Response(JSON.stringify(expectedResponse)));

      const result = await ChemicalFetcher.fetchSafetySheets(queryParams);
      const resultObject = JSON.parse(result); // Parse the received response as JSON

      sinon.assert.calledOnce(fetchStub);
      expect(resultObject).toEqual(expectedResponse);
    });
  });

  describe('saveSafetySheets', () => {
    const inputData = {
      cas: '50-00-0',
      chemical_data: [{ status: 'Out of stock' }],
      sample_id: 19,
      vendor_product: 'merckProductInfo'
    };
    it('should save safety data sheet', async () => {
      const expectedResponse = true;

      fetchStub.resolves(new Response(JSON.stringify(expectedResponse)));

      const result = await ChemicalFetcher.saveSafetySheets(inputData);

      sinon.assert.calledOnce(fetchStub);
      expect(result).toEqual(expectedResponse);
    });
  });

  describe('saveManualAttachedSafetySheet', () => {
    const inputParams = {
      sample_id: 19,
      cas: '50-00-0',
      chemical_data: [{ status: 'Out of stock' }],
      vendor_product: 'merckProductInfo',
      attached_file: {
        filename: 's41597-023-02501-8.pdf',
        type: 'application/pdf',
        name: 'attached_file',
        tempfile: new File(['mock file content'], 's41597-023-02501-8.pdf', { type: 'application/pdf' }),
        head: `Content-Disposition: form-data; name="attached_file"; filename="s41597-023-02501-8.pdf"
        Content-Type: application/pdf\r\n`
      }
    };

    it('should save manual attached safety sheet', async () => {
      const expectedResponse = true;

      fetchStub.resolves(new Response(JSON.stringify(expectedResponse)));

      const result = await ChemicalFetcher.saveManualAttachedSafetySheet(inputParams);

      // Assert that fetch was called once with the correct parameters
      sinon.assert.calledOnce(fetchStub);
      expect(result).toEqual(expectedResponse);
    });

    it('should handle fetch error', async () => {
      // Setup fetchStub to reject with a specific error
      fetchStub.rejects(new Error('Fetch error'));

      try {
        await ChemicalFetcher.saveManualAttachedSafetySheet(inputParams);
        throw new Error('Failed to save manual attached safety sheet');
      } catch (error) {
        expect(error.message).toEqual('Failed to save manual attached safety sheet');
      }
    });
  });

  describe('extractFromSds', () => {
    const sheetPath = '/safety_sheets/merck/392693_c4f307a89d9fd8c2.pdf';

    it('should read phrases and properties out of a saved sheet', async () => {
      const expectedResponse = {
        safetyPhrases: {
          h_statements: { H225: ' Highly flammable liquid and vapour.' },
          p_statements: {},
          pictograms: []
        },
        properties: { flash_point: '4 °C' },
        diagnostics: { notes: [], errors: [] }
      };

      fetchStub.resolves(new Response(JSON.stringify(expectedResponse)));

      const result = await ChemicalFetcher.extractFromSds(sheetPath);

      sinon.assert.calledOnce(fetchStub);
      expect(result).toEqual(expectedResponse);
    });

    it('sends the path as one encoded query parameter', async () => {
      fetchStub.resolves(new Response('{}'));

      await ChemicalFetcher.extractFromSds('/safety_sheets/merck/a&b=c_0000000000000000.pdf');

      const url = new URL(fetchStub.firstCall.args[0], 'http://localhost');
      expect(url.pathname).toEqual('/api/v1/chemicals/extract_sds');
      expect([...url.searchParams.keys()]).toEqual(['path']);
      expect(url.searchParams.get('path')).toEqual('/safety_sheets/merck/a&b=c_0000000000000000.pdf');
    });

    it('rejects with the reason the server gave for a failed request', async () => {
      fetchStub.resolves(new Response(JSON.stringify({ error: 'path is missing' }), { status: 400 }));

      await expect(ChemicalFetcher.extractFromSds('')).rejects.toThrow('path is missing');
    });

    it('rejects when the request does not reach the server', async () => {
      fetchStub.rejects(new TypeError('Failed to fetch'));

      await expect(ChemicalFetcher.extractFromSds(sheetPath)).rejects.toThrow('Failed to fetch');
    });

    it('polls while the server answers pending and resolves with the stored result', async () => {
      const pending = () => new Response(JSON.stringify({ status: 'pending' }), { status: 202 });
      fetchStub.onCall(0).resolves(pending());
      fetchStub.onCall(1).resolves(pending());
      fetchStub.onCall(2).resolves(new Response(JSON.stringify({ properties: { color: 'clear' } })));

      const result = await ChemicalFetcher.extractFromSds(sheetPath, { interval: 0 });

      sinon.assert.calledThrice(fetchStub);
      expect(result).toEqual({ properties: { color: 'clear' } });
    });

    it('asks a busy text service again after the delay it gave', async () => {
      const clock = sinon.useFakeTimers();
      const busy = { error: 'the PDF text service is busy, try again shortly' };
      fetchStub.onCall(0).resolves(new Response(JSON.stringify(busy), { status: 503, headers: { 'Retry-After': '5' } }));
      fetchStub.onCall(1).resolves(new Response(JSON.stringify({ status: 'pending' }), { status: 202 }));
      fetchStub.onCall(2).resolves(new Response(JSON.stringify({ properties: {} })));

      try {
        const pending = ChemicalFetcher.extractFromSds(sheetPath, { interval: 10 });
        await clock.tickAsync(4999);
        sinon.assert.calledOnce(fetchStub);
        await clock.tickAsync(11);
        expect(await pending).toEqual({ properties: {} });
        sinon.assert.calledThrice(fetchStub);
      } finally {
        clock.restore();
      }
    });

    it('reports the busy service when it stays busy', async () => {
      fetchStub.callsFake(() => Promise.resolve(new Response(
        JSON.stringify({ error: 'the PDF text service is busy, try again shortly' }),
        { status: 503, headers: { 'Retry-After': '1' } },
      )));

      await expect(ChemicalFetcher.extractFromSds(sheetPath, { timeout: 500 }))
        .rejects.toThrow('the PDF text service is busy, try again shortly');
      sinon.assert.calledOnce(fetchStub);
    });

    it('keeps a busy service within the time limit, however long its Retry-After', async () => {
      const clock = sinon.useFakeTimers();
      fetchStub.callsFake(() => Promise.resolve(new Response(
        JSON.stringify({ error: 'the PDF text service is busy, try again shortly' }),
        { status: 503, headers: { 'Retry-After': '60' } },
      )));

      try {
        const pending = ChemicalFetcher.extractFromSds(sheetPath).catch((error) => error);
        await clock.tickAsync(120000);
        expect((await pending).message).toEqual('the PDF text service is busy, try again shortly');
        sinon.assert.calledThrice(fetchStub);
      } finally {
        clock.restore();
      }
    });

    it('rejects a service outage without Retry-After at once', async () => {
      fetchStub.resolves(new Response(JSON.stringify({ error: 'the PDF text service is misconfigured' }), { status: 503 }));

      await expect(ChemicalFetcher.extractFromSds(sheetPath)).rejects.toThrow('the PDF text service is misconfigured');
      sinon.assert.calledOnce(fetchStub);
    });

    it('stops polling once the caller cancels', async () => {
      let cancelled = false;
      fetchStub.callsFake(() => {
        cancelled = true;
        return Promise.resolve(new Response('{"status":"pending"}', { status: 202 }));
      });

      const result = await ChemicalFetcher.extractFromSds(sheetPath, { interval: 0, cancelled: () => cancelled });

      expect(result).toBeUndefined();
      sinon.assert.calledOnce(fetchStub);
    });

    it('gives up when the run stays queued', async () => {
      const clock = sinon.useFakeTimers();
      fetchStub.callsFake(() => Promise.resolve(new Response('{"status":"pending"}', { status: 202 })));

      try {
        const pending = ChemicalFetcher.extractFromSds(sheetPath, { interval: 10, timeout: 25 }).catch((error) => error);
        await clock.tickAsync(100);
        expect((await pending).message).toEqual(SDS_STILL_QUEUED);
        sinon.assert.calledThrice(fetchStub);
      } finally {
        clock.restore();
      }
    });
  });

  describe('extractSds', () => {
    const json = (body, status) => new Response(JSON.stringify(body), { status });
    const failure = (promise) => promise.then(() => null, (error) => error);

    it('resolves once the job is queued', async () => {
      fetchStub.resolves(json({ message: 'SDS extraction job submitted', sample_id: 19 }, 202));

      await expect(ChemicalFetcher.extractSds(19)).resolves.toEqual({
        message: 'SDS extraction job submitted', sample_id: 19,
      });
    });

    it('rejects a refused submit with the reason and the status', async () => {
      fetchStub.resolves(json({ error: 'An extraction is already running for this sample.' }, 409));

      const error = await failure(ChemicalFetcher.extractSds(19));

      expect(error.message).toEqual('An extraction is already running for this sample.');
      expect(error.status).toEqual(409);
    });

    it('rejects a failure whose body is not JSON with its status', async () => {
      fetchStub.resolves(new Response('<html>Bad Gateway</html>', { status: 502 }));

      const error = await failure(ChemicalFetcher.extractSds(19));

      expect(error.message).toEqual('HTTP 502');
      expect(error.status).toEqual(502);
    });

    it('rejects a success status that carries an error', async () => {
      fetchStub.resolves(json({ error: 'Chemical not found for this sample' }, 201));

      await expect(ChemicalFetcher.extractSds(19)).rejects.toThrow('Chemical not found for this sample');
    });
  });
});

describe('ChemicalFetcher.saveSafetySheets error reporting', () => {
  afterEach(() => { sinon.restore(); });

  it('lets the reason the server gave reach the caller', () => {
    sinon.stub(global, 'fetch').resolves({
      ok: false,
      status: 422,
      statusText: 'Unprocessable Entity',
      json: () => Promise.resolve({ error: 'It is the same document as AC172380250.', final: true }),
    });

    return ChemicalFetcher.saveSafetySheets({ sample_id: 1 }).then(
      () => { throw new Error('expected a rejection'); },
      (error) => {
        expect(error.message).toEqual('It is the same document as AC172380250.');
        expect(error.final).toBe(true);
      }
    );
  });

  it('marks an ordinary failure as not final', () => {
    sinon.stub(global, 'fetch').resolves({
      ok: false,
      status: 400,
      statusText: 'Bad Request',
      json: () => Promise.resolve({ error: 'Could not retrieve the SDS from the vendor' }),
    });

    return ChemicalFetcher.saveSafetySheets({ sample_id: 1 }).then(
      () => { throw new Error('expected a rejection'); },
      (error) => { expect(error.final).toBe(false); }
    );
  });

  describe('fetchVendorSheet', () => {
    const link = 'https://www.sigmaaldrich.com/DE/en/sds/sigald/179124';
    const pdf = () => new Response('%PDF', { headers: { 'Content-Type': 'application/pdf' } });
    let fetchStub;

    beforeEach(() => { fetchStub = sinon.stub(global, 'fetch'); });
    afterEach(() => { fetchStub.restore(); });

    it('wraps the vendor PDF as a named file', async () => {
      fetchStub.resolves(pdf());
      const file = await ChemicalFetcher.fetchVendorSheet(link, '179124.pdf');
      sinon.assert.calledWith(fetchStub, link);
      expect(file.name).toEqual('179124.pdf');
      expect(file.type).toEqual('application/pdf');
    });

    it('rejects a failed response with its status', async () => {
      fetchStub.resolves(new Response('', { status: 403 }));
      await expect(ChemicalFetcher.fetchVendorSheet(link, 'x.pdf')).rejects.toThrow('the vendor answered 403');
    });

    it('rejects a page that is not a PDF', async () => {
      fetchStub.resolves(new Response('<html>', { headers: { 'Content-Type': 'text/html' } }));
      await expect(ChemicalFetcher.fetchVendorSheet(link, 'x.pdf')).rejects.toThrow('the vendor did not return a PDF');
    });
  });
});
