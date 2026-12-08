import ApiClient, { loadedUser, sessionMismatch } from 'src/api_clients/ChemotionApiClient';
import expect from 'expect';
import sinon from 'sinon';
describe('ChemotionApiClient.deleteRequest', () => {
  let fetchStub;

  beforeEach(() => {
    fetchStub = sinon.stub(global, 'fetch');
    fetchStub.resolves(new Response(JSON.stringify({ ok: true })));
  });

  afterEach(() => {
    fetchStub.restore();
  });

  it('JSON-encodes a non-string body (symmetry with postJson/putJson)', async () => {
    await ApiClient.deleteRequest('/api/v1/attachments/bulk_delete', { body: { ids: [1, 2, 3] } });

    sinon.assert.calledOnce(fetchStub);
    const [url, options] = fetchStub.firstCall.args;
    expect(url).toEqual('/api/v1/attachments/bulk_delete');
    expect(options.method).toEqual('DELETE');
    // The body must be the serialized JSON string, not a coerced "[object Object]"
    expect(options.body).toEqual(JSON.stringify({ ids: [1, 2, 3] }));
    expect(JSON.parse(options.body)).toEqual({ ids: [1, 2, 3] });
  });

  it('does not double-encode a body that is already a string', async () => {
    const preSerialized = JSON.stringify({ ids: [4, 5] });
    await ApiClient.deleteRequest('/api/v1/some/endpoint', { body: preSerialized });

    const [, options] = fetchStub.firstCall.args;
    expect(options.body).toEqual(preSerialized);
  });

  it('leaves a bodyless DELETE untouched', async () => {
    await ApiClient.deleteRequest('/api/v1/attachments/link/1');

    const [, options] = fetchStub.firstCall.args;
    expect(options.method).toEqual('DELETE');
    expect(options.body).toBe(undefined);
  });
});

describe('ChemotionApiClient bodyless write requests', () => {
  let fetchStub;

  beforeEach(() => {
    fetchStub = sinon.stub(global, 'fetch');
    fetchStub.resolves(new Response(JSON.stringify({ success: true })));
  });

  afterEach(() => {
    fetchStub.restore();
  });

  // Regression: putJson('/api/v1/users/two_factor') with no options argument
  // threw "Cannot read properties of undefined (reading 'body')"
  ['putJson', 'postJson', 'patchJson'].forEach((verb) => {
    it(`${verb} works without an options argument`, async () => {
      const result = await ApiClient[verb]('/api/v1/users/two_factor');

      sinon.assert.calledOnce(fetchStub);
      const [, options] = fetchStub.firstCall.args;
      expect(options.body).toBe(undefined);
      expect(result).toEqual({ success: true });
    });
  });
});

describe('ChemotionApiClient CSRF token handling', () => {
  let fetchStub;
  let meta;

  const sentCsrfHeader = () => fetchStub.firstCall.args[1].headers.get('X-CSRF-Token');

  beforeEach(() => {
    fetchStub = sinon.stub(global, 'fetch');
    meta = document.createElement('meta');
    meta.setAttribute('name', 'csrf-token');
    meta.setAttribute('content', 'page-token');
    document.head.appendChild(meta);
  });

  afterEach(() => {
    fetchStub.restore();
    meta.remove();
  });

  it('sends the token from the meta tag to the own origin', async () => {
    fetchStub.resolves(new Response(JSON.stringify({})));

    await ApiClient.postJson('/users/sign_in');

    expect(sentCsrfHeader()).toEqual('page-token');
  });

  it('does not send the token to a foreign host', async () => {
    fetchStub.resolves(new Response(JSON.stringify({})));

    await ApiClient.getJson('https://example.org/some/api');

    expect(sentCsrfHeader()).toBe(null);
  });

  it('replaces the meta token with the rotated one from the response', async () => {
    fetchStub.resolves(new Response(JSON.stringify({}), { headers: { 'X-CSRF-Token': 'rotated-token' } }));

    await ApiClient.postJson('/users/sign_in');

    expect(meta.getAttribute('content')).toEqual('rotated-token');
  });

  it('ignores a token header from a foreign host', async () => {
    fetchStub.resolves(new Response(JSON.stringify({}), { headers: { 'X-CSRF-Token': 'foreign-token' } }));

    await ApiClient.getJson('https://example.org/some/api');

    expect(meta.getAttribute('content')).toEqual('page-token');
  });

  it('keeps the meta token when the response carries none', async () => {
    fetchStub.resolves(new Response(JSON.stringify({})));

    await ApiClient.getJson('/api/v1/anything');

    expect(meta.getAttribute('content')).toEqual('page-token');
  });
});

describe('ChemotionApiClient 204 No Content handling', () => {
  let fetchStub;

  beforeEach(() => {
    fetchStub = sinon.stub(global, 'fetch');
  });

  afterEach(() => {
    fetchStub.restore();
  });

  it('resolves null (does not throw) when the response is 204 with an empty body', async () => {
    // A real 204 has no body; response.json() would throw "Unexpected end of JSON input".
    fetchStub.resolves(new Response(null, { status: 204 }));

    const result = await ApiClient.deleteRequest('/api/v1/collection_shares/1');

    expect(result).toBe(null);
  });

  it('still parses the JSON body for a normal 200 response', async () => {
    fetchStub.resolves(new Response(JSON.stringify({ hello: 'world' }), { status: 200 }));

    const result = await ApiClient.getJson('/api/v1/anything');

    expect(result).toEqual({ hello: 'world' });
  });
});

