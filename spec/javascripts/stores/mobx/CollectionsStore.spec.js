/* eslint-disable import/no-unresolved */
import expect from 'expect';
import sinon from 'sinon';
import toast from 'react-hot-toast';
import { RootStore } from 'src/stores/mobx/RootStore';
import { Collection } from 'src/stores/mobx/CollectionsStore';
import ElementActions from 'src/stores/alt/actions/ElementActions';
import UIActions from 'src/stores/alt/actions/UIActions';
import UIStore from 'src/stores/alt/stores/UIStore';
import CollectionElementsFetcher from 'src/fetchers/CollectionElementsFetcher';
import CollectionsFetcher from 'src/fetchers/CollectionsFetcher';
import CollectionSharesFetcher from 'src/fetchers/CollectionSharesFetcher';

// Pins removeElementsFromCollection's return contract { success, lockedSampleIds }. moveElementsToCollection
// and the lock toast both branch on it, and the fetcher's return-shape change (boolean -> object|null|
// undefined) is otherwise untested: restoring `handleResponseSuccess: (r) => r.ok` on the fetcher would
// make lockedSampleIds empty and the "sample locked" toast silently never fire — these cases catch that.
describe('CollectionsStore', () => {
  const params = { collection_id: 1, ui_state: { currentCollection: { id: 1 } } };
  let deleteStub;
  let refreshStub;
  let store;

  beforeEach(() => {
    // Stub at the fetcher boundary: the store maps deleteElementsFromCollection's
    // null / body / undefined into { success, lockedSampleIds }.
    deleteStub = sinon.stub(CollectionElementsFetcher, 'deleteElementsFromCollection');
    // isolate from the alt dispatcher / element refetch
    refreshStub = sinon.stub(ElementActions, 'refreshElementsAfterCollectionChanges');
    store = RootStore.create({}).collectionsStore;
  });

  afterEach(() => {
    deleteStub.restore();
    refreshStub.restore();
  });

  describe('.removeElementsFromCollection', () => {
    it('maps a 204 No Content to success with no locked samples', async () => {
      deleteStub.resolves(null);

      const result = await store.removeElementsFromCollection(params);

      expect(result).toEqual({ success: true, lockedSampleIds: [] });
    });

    it('maps a 200 body to the reported locked sample ids', async () => {
      deleteStub.resolves({ locked_sample_ids: [7, 9] });

      const result = await store.removeElementsFromCollection(params);

      expect(result).toEqual({ success: true, lockedSampleIds: [7, 9] });
    });

    it('still returns the locked ids when notifyLock is false (the move path relies on this)', async () => {
      deleteStub.resolves({ locked_sample_ids: [3] });

      const result = await store.removeElementsFromCollection(params, { notifyLock: false });

      expect(result).toEqual({ success: true, lockedSampleIds: [3] });
    });

    it('maps a request failure to success:false', async () => {
      deleteStub.resolves(undefined);

      const result = await store.removeElementsFromCollection(params);

      expect(result).toEqual({ success: false, lockedSampleIds: [] });
    });
  });

  // Regression coverage: bulkUpdate (the Collection Management modal's Save handler)
  // used to fire this without awaiting it and always clear the dirty flag right after -
  // so a failed save hid the Save button with the edit unsaved and no error shown. Both
  // failure shapes the fetcher chain can produce (a resolved-falsy 4xx/5xx body, and a
  // rejected promise from a network/parse error) must leave own_collections untouched
  // and report failure so the caller knows not to clear the flag.
  describe('.bulkUpdateCollection', () => {
    let bulkUpdateStub;

    beforeEach(() => {
      bulkUpdateStub = sinon.stub(CollectionsFetcher, 'buldUpdateForOwnCollections');
    });

    afterEach(() => {
      bulkUpdateStub.restore();
    });

    it('applies the returned collections and returns true on success', async () => {
      const updated = [{ id: 1, label: 'Updated', ancestry: '/', is_locked: false }];
      bulkUpdateStub.resolves(updated);

      const result = await store.bulkUpdateCollection([{ id: 1, label: 'Updated' }]);

      expect(result).toBe(true);
      expect(store.own_collections.map((c) => c.label)).toEqual(['Updated']);
    });

    it('leaves own_collections untouched and returns false on a falsy (failed) response', async () => {
      store.setOwnCollections([{ id: 1, label: 'Original', ancestry: '/', is_locked: false }]);
      bulkUpdateStub.resolves(undefined);

      const result = await store.bulkUpdateCollection([{ id: 1, label: 'Attempted' }]);

      expect(result).toBe(false);
      expect(store.own_collections.map((c) => c.label)).toEqual(['Original']);
    });

    it('leaves own_collections untouched and returns false when the request rejects', async () => {
      store.setOwnCollections([{ id: 1, label: 'Original', ancestry: '/', is_locked: false }]);
      bulkUpdateStub.rejects(new Error('network error'));

      const result = await store.bulkUpdateCollection([{ id: 1, label: 'Attempted' }]);

      expect(result).toBe(false);
      expect(store.own_collections.map((c) => c.label)).toEqual(['Original']);
    });
  });

  describe('.renameCollection', () => {
    let updateStub;

    beforeEach(() => {
      updateStub = sinon.stub(CollectionsFetcher, 'updateCollection');
      store.setOwnCollections([
        { id: 1, label: 'Parent', ancestry: '/', is_locked: false },
        { id: 2, label: 'Child', ancestry: '/1/', is_locked: false },
      ]);
      store.setOwnCollectionTree();
    });

    afterEach(() => {
      updateStub.restore();
      UIActions.selectCollectionWithoutUpdating(null);
    });

    it('sends only the trimmed label and relabels own_collections and the tree', async () => {
      updateStub.resolves({ id: 2, label: 'Renamed', ancestry: '/1/', is_locked: false });

      const result = await store.renameCollection(2, '  Renamed  ');

      expect(result).toBeTruthy();
      expect(updateStub.calledOnceWithExactly(2, { label: 'Renamed' })).toBe(true);
      expect(store.find(2).label).toBe('Renamed');
      expect(store.own_collection_tree.children[0].children[0].label).toBe('Renamed');
    });

    it('re-sorts unpositioned siblings in both trees, leaving positioned siblings first', async () => {
      store.setOwnCollections([
        { id: 3, label: 'Peer', ancestry: '/1/', is_locked: false },
        { id: 4, label: 'Pinned', position: 1, ancestry: '/1/', is_locked: false },
      ]);
      store.setOwnCollectionTree();
      updateStub.resolves({ id: 2, label: 'Zulu' });

      await store.renameCollection(2, 'Zulu');

      expect(store.find(1).children.map((c) => c.id)).toEqual([4, 3, 2]);
      expect(store.own_collection_tree.children[0].children.map((c) => c.id)).toEqual([4, 3, 2]);
    });

    it('carries the expanded state over to the new label', async () => {
      store.addToggledTreeItem(1, 'Parent');
      updateStub.resolves({ id: 1, label: 'New Parent', ancestry: '/', is_locked: false });

      await store.renameCollection(1, 'New Parent');

      expect(store.toggled_tree_items.slice()).toEqual(['1-New Parent']);
    });

    it('updates the label of the current collection', async () => {
      UIActions.selectCollectionWithoutUpdating({ id: 2, label: 'Child', is_locked: false });
      updateStub.resolves({ id: 2, label: 'Renamed', ancestry: '/1/', is_locked: false });

      await store.renameCollection(2, 'Renamed');

      expect(UIStore.getState().currentCollection).toEqual({ id: 2, label: 'Renamed', is_locked: false });
    });

    it('does not send a request for a blank label', async () => {
      const result = await store.renameCollection(2, '   ');

      expect(result).toBe(null);
      expect(updateStub.called).toBe(false);
    });

    it('leaves the label untouched and returns null when the request fails', async () => {
      updateStub.rejects(new Error('network error'));

      const result = await store.renameCollection(2, 'Renamed');

      expect(result).toBe(null);
      expect(store.find(2).label).toBe('Child');
      expect(store.own_collection_tree.children[0].children[0].label).toBe('Child');
    });
  });

  // Regression coverage: apply_to_subcollections/include_new_subcollections can cascade an edit
  // onto descendants not previously shared, but PUT's response only ever carries the one edited
  // share — never the cascade's effect on those descendants' `shared` flag — so own_collections
  // has to be refetched to pick it up, the same way addCollectionShare/deleteCollectionShare
  // already do. Without this, the owner's own tree kept showing newly-cascaded subcollections as
  // unshared until a page reload.
  describe('.updateCollectionShare', () => {
    let updateStub;
    let fetchCollectionsStub;
    let getSharedWithUsersStub;

    beforeEach(() => {
      updateStub = sinon.stub(CollectionSharesFetcher, 'updateCollectionShare');
      fetchCollectionsStub = sinon.stub(CollectionsFetcher, 'fetchCollections').resolves({ own: [], shared_with_me: [] });
      // Unrelated to what this action's tested for — stubbed only so the store's own
      // getSharedWithUsers call doesn't attempt a real network request in this environment.
      getSharedWithUsersStub = sinon.stub(CollectionSharesFetcher, 'getCollectionSharedWithUsers').resolves([]);
    });

    afterEach(() => {
      updateStub.restore();
      fetchCollectionsStub.restore();
      getSharedWithUsersStub.restore();
    });

    it('refetches collections on a successful update', async () => {
      updateStub.resolves({ collection_id: 1 });

      await store.updateCollectionShare(7, { permission_level: 1, apply_to_subcollections: true });

      expect(fetchCollectionsStub.called).toBe(true);
    });

    it('says why a refused update was not saved', async () => {
      updateStub.resolves({ error: 'field access above your own: location' });
      const toastStub = sinon.stub(toast, 'error');

      await store.updateCollectionShare(7, { permission_level: 1 });

      expect(fetchCollectionsStub.called).toBe(false);
      expect(toastStub.firstCall.args[0]).toBe('field access above your own: location');
      toastStub.restore();
    });

    it('does not refetch when the update fails (falsy response)', async () => {
      updateStub.resolves(undefined);

      await store.updateCollectionShare(7, { permission_level: 1 });

      expect(fetchCollectionsStub.called).toBe(false);
    });
  });

  // Regression coverage for ComPlat/chemotion-eln#598: adding a collection (via the "+"
  // button, or "Assign/Move to Collection" with a brand-new name) used to rebuild
  // own_collection_tree from own_collections unconditionally, silently discarding any
  // pending rename/reorder that only lived in own_collection_tree so far.
  describe('.addNewCollectionToOwnCollection (via .addCollection)', () => {
    let addStub;

    beforeEach(() => {
      addStub = sinon.stub(CollectionsFetcher, 'addCollection');
    });

    afterEach(() => {
      addStub.restore();
    });

    it('preserves a pending rename elsewhere in the tree when adding at root', async () => {
      store.setOwnCollections([{ id: 1, label: 'Original Label', ancestry: '/', is_locked: false }]);
      // Simulate an unsaved rename: own_collection_tree diverges from own_collections.
      store.setOwnCollectionTree({
        children: [{ id: 1, label: 'Pending Rename', ancestry: '/', is_locked: false, children: [] }],
      });
      addStub.resolves({ id: 2, label: 'New Collection', ancestry: '/', is_locked: false });

      await store.addCollection({ label: 'New Collection', parent_id: '' }, true);

      const { children } = store.own_collection_tree;
      // 'New Collection' sorts alphabetically before 'Pending Rename' - and the
      // pending rename itself (not 'Original Label') must still be there.
      expect(children.map((c) => [c.id, c.label])).toEqual([
        [2, 'New Collection'],
        [1, 'Pending Rename'],
      ]);
    });

    it('inserts the new node at its natural sorted position without re-sorting an existing pending reorder', async () => {
      store.setOwnCollections([
        { id: 30, label: 'Zebra', ancestry: '/', is_locked: false },
        { id: 40, label: 'Apple', ancestry: '/', is_locked: false },
      ]);
      // Pending manual drag-reorder: Zebra before Apple (not alphabetical).
      store.setOwnCollectionTree({
        children: [
          { id: 30, label: 'Zebra', ancestry: '/', is_locked: false, children: [] },
          { id: 40, label: 'Apple', ancestry: '/', is_locked: false, children: [] },
        ],
      });
      addStub.resolves({ id: 50, label: 'Mango', ancestry: '/', is_locked: false });

      await store.addCollection({ label: 'Mango', parent_id: '' }, true);

      // Mango slots in ahead of Zebra (alphabetically); Zebra/Apple's pending
      // relative order is left exactly as the user arranged it.
      expect(store.own_collection_tree.children.map((c) => c.id)).toEqual([50, 30, 40]);
    });

    it('inserts under the correct parent without disturbing sibling order (pending reorder)', async () => {
      store.setOwnCollections([
        { id: 10, label: 'B', ancestry: '/', is_locked: false },
        { id: 20, label: 'A', ancestry: '/', is_locked: false },
      ]);
      // Pending reorder: B before A, not the alphabetical order own_collections would sort to.
      store.setOwnCollectionTree({
        children: [
          { id: 10, label: 'B', ancestry: '/', is_locked: false, children: [] },
          {
            id: 20, label: 'A', ancestry: '/', is_locked: false, children: [
              { id: 21, label: 'A-child', ancestry: '/20/', is_locked: false, children: [] },
            ],
          },
        ],
      });
      addStub.resolves({ id: 22, label: 'New Sub', ancestry: '/20/', is_locked: false });

      await store.addCollection({ label: 'New Sub', parent_id: 20 }, true);

      const { children } = store.own_collection_tree;
      expect(children.map((c) => c.id)).toEqual([10, 20]);
      expect(children[1].children.map((c) => c.id)).toEqual([21, 22]);
    });

    it('falls back to a sorted top-level push when the parent cannot be found', async () => {
      store.setOwnCollections([{ id: 1, label: 'X', ancestry: '/', is_locked: false }]);
      store.setOwnCollectionTree({
        children: [{ id: 1, label: 'X', ancestry: '/', is_locked: false, children: [] }],
      });
      // ancestry points at a parent (999) not present in the current tree.
      addStub.resolves({ id: 2, label: 'Orphaned', ancestry: '/999/', is_locked: false });

      await store.addCollection({ label: 'Orphaned', parent_id: 999 }, true);

      // 'Orphaned' sorts alphabetically before 'X'.
      expect(store.own_collection_tree.children.map((c) => c.id)).toEqual([2, 1]);
    });

    it('rebuilds from own_collections when own_collection_tree has not been initialized yet', async () => {
      store.setOwnCollections([{ id: 1, label: 'X', ancestry: '/', is_locked: false }]);
      // Before the first fetch/setOwnCollectionTree call, own_collection_tree is the
      // frozen type's default `{}` (no `children` array yet) - not null.
      expect(store.own_collection_tree.children).toEqual(undefined);
      addStub.resolves({ id: 2, label: 'New Collection', ancestry: '/', is_locked: false });

      await store.addCollection({ label: 'New Collection', parent_id: '' }, true);

      expect(store.own_collection_tree.children.map((c) => c.id).sort()).toEqual([1, 2]);
    });
  });

  // Regression coverage: closing the Collection Management modal without saving used to
  // clear only the update_tree dirty flag, leaving own_collection_tree with the unsaved
  // edit still in it. Reopening the modal reseeded the tree from that stale state, but
  // update_tree was already false, so the Save button (gated on update_tree) never
  // reappeared - the user was stuck viewing unsaved changes with no way to save or discard
  // them.
  describe('.discardOwnCollectionTreeChanges', () => {
    it('rebuilds own_collection_tree from own_collections and clears the dirty flag', () => {
      store.setOwnCollections([{ id: 1, label: 'Original Label', ancestry: '/', is_locked: false }]);
      // Simulate an unsaved rename: own_collection_tree diverges from own_collections.
      store.setOwnCollectionTree({
        children: [{ id: 1, label: 'Pending Rename', ancestry: '/', is_locked: false, children: [] }],
      });
      store.setUpdateTree(true);

      store.discardOwnCollectionTreeChanges();

      expect(store.own_collection_tree.children.map((c) => [c.id, c.label])).toEqual([
        [1, 'Original Label'],
      ]);
      expect(store.update_tree).toBe(false);
    });
  });

  // The repository subtree is the one place where the array being built cannot contain the node's
  // parent (the repository collection is held on its own store field, never pushed into its own
  // `children`). Routing a `transferred` collection into `own_collections` instead is what put it
  // into the collection-management payload, where UpdateTree persisted it as a root.
  describe('.setOwnCollections', () => {
    const repositoryRoot = {
      id: 1, label: 'chemotion-repository.net', ancestry: '/', position: null, is_locked: true,
    };
    // an ordinary collection an archive import recreated under the same label
    const importedDuplicate = {
      id: 2, label: 'chemotion-repository.net', ancestry: '/', position: 3, is_locked: false,
    };
    const transferred = {
      id: 3, label: 'transferred', ancestry: '/1/', position: null, is_locked: false,
    };

    it('keeps the repository subtree out of own_collections when a duplicate label exists', () => {
      store.setOwnCollections([repositoryRoot, importedDuplicate, transferred]);

      expect(store.chemotion_repository_collection.id).toEqual(1);
      expect(store.chemotion_repository_collection.children.map((c) => c.id)).toEqual([3]);
      expect(store.own_collections.map((c) => c.id)).not.toContain(3);
    });

    it('surfaces the unlocked duplicate as an ordinary collection', () => {
      store.setOwnCollections([repositoryRoot, importedDuplicate, transferred]);

      expect(store.own_collections.map((c) => c.id)).toEqual([2]);
    });

    // The state the lock migration leaves behind: is_locked takes a different arm of the skip
    // condition, and the collection must still reach the repository subtree rather than vanish.
    it('routes a locked "transferred" into the repository subtree', () => {
      store.setOwnCollections([repositoryRoot, { ...transferred, is_locked: true }]);

      expect(store.chemotion_repository_collection.children.map((c) => c.id)).toEqual([3]);
      expect(store.own_collections.map((c) => c.id)).toEqual([]);
    });

    it('rebuilds the repository node on each pass instead of accumulating children', () => {
      store.setOwnCollections([repositoryRoot, transferred]);
      store.setOwnCollections([repositoryRoot, transferred]);

      expect(store.chemotion_repository_collection.children.map((c) => c.id)).toEqual([3]);
    });
  });

  // Ownership is personal and singular: Collection#owned_by? is `user_id == user.id`, and the
  // `own` payload is every collection with that user_id. Holding the repository subtree on its own
  // field is a rendering concern for the sidebar - it must not shrink what the user owns, or
  // features gated on isOwnCollection silently switch off inside the repository section.
  describe('.ownCollectionIds', () => {
    const repositoryRoot = {
      id: 1, label: 'chemotion-repository.net', ancestry: '/', position: null, is_locked: true,
    };
    const transferred = {
      id: 3, label: 'transferred', ancestry: '/1/', position: null, is_locked: false,
    };
    const ordinary = {
      id: 4, label: 'Project', ancestry: '/', position: null, is_locked: false,
    };

    it('counts the repository subtree as own even though it is held off own_collections', () => {
      store.setOwnCollections([repositoryRoot, transferred, ordinary]);

      expect(store.own_collections.map((c) => c.id)).toEqual([4]);
      expect(store.ownCollectionIds.slice().sort()).toEqual([1, 3, 4]);
      expect(store.isOwnCollection(1)).toBe(true);
      expect(store.isOwnCollection(3)).toBe(true);
    });

    it('reports no repository ids when the user has no repository subtree', () => {
      store.setOwnCollections([ordinary]);

      expect(store.ownCollectionIds).toEqual([4]);
      expect(store.isOwnCollection(3)).toBe(false);
    });
  });

  describe('.systemCollections', () => {
    const allCollection = {
      id: 9, label: 'All', ancestry: '/', position: 0, is_locked: true,
    };
    const repositoryRoot = {
      id: 1, label: 'chemotion-repository.net', ancestry: '/', position: 1, is_locked: true,
    };
    const transferred = {
      id: 3, label: 'transferred', ancestry: '/1/', position: null, is_locked: true,
    };
    const ordinary = {
      id: 4, label: 'Project', ancestry: '/', position: null, is_locked: false,
    };

    it('lists the three system collections in presentation order', () => {
      store.setOwnCollections([ordinary, transferred, repositoryRoot, allCollection]);

      expect(store.systemCollections.map((c) => c.label))
        .toEqual(['All', 'chemotion-repository.net', 'transferred']);
    });

    it('omits system collections the user does not have', () => {
      store.setOwnCollections([allCollection, ordinary]);

      expect(store.systemCollections.map((c) => c.id)).toEqual([9]);
    });

    // The label alone is not reserved: a user may create an ordinary collection called "All".
    it('ignores an unlocked collection that merely shares a system label', () => {
      store.setOwnCollections([{ ...allCollection, id: 10, is_locked: false }]);

      expect(store.systemCollections).toEqual([]);
      expect(store.own_collections.map((c) => c.id)).toEqual([10]);
    });

    it('resolves the "All" collection by id, which no tree can reach', () => {
      store.setOwnCollections([allCollection, ordinary]);

      expect(store.isAllCollectionId(9)).toBe(true);
      expect(store.isAllCollectionId(4)).toBe(false);
      expect(store.find(9)).toBe(null);
    });
  });

  describe('.addCollectionToTree', () => {
    it('shows a collection whose parent is missing without rewriting its ancestry', () => {
      const orphan = Collection.create({
        id: 9, label: 'transferred', ancestry: '/1/', position: null, is_locked: false,
      });

      store.addCollectionToTree(orphan, store.own_collections);

      expect(store.own_collections.map((c) => c.id)).toEqual([9]);
      expect(store.own_collections[0].ancestry).toEqual('/1/');
    });
  });

  // Regression coverage: a collection-share notification (create/update/revoke/rename) only ever
  // called fetchCollections(), which never touches my_collection_shares — so a sharee's permission-level
  // tooltip stayed stale after a live permission change even though the tree itself refreshed
  // correctly. This is the sibling refresh NoticeButton.js now calls alongside fetchCollections().
  describe('.refreshMySharedCollectionShares', () => {
    let getMySharesStub;

    // SharedWithUser's MST model requires every detail-level column plus shared_with(_id/_type) —
    // only permission_level varies across these fixtures.
    const sharedWithUser = (permissionLevel) => ({
      id: 101,
      celllinesample_detail_level: 0,
      devicedescription_detail_level: 0,
      element_detail_level: 0,
      permission_level: permissionLevel,
      reaction_detail_level: 0,
      researchplan_detail_level: 0,
      sample_detail_level: 0,
      screen_detail_level: 0,
      sequencebasedmacromoleculesample_detail_level: 0,
      shared_with: 'Some User',
      shared_with_id: 1,
      shared_with_type: 'Person',
      wellplate_detail_level: 0,
    });

    beforeEach(() => {
      getMySharesStub = sinon.stub(CollectionSharesFetcher, 'getMyCollectionShares');
    });

    afterEach(() => {
      getMySharesStub.restore();
    });

    it('re-fetches shares only for collection ids already cached, updating them in place', async () => {
      getMySharesStub.withArgs(1).resolves([sharedWithUser(1)]);
      getMySharesStub.withArgs(2).resolves([sharedWithUser(3)]);
      // Seed the cache the way getMySharesFor itself would (called once per id already).
      await store.getMySharesFor(1);
      await store.getMySharesFor(2);
      getMySharesStub.resetHistory();
      getMySharesStub.withArgs(1).resolves([sharedWithUser(9)]);

      await store.refreshMySharedCollectionShares();

      expect(getMySharesStub.calledWith(1)).toBe(true);
      expect(getMySharesStub.calledWith(2)).toBe(true);
      expect(store.mySharesFor(1).shared_with_users[0].permission_level).toBe(9);
    });

    it('is a no-op when nothing has been cached yet', async () => {
      await store.refreshMySharedCollectionShares();

      expect(getMySharesStub.called).toBe(false);
    });
  });

  // Regression coverage for the nearest-shared-ancestor "adoption" fix: a node whose real parent
  // isn't shared used to have its ENTIRE ancestry wiped to root (discarding a closer surviving
  // shared ancestor), and — for two or more levels of shared descendants below such a gap — could
  // throw inside fetchCollections entirely (undefined.addChild), per the traced A/B/C/D scenario.
  describe('.setSharedWithMeCollections', () => {
    const sharedCollection = (overrides) => ({
      is_locked: false, owner: 'Alice', owner_name: 'Alice', position: 1, ...overrides,
    });

    it('adopts a node under its nearest shared ancestor when the direct parent is not shared', () => {
      // A (shared, root) -> B (id 2, NOT shared) -> C (shared) -> D (shared)
      const a = sharedCollection({ id: 1, label: 'A', ancestry: '/' });
      const c = sharedCollection({ id: 3, label: 'C', ancestry: '/1/2/' });
      const d = sharedCollection({ id: 4, label: 'D', ancestry: '/1/2/3/' });

      store.setSharedWithMeCollections([a, c, d]);

      const ownerRoot = store.shared_with_me_collections[0];
      expect(ownerRoot.children.map((node) => node.id)).toEqual([1]);
      const nodeA = ownerRoot.children[0];
      expect(nodeA.children.map((node) => node.id)).toEqual([3]);
      const nodeC = nodeA.children[0];
      expect(nodeC.children.map((node) => node.id)).toEqual([4]);
    });

    // Regression coverage for the sibling-ordering refinement: position is only comparable among
    // true original siblings. 33-37 are true siblings under /31/32/ (32 unshared); 45 (ancestry
    // /31/, shallower) used to interleave with them because raw position was compared directly
    // across unrelated original parents. Depth must win first: 45 before the whole 33-37 block,
    // which stays contiguous and in original relative order since its own position IS comparable.
    it('orders adopted siblings by original depth first, keeping true-sibling blocks contiguous and in order', () => {
      const thirtyOne = sharedCollection({ id: 31, label: '31', ancestry: '/' });
      const siblings = [33, 34, 35, 36, 37].map((id, index) => (
        sharedCollection({ id, label: String(id), ancestry: '/31/32/', position: index + 1 })
      ));
      const fortyFive = sharedCollection({ id: 45, label: '45', ancestry: '/31/', position: 2 });

      store.setSharedWithMeCollections([thirtyOne, fortyFive, ...siblings]);

      const ownerRoot = store.shared_with_me_collections[0];
      const node31 = ownerRoot.children[0];
      expect(node31.id).toBe(31);
      expect(node31.children.map((node) => node.id)).toEqual([45, 33, 34, 35, 36, 37]);
    });

    // The system collections became shareable, so the shared tree must stop dropping locked rows:
    // the share is accepted server-side, and filtering it out here would leave the recipient with a
    // share they can never see.
    it('keeps a shared system collection in the tree', () => {
      const shared_all = sharedCollection({ id: 7, label: 'All', ancestry: '/', is_locked: true });

      store.setSharedWithMeCollections([shared_all]);

      const ownerRoot = store.shared_with_me_collections[0];
      expect(ownerRoot.children.map((node) => node.id)).toEqual([7]);
    });

    // The owner-grouping row is the one locked node the tree creates itself, and the render path
    // tells it apart by the id 0 sentinel rather than by is_locked.
    it('still groups under a synthetic owner row of its own', () => {
      const shared_all = sharedCollection({ id: 7, label: 'All', ancestry: '/', is_locked: true });

      store.setSharedWithMeCollections([shared_all]);

      expect(store.shared_with_me_collections[0]).toHaveProperty('id', 0);
      expect(store.shared_with_me_collections[0].label).toEqual('Alice');
    });

    it('roots a node under the owner when none of its ancestors are shared at all', () => {
      const e = sharedCollection({ id: 5, label: 'E', ancestry: '/99/' });

      store.setSharedWithMeCollections([e]);

      const ownerRoot = store.shared_with_me_collections[0];
      expect(ownerRoot.children.map((node) => node.id)).toEqual([5]);
      expect(ownerRoot.children[0].ancestry).toEqual('/');
    });
  });
});
