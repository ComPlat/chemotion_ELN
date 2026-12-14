import expect from 'expect';
import sinon from 'sinon';
import ElementGraphFetcher from 'src/fetchers/ElementGraphFetcher';

const jsonResponse = (body, status = 200) => new Response(
  JSON.stringify(body),
  { status, headers: { 'Content-Type': 'application/json' } }
);

describe('ElementGraphFetcher', () => {
  let fetchStub;

  beforeEach(() => {
    fetchStub = sinon.stub(global, 'fetch');
  });

  afterEach(() => {
    fetchStub.restore();
  });

  it('requests the element_graph endpoint with the given params', async () => {
    fetchStub.resolves(jsonResponse({
      root: 'sample:12', radius: 3, truncated: true, nodes: [{ id: 'sample:12' }], edges: [{ id: 'e' }],
    }));

    const result = await ElementGraphFetcher.fetch({ elementType: 'sample', elementId: 12, radius: 3 });

    const url = fetchStub.firstCall.args[0];
    expect(url).toEqual('/api/v1/element_graph?element_type=sample&element_id=12&radius=3');
    expect(result).toEqual({
      root: 'sample:12', radius: 3, truncated: true, nodes: [{ id: 'sample:12' }], edges: [{ id: 'e' }],
    });
  });

  it('defaults radius to 5 and fills missing keys', async () => {
    fetchStub.resolves(jsonResponse({}));

    const result = await ElementGraphFetcher.fetch({ elementType: 'reaction', elementId: 7 });

    expect(fetchStub.firstCall.args[0]).toContain('radius=5');
    expect(result).toEqual({
      root: null, radius: 5, truncated: false, nodes: [], edges: [],
    });
  });

  it('rejects on a 500 response', async () => {
    fetchStub.resolves(jsonResponse({ error: 'boom' }, 500));

    let error = null;
    try {
      await ElementGraphFetcher.fetch({ elementType: 'sample', elementId: 1 });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain('500');
  });

  it('rejects on a network failure', async () => {
    fetchStub.rejects(new Error('offline'));

    let error = null;
    try {
      await ElementGraphFetcher.fetch({ elementType: 'sample', elementId: 1 });
    } catch (e) {
      error = e;
    }
    expect(error.message).toEqual('offline');
  });
});