describe('ChemotionApiClient login token', () => {
  let fetchStub;

  const sentAuthorization = () => fetchStub.firstCall.args[1].headers.get('Authorization');

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    fetchStub = sinon.stub(global, 'fetch');
    fetchStub.resolves(new Response(JSON.stringify({})));
  });

  afterEach(() => {
    fetchStub.restore();
    sessionStorage.clear();
    localStorage.clear();
  });

  it('sends the stored token as a bearer token to the own origin', async () => {
    sessionStorage.setItem('chemotion-auth-token', 'session-token');

    await ApiClient.getJson('/api/v1/users/current');

    expect(sentAuthorization()).toEqual('Bearer session-token');
  });

  it('falls back to a remembered token', async () => {
    localStorage.setItem('chemotion-auth-token', 'remembered-token');

    await ApiClient.getJson('/api/v1/users/current');

    expect(sentAuthorization()).toEqual('Bearer remembered-token');
  });

  it('does not send the token to a foreign host', async () => {
    sessionStorage.setItem('chemotion-auth-token', 'session-token');

    await ApiClient.getJson('https://example.org/some/api');

    expect(sentAuthorization()).toBe(null);
  });
});

describe('ChemotionApiClient session mismatch', () => {
  let fetchStub;
  let reloadStub;

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    fetchStub = sinon.stub(global, 'fetch');
    reloadStub = sinon.stub(sessionMismatch, 'reload');
  });

  afterEach(() => {
    fetchStub.restore();
    reloadStub.restore();
    sessionStorage.clear();
    localStorage.clear();
  });

  const settle = () => new Promise((resolve) => { setTimeout(resolve, 0); });

  it('drops the stored token and reloads the page once', async () => {
    sessionStorage.setItem('chemotion-auth-token', 'stale-token');
    localStorage.setItem('chemotion-auth-token', 'stale-token');
    fetchStub.resolves(new Response(JSON.stringify({ session_mismatch: true }), { status: 401 }));

    await ApiClient.getJson('/api/v1/users/current');
    await settle();

    expect(sessionStorage.getItem('chemotion-auth-token')).toBe(null);
    expect(localStorage.getItem('chemotion-auth-token')).toBe(null);
    sinon.assert.calledOnce(reloadStub);
  });

  it('keeps a remembered token that was not sent', async () => {
    sessionStorage.setItem('chemotion-auth-token', 'sent-token');
    localStorage.setItem('chemotion-auth-token', 'remembered-token');
    fetchStub.resolves(new Response(JSON.stringify({ session_mismatch: true }), { status: 401 }));

    await ApiClient.getJson('/api/v1/users/current');
    await settle();

    expect(sessionStorage.getItem('chemotion-auth-token')).toBe(null);
    expect(localStorage.getItem('chemotion-auth-token')).toEqual('remembered-token');
    sinon.assert.calledOnce(reloadStub);
  });

  it('keeps the token on any other 401', async () => {
    sessionStorage.setItem('chemotion-auth-token', 'a-token');
    fetchStub.resolves(new Response(JSON.stringify({ error: '401 Unauthorized' }), { status: 401 }));

    await ApiClient.getJson('/api/v1/users/current');
    await settle();

    expect(sessionStorage.getItem('chemotion-auth-token')).toEqual('a-token');
    sinon.assert.notCalled(reloadStub);
  });
});

describe('ChemotionApiClient answers for another user', () => {
  let fetchStub;
  let reloadStub;
  let loadedUserId;

  beforeEach(() => {
    fetchStub = sinon.stub(global, 'fetch');
    reloadStub = sinon.stub(sessionMismatch, 'reload');
    loadedUserId = sinon.stub(loadedUser, 'id');
  });

  afterEach(() => {
    fetchStub.restore();
    reloadStub.restore();
    loadedUserId.restore();
  });

  const answerFor = (userId) => new Response(JSON.stringify({}), { headers: { 'X-Chemotion-User-Id': userId } });

  it('reloads the page when the answer is for another user than the loaded one', async () => {
    loadedUserId.returns(7);
    fetchStub.resolves(answerFor('3'));

    await ApiClient.getJson('/api/v1/collections');

    sinon.assert.calledOnce(reloadStub);
  });

  it('does not reload for the loaded user', async () => {
    loadedUserId.returns(7);
    fetchStub.resolves(answerFor('7'));

    await ApiClient.getJson('/api/v1/collections');

    sinon.assert.notCalled(reloadStub);
  });

  it('does not reload while no user is loaded (guest, or before the session check)', async () => {
    loadedUserId.returns(null);
    fetchStub.resolves(answerFor('3'));

    await ApiClient.getJson('/api/v1/users/current');

    sinon.assert.notCalled(reloadStub);
  });

  it('does not reload for an answer without a user (public endpoints)', async () => {
    loadedUserId.returns(7);
    fetchStub.resolves(new Response(JSON.stringify({})));

    await ApiClient.getJson('/api/v1/public/ping');

    sinon.assert.notCalled(reloadStub);
  });
});
