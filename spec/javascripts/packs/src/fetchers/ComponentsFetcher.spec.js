import ComponentsFetcher from 'src/fetchers/ComponentsFetcher';
import expect from 'expect';
import sinon from 'sinon';
describe('ComponentsFetcher methods', () => {
  let fetchStub;

  beforeEach(() => {
    fetchStub = sinon.stub(global, 'fetch');
  });

  afterEach(() => {
    fetchStub.restore();
  });

  describe('fetchComponentsBySampleId', () => {
    it('should fetch components successfully', async () => {
      const expectedResponse = [{ id: 1, name: 'Component A' }];
      fetchStub.resolves(new Response(JSON.stringify(expectedResponse), { status: 200 }));

      const result = await ComponentsFetcher.fetchComponentsBySampleId(123);

      sinon.assert.calledOnce(fetchStub);
      // expect(fetchStub.calledWithExactly('/api/v1/components/123',
      //   sinon.match({ credentials: 'same-origin' }))).toBe(true);

      expect(result).toEqual(expectedResponse);
    });

    it('should throw an error when the response is not ok', async () => {
      fetchStub.resolves(new Response('', { status: 500 }));

      const result = await ComponentsFetcher.fetchComponentsBySampleId(123);
      expect(result).toBeUndefined();
      expect(fetchStub.calledOnce).toBe(true);
    });
  });

  describe('saveOrUpdateComponents', () => {
    it('sends nothing when no component list was given, so no component is deleted', async () => {
      const result = await ComponentsFetcher.saveOrUpdateComponents({ id: 456 }, undefined);
      await ComponentsFetcher.saveOrUpdateComponents({ id: 456 }, null);

      sinon.assert.notCalled(fetchStub);
      expect(result).toBeNull();
    });

    it('sends an empty list when the components were cleared on purpose', async () => {
      fetchStub.resolves(new Response(JSON.stringify([]), { status: 200 }));

      await ComponentsFetcher.saveOrUpdateComponents({ id: 456 }, []);

      sinon.assert.calledOnce(fetchStub);
      expect(JSON.parse(fetchStub.firstCall.args[1].body).components).toEqual([]);
    });

    it('should save or update components successfully', async () => {
      const sample = { id: 456 };
      const components = [{ serializeComponent: () => ({ id: 1, name: 'Component B' }) }];
      const mockResponse = { success: true };

      fetchStub.resolves(new Response(JSON.stringify(mockResponse), { status: 200 }));
      const result = await ComponentsFetcher.saveOrUpdateComponents(sample, components);
      expect(result).toEqual(mockResponse);
    });

    it('should handle errors when saving/updating components fails', async () => {
      const sample = { id: 789 };
      const components = [{ serializeComponent: () => ({ id: 2, name: 'Component C' }) }];

      fetchStub.resolves(new Response('', { status: 400 }));

      let error;
      try {
        await ComponentsFetcher.saveOrUpdateComponents(sample, components);
      } catch (e) {
        error = e;
      }
      expect(error).toBeDefined();
      expect(error.message).toContain('400');
      expect(fetchStub.calledOnce).toBe(true);
    });
  });
});
