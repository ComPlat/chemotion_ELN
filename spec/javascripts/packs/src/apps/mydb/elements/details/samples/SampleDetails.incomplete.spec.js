/* global describe, it, beforeEach, afterEach */
import expect from 'expect';
import sinon from 'sinon';
import { protect, unprotect } from 'mobx-state-tree';

// eslint-disable-next-line no-unused-vars
import ElementStore from 'src/stores/alt/stores/ElementStore';
import SampleDetails from 'src/apps/mydb/elements/details/samples/SampleDetails';
import CommentActions from 'src/stores/alt/actions/CommentActions';
import Sample from 'src/models/Sample';
import { rootStore } from 'src/stores/mobx/RootStore';

// POST /api/v1/samples with neither molfile nor molecule_id (and decoupled false) saves molecule_id NULL.
describe('SampleDetails with incomplete records', () => {
  let stub;
  beforeEach(() => {
    stub = sinon.stub(CommentActions, 'fetchComments').returns(Promise.resolve());
    unprotect(rootStore);
    rootStore.userStore.currentUser = { id: 1, name: 'Test User' };
  });
  afterEach(() => {
    stub.restore();
    rootStore.userStore.currentUser = null;
    protect(rootStore);
  });

  it('opens a sample without a molecule', () => {
    const sample = new Sample({
      id: 1, short_label: 'S-1', molecule: null, molfile: null, decoupled: false, xref: {}, container: null,
    });
    // The detail reads the molecule in its constructor, before anything renders.
    expect(() => new SampleDetails({ sample, toggleFullScreen: () => {} }, rootStore)).not.toThrow();
  });
});
