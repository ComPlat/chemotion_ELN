import 'whatwg-fetch';
import expect from 'expect';
import sinon from 'sinon';
import {
  describe, it, beforeEach, afterEach
} from 'mocha';
import ThirdPartyAppFetcher from 'src/fetchers/ThirdPartyAppFetcher';

describe('ThirdPartyAppFetcher.fetchVariationsToken', () => {
  let fetchStub;

  beforeEach(() => {
    fetchStub = sinon.stub(global, 'fetch');
  });

  afterEach(() => {
    fetchStub.restore();
  });

  it('POSTs the selection as a JSON body and returns the parsed body', async () => {
    fetchStub.resolves(new Response(JSON.stringify('https://openstats?url=encoded&method=VariationStatistics')));

    const result = await ThirdPartyAppFetcher.fetchVariationsToken(7, 3, ['u1', 'u2'], ['colA', 'colB']);

    sinon.assert.calledOnce(fetchStub);
    const [calledUrl, calledOpts] = fetchStub.firstCall.args;

    expect(calledUrl).toEqual('/api/v1/third_party_apps/variations_token');
    expect(calledOpts.method).toEqual('POST');
    expect(JSON.parse(calledOpts.body)).toEqual({
      reactionID: 7, appID: 3, variationUuids: ['u1', 'u2'], columnOrder: ['colA', 'colB']
    });
    expect(result).toEqual('https://openstats?url=encoded&method=VariationStatistics');
  });

  it('rejects with the server error instead of resolving the error body', async () => {
    fetchStub.resolves(new Response(JSON.stringify({ error: 'No write access to reaction' }), { status: 403 }));

    await expect(ThirdPartyAppFetcher.fetchVariationsToken(1, 2, ['u1']))
      .rejects.toThrow('No write access to reaction');
  });

  it('rejects with the status when the error answer is not JSON', async () => {
    fetchStub.resolves(new Response('<html>Bad Gateway</html>', { status: 502 }));

    await expect(ThirdPartyAppFetcher.fetchVariationsToken(1, 2, ['u1']))
      .rejects.toThrow('Request failed with status 502');
  });

  it('rejects with a readable error when a success answer is not JSON', async () => {
    fetchStub.resolves(new Response('<html>Login</html>', { status: 200 }));

    await expect(ThirdPartyAppFetcher.fetchVariationsToken(1, 2, ['u1']))
      .rejects.toThrow('Unexpected answer from the server');
  });

  it('rejects on a network error', async () => {
    fetchStub.rejects(new TypeError('Failed to fetch'));

    await expect(ThirdPartyAppFetcher.fetchVariationsToken(1, 2, ['u1'])).rejects.toThrow('Failed to fetch');
  });

  it('sends an empty columnOrder when none is given', async () => {
    fetchStub.resolves(new Response(JSON.stringify('https://openstats')));

    await ThirdPartyAppFetcher.fetchVariationsToken(1, 2, ['only-one']);

    const body = JSON.parse(fetchStub.firstCall.args[1].body);
    expect(body.variationUuids).toEqual(['only-one']);
    expect(body.columnOrder).toEqual([]);
  });
});
