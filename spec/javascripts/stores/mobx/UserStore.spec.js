import expect from 'expect';
import sinon from 'sinon';
import UserStore, { tokenUserId } from 'src/stores/mobx/UserStore';
import { loadedUser } from 'src/api_clients/ChemotionApiClient';
import UsersFetcher from 'src/fetchers/UsersFetcher';
import { addMiddleware, destroy } from 'mobx-state-tree';

// stores created by a spec; destroyed after each one
const createdStores = [];
const createStore = () => {
  const store = UserStore.create({});
  createdStores.push(store);
  return store;
};

const destroyCreatedStores = () => {
  createdStores.splice(0).forEach((store) => destroy(store));
};

// a token-shaped string whose payload carries the given user id (not signed)
const fakeToken = (userId) => {
  const encode = (obj) => btoa(JSON.stringify(obj)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${encode({ alg: 'HS256' })}.${encode({ user_id: userId, purpose: 'login' })}.signature`;
};

describe('UserStore#syncSession', () => {
  afterEach(destroyCreatedStores);

  let fetchStub;
  let store;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    fetchStub = sinon.stub(UsersFetcher, 'fetchCurrentUser');
  });

  afterEach(() => {
    fetchStub.restore();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('is not checked before the server was asked', () => {
    store = createStore();

    expect(store.sessionChecked).toBe(false);
  });

  it('takes the role from the server when a session exists but nothing was stored (OmniAuth login)', async () => {
    fetchStub.resolves({ user: { id: 7, name: 'Jane Doe', type: 'Person' } });
    store = createStore();
    expect(store.role).toEqual('Guest');

    await store.syncSession();

    expect(store.role).toEqual('Person');
    expect(localStorage.getItem('chemotion-role')).toEqual('Person');
    expect(store.currentUser.id).toEqual(7);
    expect(store.sessionChecked).toBe(true);
  });

  it('replaces a stored role that does not match the server', async () => {
    localStorage.setItem('chemotion-role', 'Person');
    fetchStub.resolves({ user: { id: 1, name: 'Admin', type: 'Admin' } });
    store = createStore();

    await store.syncSession();

    expect(store.role).toEqual('Admin');
  });

  it('falls back to Guest and drops the stored token when the session has expired', async () => {
    localStorage.setItem('chemotion-role', 'Person');
    localStorage.setItem('chemotion-auth-token', 'expired-token');
    fetchStub.resolves({ error: '401 Unauthorized' });
    store = createStore();

    await store.syncSession();

    expect(store.role).toEqual('Guest');
    expect(store.currentUser).toBe(null);
    expect(localStorage.getItem('chemotion-auth-token')).toBe(null);
    expect(store.sessionChecked).toBe(true);
  });

  it('keeps the stored role when the server could not be reached', async () => {
    localStorage.setItem('chemotion-role', 'Person');
    // ApiClient resolves with undefined after logging a network error
    fetchStub.resolves(undefined);
    store = createStore();

    await store.syncSession();

    expect(store.role).toEqual('Person');
    expect(store.sessionChecked).toBe(true);
  });

  it('drops a stored token of another user', async () => {
    sessionStorage.setItem('chemotion-auth-token', fakeToken(3));
    fetchStub.resolves({ user: { id: 7, name: 'Jane Doe', type: 'Person' } });
    store = createStore();

    await store.syncSession();

    expect(sessionStorage.getItem('chemotion-auth-token')).toBe(null);
    expect(store.authToken).toBe(null);
    expect(store.currentUser.id).toEqual(7);
  });

  it('removes only the stored token of another user', async () => {
    const remembered = fakeToken(7);
    sessionStorage.setItem('chemotion-auth-token', fakeToken(3));
    localStorage.setItem('chemotion-auth-token', remembered);
    fetchStub.resolves({ user: { id: 7, name: 'Jane Doe', type: 'Person' } });
    store = createStore();

    await store.syncSession();

    expect(sessionStorage.getItem('chemotion-auth-token')).toBe(null);
    expect(localStorage.getItem('chemotion-auth-token')).toEqual(remembered);
    expect(store.authToken).toEqual(remembered);
  });

  it('tells the API client which user the page has loaded', async () => {
    fetchStub.resolves({ user: { id: 7, name: 'Jane Doe', type: 'Person' } });
    store = createStore();
    expect(loadedUser.id()).toBe(null);

    await store.syncSession();

    expect(loadedUser.id()).toEqual(7);
    store.logout();
    expect(loadedUser.id()).toBe(null);
  });

  it('keeps the loaded user of another store when an older store is destroyed', async () => {
    const older = createStore();
    fetchStub.resolves({ user: { id: 7, name: 'Jane Doe', type: 'Person' } });
    store = createStore();
    await store.syncSession();

    destroy(older);

    expect(loadedUser.id()).toEqual(7);
  });

  it('leaves a session mismatch to the API client, without signing out or asking again', async () => {
    localStorage.setItem('chemotion-role', 'Person');
    fetchStub.resolves({ error: 'mismatch', session_mismatch: true });
    store = createStore();
    const actions = [];
    addMiddleware(store, (call, next) => { actions.push(call.name); next(call); });

    await store.syncSession();

    sinon.assert.calledOnce(fetchStub);
    expect(actions).not.toContain('logout');
    expect(store.role).toEqual('Person');
  });

  it('keeps a stored token of the signed-in user', async () => {
    const token = fakeToken(7);
    sessionStorage.setItem('chemotion-auth-token', token);
    fetchStub.resolves({ user: { id: 7, name: 'Jane Doe', type: 'Person' } });
    store = createStore();

    await store.syncSession();

    expect(sessionStorage.getItem('chemotion-auth-token')).toEqual(token);
  });
});

describe('UserStore#setAuthToken', () => {
  afterEach(destroyCreatedStores);

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('keeps the token for this tab only by default', () => {
    createStore().setAuthToken('a-token');

    expect(sessionStorage.getItem('chemotion-auth-token')).toEqual('a-token');
    expect(localStorage.getItem('chemotion-auth-token')).toBe(null);
  });

  it('keeps the token in localStorage when the user is remembered', () => {
    createStore().setAuthToken('a-token', { persist: true });

    expect(localStorage.getItem('chemotion-auth-token')).toEqual('a-token');
    expect(sessionStorage.getItem('chemotion-auth-token')).toBe(null);
  });

  it('removes the token from both storages on logout', () => {
    localStorage.setItem('chemotion-auth-token', 'old');
    sessionStorage.setItem('chemotion-auth-token', 'old');
    const store = createStore();

    store.logout();

    expect(localStorage.getItem('chemotion-auth-token')).toBe(null);
    expect(sessionStorage.getItem('chemotion-auth-token')).toBe(null);
  });
});

describe('tokenUserId', () => {
  it('reads the user id from the token payload', () => {
    expect(tokenUserId(fakeToken(42))).toEqual(42);
  });

  it('is null for something that is not a token', () => {
    expect(tokenUserId('not-a-token')).toBe(null);
    expect(tokenUserId(null)).toBe(null);
  });
});
