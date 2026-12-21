/* eslint-disable import/no-unresolved */
import expect from 'expect';
import sinon from 'sinon';
import { applySnapshot, getSnapshot } from 'mobx-state-tree';
import { rootStore } from 'src/stores/mobx/RootStore';
import TenantConfigItemsFetcher from 'src/fetchers/TenantConfigItemsFetcher';

// RootStore is a module singleton: capture the pristine snapshot at load time and reapply it per test
// (same idiom as CollectionsStore.spec.js).
const pristineSnapshot = getSnapshot(rootStore.tenantConfigItemsStore);

const PLACEHOLDER = '********';

const item = (key, overrides = {}) => ({
  key,
  read_only: false,
  description: null,
  value: null,
  secret: false,
  secret_clearable: null,
  type: 'String',
  ...overrides,
});

const payload = () => ({
  items: [
    item('compute_config.allowed_uids', { type: 'Array', description: 'Allowed user ids' }),
    item('compute_config.hmac_secret', {
      value: PLACEHOLDER, secret: true, secret_clearable: true,
    }),
    item('converter.url', { value: 'http://converter:4000' }),
    item('converter.timeout', { value: 30, type: 'Integer', read_only: true }),
  ],
});

describe('TenantConfigItemsStore', () => {
  let fetchStub;
  let updateStub;
  let store;

  beforeEach(() => {
    fetchStub = sinon.stub(TenantConfigItemsFetcher, 'fetchConfigItems');
    updateStub = sinon.stub(TenantConfigItemsFetcher, 'updateConfigItems');
    applySnapshot(rootStore.tenantConfigItemsStore, pristineSnapshot);
    store = rootStore.tenantConfigItemsStore;
  });

  afterEach(() => {
    fetchStub.restore();
    updateStub.restore();
  });

  describe('.load', () => {
    it('groups the items into one section per main key and selects the first section', async () => {
      fetchStub.resolves(payload());

      const result = await store.load();

      expect(result).toBe(true);
      expect(store.sectionNames).toEqual(['compute_config', 'converter']);
      expect(store.selectedSection).toEqual('compute_config');
      expect(store.currentSection.entries.map((entry) => entry.key))
        .toEqual(['compute_config.allowed_uids', 'compute_config.hmac_secret']);
      expect(store.entryByKey('converter.url').value).toEqual('http://converter:4000');
      expect(store.entryByKey('converter.timeout').read_only).toBe(true);
      expect(store.loading).toBe(false);
      expect(store.loadError).toBe(false);
    });

    it('turns the nulls of the payload into the model defaults', async () => {
      fetchStub.resolves(payload());

      await store.load();

      const allowedUids = store.entryByKey('compute_config.allowed_uids');
      expect(allowedUids.description).toEqual('Allowed user ids');
      expect(allowedUids.secret_clearable).toBe(false);
      expect(store.entryByKey('converter.url').description).toEqual('');
      const secret = store.entryByKey('compute_config.hmac_secret');
      expect(secret.value).toEqual(PLACEHOLDER);
      expect(secret.secret_clearable).toBe(true);
    });

    it('keeps the selected section on a reload while it still exists', async () => {
      fetchStub.resolves(payload());
      await store.load();
      store.selectSection('converter');

      await store.load();

      expect(store.selectedSection).toEqual('converter');
    });

    it('maps a falsy (failed) response to loadError instead of throwing', async () => {
      fetchStub.resolves(undefined);

      const result = await store.load();

      expect(result).toBe(false);
      expect(store.loadError).toBe(true);
      expect(store.sections.length).toEqual(0);
    });

    it('maps a refused request ({ error }, e.g. 401) to loadError as well', async () => {
      fetchStub.resolves({ error: '401 Unauthorized' });

      const result = await store.load();

      expect(result).toBe(false);
      expect(store.loadError).toBe(true);
    });

    it('clears loadError again on a successful reload (the Retry path)', async () => {
      fetchStub.resolves(undefined);
      await store.load();
      fetchStub.resolves(payload());

      await store.load();

      expect(store.loadError).toBe(false);
      expect(store.sectionNames).toEqual(['compute_config', 'converter']);
    });
  });

  describe('.save', () => {
    beforeEach(async () => {
      fetchStub.resolves(payload());
      await store.load();
    });

    it('sends the changed keys in one request and takes over the items the server answers', async () => {
      updateStub.resolves({
        items: [
          item('compute_config.allowed_uids', { value: [2, 3], type: 'Array' }),
          item('compute_config.hmac_secret', {
            value: PLACEHOLDER, secret: true, secret_clearable: true,
          }),
        ],
      });

      const result = await store.save('compute_config', {
        'compute_config.allowed_uids': [2, 3], 'compute_config.hmac_secret': 'new-secret-value',
      });

      expect(result).toEqual({ saved: true, errors: {} });
      expect(updateStub.calledOnce).toBe(true);
      expect(updateStub.firstCall.args[0]).toEqual({
        values: { 'compute_config.allowed_uids': [2, 3], 'compute_config.hmac_secret': 'new-secret-value' },
      });
      expect(store.entryByKey('compute_config.allowed_uids').value).toEqual([2, 3]);
      expect(store.entryByKey('compute_config.hmac_secret').value).toEqual(PLACEHOLDER);
      // the typed secret is passed through, never kept in the tree
      expect(JSON.stringify(getSnapshot(store))).not.toContain('new-secret-value');
    });

    it('takes over the fallback value and the secret flags after a tenant value was removed', async () => {
      updateStub.resolves({
        items: [item('compute_config.hmac_secret', {
          value: PLACEHOLDER, secret: true, secret_clearable: false,
        })],
      });

      const result = await store.save('compute_config', { 'compute_config.hmac_secret': null });

      expect(result.saved).toBe(true);
      const secret = store.entryByKey('compute_config.hmac_secret');
      expect(secret.value).toEqual(PLACEHOLDER); // an operator value (ENV) still sets it
      expect(secret.secret_clearable).toBe(false);
      expect(fetchStub.calledOnce).toBe(true); // only the load of beforeEach, no re-read
    });

    it('takes over a removed value as null when no lower tier sets it', async () => {
      updateStub.resolves({ items: [item('converter.url')] });

      await store.save('converter', { 'converter.url': null });

      expect(store.entryByKey('converter.url').value).toBe(null);
    });

    it('returns the per-key errors of a rejected save and leaves everything untouched', async () => {
      updateStub.resolves({ error: 'invalid values', errors: { 'converter.url': 'must be a String' } });

      const result = await store.save('converter', { 'converter.url': 'http://attempted:4000' });

      expect(result).toEqual({ saved: false, errors: { 'converter.url': 'must be a String' } });
      expect(store.entryByKey('converter.url').value).toEqual('http://converter:4000');
    });

    it('maps a failed (undefined) or refused ({ error }) request to a failure without errors', async () => {
      updateStub.resolves(undefined);
      expect(await store.save('converter', { 'converter.url': 'x' })).toEqual({ saved: false, errors: {} });

      updateStub.resolves({ error: '401 Unauthorized' });
      expect(await store.save('converter', { 'converter.url': 'x' })).toEqual({ saved: false, errors: {} });
      expect(store.entryByKey('converter.url').value).toEqual('http://converter:4000');
    });
  });

  describe('.entryByKey', () => {
    it('finds an entry in any section and answers null for an unknown key', async () => {
      fetchStub.resolves(payload());
      await store.load();

      expect(store.entryByKey('converter.timeout').value).toEqual(30);
      expect(store.entryByKey('converter.unknown')).toBe(null);
    });
  });
});
