import expect from 'expect';
import sinon from 'sinon';
import UsersFetcher from 'src/fetchers/UsersFetcher';
import { SIGN_OUT_KEY } from 'src/utilities/signOutBroadcast';

describe('UsersFetcher.updateUserKetcherOptions', () => {
  let fetchStub;

  beforeEach(() => { fetchStub = sinon.stub(global, 'fetch'); });
  afterEach(() => { fetchStub.restore(); });

  // The endpoint declares `requires :data`; a bare settings object is refused with 400.
  it('sends the settings wrapped in data', async () => {
    fetchStub.resolves(new Response(JSON.stringify({ status: true }), { status: 200 }));
    const settings = { rotationStep: 15, atomColoring: true };

    await UsersFetcher.updateUserKetcherOptions(JSON.stringify(settings));

    const [url, options] = fetchStub.firstCall.args;
    expect(url).toEqual('/api/v1/profiles/editors/ketcher-options');
    expect(options.method).toEqual('PUT');
    expect(JSON.parse(options.body)).toEqual({ data: settings });
  });

  ['not json', 'null', '[1,2]', '"text"'].forEach((value) => {
    it(`sends nothing for ${value}`, async () => {
      expect(await UsersFetcher.updateUserKetcherOptions(value)).toBeNull();
      expect(fetchStub.called).toBe(false);
    });
  });
});

describe('UsersFetcher sign out and session', () => {
  let fetchStub;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    fetchStub = sinon.stub(global, 'fetch');
  });

  afterEach(() => {
    fetchStub.restore();
    localStorage.clear();
    sessionStorage.clear();
  });

  describe('.logoutUser', () => {
    it('tells the other tabs of this browser after signing out', async () => {
      fetchStub.resolves(new Response(null, { status: 204 }));

      await UsersFetcher.logoutUser();

      expect(fetchStub.firstCall.args[0]).toEqual('/users/sign_out');
      expect(localStorage.getItem(SIGN_OUT_KEY)).toBeTruthy();
    });

    it('tells them with a new value each time, so every sign out is seen', async () => {
      fetchStub.callsFake(() => Promise.resolve(new Response(null, { status: 204 })));

      await UsersFetcher.logoutUser();
      const first = localStorage.getItem(SIGN_OUT_KEY);
      await UsersFetcher.logoutUser();

      expect(localStorage.getItem(SIGN_OUT_KEY)).not.toEqual(first);
    });
  });

  describe('.fetchSessionUser', () => {
    beforeEach(() => {
      fetchStub.callsFake(() => Promise.resolve(new Response(JSON.stringify({ user: { id: 1 } }))));
      sessionStorage.setItem('chemotion-auth-token', 'a-token');
    });

    it('asks about the browser session without the stored login token', async () => {
      await UsersFetcher.fetchSessionUser();

      const [url, options] = fetchStub.firstCall.args;
      expect(url).toEqual('/api/v1/users/current');
      expect(options.headers.has('Authorization')).toBe(false);
    });

    it('leaves other requests with the stored login token', async () => {
      await UsersFetcher.fetchCurrentUser();

      expect(fetchStub.firstCall.args[1].headers.get('Authorization')).toEqual('Bearer a-token');
    });
  });
});
