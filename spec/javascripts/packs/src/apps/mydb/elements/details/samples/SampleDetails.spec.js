import expect from 'expect';
import sinon from 'sinon';
// Initialize the root store before the model/component graph's circular imports.
import 'src/stores/mobx/RootStore';
import Sample from 'src/models/Sample';
import SampleDetails from 'src/apps/mydb/elements/details/samples/SampleDetails';
import DetailActions from 'src/stores/alt/actions/DetailActions';
import ElementActions from 'src/stores/alt/actions/ElementActions';
import LoadingActions from 'src/stores/alt/actions/LoadingActions';
import UserActions from 'src/stores/alt/actions/UserActions';
import ElementStore from 'src/stores/alt/stores/ElementStore';
import SamplesFetcher from 'src/fetchers/SamplesFetcher';
import ChemicalFetcher from 'src/fetchers/ChemicalFetcher';
import CommentActions from 'src/stores/alt/actions/CommentActions';
import * as routesUtils from 'src/utilities/routesUtils';

const hasSampleTab = (sample) => ElementStore.state.selecteds.some(
  (element) => element.type === 'sample' && element.id === sample.id
);

describe('SampleDetails Save and Close', () => {
  let sample;
  let reaction;
  let instance;
  let previousState;
  let detailClose;

  const buildInstance = () => {
    instance = new SampleDetails({ sample });
    instance.context = { notifications: { add: sinon.spy() } };
    instance.setState = (patch) => Object.assign(instance.state, patch);
    sinon.stub(instance, 'matchSelectedCollection').returns(false);
    sinon.stub(instance, 'checkMolfileChange');
  };

  beforeEach(() => {
    previousState = { ...ElementStore.state };
    sinon.stub(routesUtils, 'aviatorNavigation');
    sinon.stub(UserActions, 'fetchCurrentUser');
    sinon.stub(UserActions, 'fetchOlsChmo');
    sinon.stub(ElementActions, 'handleSvgReactionChange');
    sinon.stub(LoadingActions.start, 'defer');
    sinon.stub(ElementStore.StoreModel.prototype, 'handleRefreshElements');
    detailClose = sinon.stub(DetailActions, 'close');

    reaction = { type: 'reaction', id: 1, updateMaterial: sinon.spy(), addMaterial: sinon.spy() };
    sample = Sample.buildEmpty(2);
    sample.id = 42;
    sample.is_new = false;
    sample.decoupled = true;
    sample.updateChecksum();
    sample.name = 'Edited sample';
  });

  afterEach(() => {
    sinon.restore();
    Object.assign(ElementStore.state, previousState);
  });

  describe('existing sample inside a reaction', () => {
    beforeEach(() => {
      sample.belongTo = reaction;
      buildInstance();
      ElementStore.state.selecteds = [reaction, sample];
      ElementStore.state.currentElement = sample;
    });

    it('asks the reaction update to close, and does not reopen the sample', async () => {
      sinon.stub(SamplesFetcher, 'update').resolves(new Sample({ ...sample, belongTo: undefined }));
      const updateAction = sinon.spy(ElementActions, 'updateSampleForReaction');

      instance.render().props.onSaveClose();
      await updateAction.firstCall.returnValue;

      expect(updateAction.calledOnceWith(sample, reaction, true)).toBe(true);
      // DetailActions.close is stubbed here; handleSubmit asks it to drop the tab.
      expect(detailClose.calledOnceWith(sample, true)).toBe(true);
      expect(ElementStore.state.currentElement).toBe(reaction);
    });

    it('ordinary Save keeps the sample open', async () => {
      const saved = new Sample({ ...sample, belongTo: undefined });
      sinon.stub(SamplesFetcher, 'update').resolves(saved);
      const updateAction = sinon.spy(ElementActions, 'updateSampleForReaction');

      instance.render().props.onSave();
      await updateAction.firstCall.returnValue;

      expect(updateAction.calledOnceWith(sample, reaction, false)).toBe(true);
      expect(hasSampleTab(sample)).toBe(true);
      expect(ElementStore.state.currentElement).toBe(saved);
    });
  });

  describe('new sample inside a reaction', () => {
    it('ordinary Save returns to the reaction, as before', async () => {
      sample.is_new = true;
      sample.matGroup = 'starting_materials';
      sample.belongTo = reaction;
      buildInstance();
      ElementStore.state.selecteds = [reaction, sample];
      ElementStore.state.currentElement = sample;
      const saved = new Sample({ ...sample, id: 43, is_new: false, belongTo: undefined });
      sinon.stub(SamplesFetcher, 'create').resolves(saved);
      const createAction = sinon.spy(ElementActions, 'createSampleForReaction');

      instance.render().props.onSave();
      await createAction.firstCall.returnValue;

      expect(reaction.addMaterial.calledOnceWith(saved, 'starting_materials')).toBe(true);
      expect(ElementStore.state.currentElement).toBe(reaction);
    });
  });

  describe('existing standalone sample', () => {
    it('saves with closeView and closes the tab', () => {
      buildInstance();
      const updateSample = sinon.stub(ElementActions, 'updateSample');

      instance.render().props.onSaveClose();

      expect(updateSample.calledOnce).toBe(true);
      expect(updateSample.firstCall.args[1]).toBe(true);
      expect(detailClose.calledOnceWith(sample, true)).toBe(true);
    });

    it('ordinary Save does not close', () => {
      buildInstance();
      const updateSample = sinon.stub(ElementActions, 'updateSample');

      instance.render().props.onSave();

      expect(updateSample.firstCall.args[1]).toBe(false);
      expect(detailClose.called).toBe(false);
    });

    it('closes without saving when nothing is pending', () => {
      sample.updateChecksum();
      buildInstance();
      const updateSample = sinon.stub(ElementActions, 'updateSample');

      instance.render().props.onSaveClose();

      expect(updateSample.called).toBe(false);
      expect(detailClose.calledOnceWith(sample, true)).toBe(true);
    });
  });

  describe('with inventory edits', () => {
    it('on an existing sample, saves the sample without closing and closes after the inventory save', () => {
      buildInstance();
      instance.state.isChemicalEdited = true;
      const updateSample = sinon.stub(ElementActions, 'updateSample');

      instance.render().props.onSaveClose();

      expect(updateSample.firstCall.args[1]).toBe(false);
      expect(instance.state.saveInventoryAction).toBe(true);
      expect(instance.state.closeAfterInventorySave).toBe(true);
      expect(detailClose.called).toBe(false);

      instance.handleInventorySaveComplete(true);
      expect(detailClose.calledOnceWith(sample, true)).toBe(true);
    });

    it('inventory-only edits do not close until the inventory save completes', () => {
      sample.updateChecksum();
      buildInstance();
      instance.state.isChemicalEdited = true;
      const updateSample = sinon.stub(ElementActions, 'updateSample');

      instance.render().props.onSaveClose();

      expect(updateSample.called).toBe(false);
      expect(detailClose.called).toBe(false);
      expect(instance.state.closeAfterInventorySave).toBe(true);
    });

    it('does not reopen the tab when the sample response arrives after the inventory closed it', async () => {
      detailClose.restore();
      buildInstance();
      ElementStore.state.selecteds = [sample];
      ElementStore.state.currentElement = sample;
      instance.state.isChemicalEdited = true;
      let resolveSave;
      sinon.stub(SamplesFetcher, 'update').returns(new Promise((resolve) => { resolveSave = resolve; }));
      const updateAction = sinon.spy(ElementActions, 'updateSample');

      instance.render().props.onSaveClose();
      // Inventory finishes first and closes the tab.
      instance.handleInventorySaveComplete(true);
      expect(hasSampleTab(sample)).toBe(false);

      resolveSave(new Sample({ ...sample }));
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(updateAction.calledOnce).toBe(true);
      expect(hasSampleTab(sample)).toBe(false);
    });

    it('keeps the tab closed in either completion order (sample response first)', async () => {
      detailClose.restore();
      buildInstance();
      ElementStore.state.selecteds = [sample];
      ElementStore.state.currentElement = sample;
      instance.state.isChemicalEdited = true;
      sinon.stub(SamplesFetcher, 'update').resolves(new Sample({ ...sample }));
      const updateAction = sinon.spy(ElementActions, 'updateSample');

      instance.render().props.onSaveClose();
      await updateAction.firstCall.returnValue;
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(hasSampleTab(sample)).toBe(true);

      instance.handleInventorySaveComplete(true);
      expect(hasSampleTab(sample)).toBe(false);
    });

    it('hands the inventory data to the new tab, which creates the chemical', () => {
      sample.is_new = true;
      buildInstance();
      instance.state.isChemicalEdited = true;
      instance.chemicalTabRef = { current: { getChemicalSnapshot: () => ({ cas: '1-2-3' }) } };
      sinon.stub(ElementActions, 'createSample');
      const create = sinon.stub(ChemicalFetcher, 'create').resolves({});
      sinon.stub(CommentActions, 'fetchComments');

      instance.render().props.onSaveClose();
      expect(create.called).toBe(false);

      const saved = Sample.buildEmpty(2);
      saved.id = 43;
      saved.is_new = false;
      saved.updateChecksum();
      const next = new SampleDetails({ sample: saved });
      next.context = { notifications: { add: sinon.spy() } };
      next.componentDidMount();

      expect(create.calledOnce).toBe(true);
      expect(create.firstCall.args[0]).toMatchObject({ sample_id: 43, cas: '1-2-3' });
      next.componentWillUnmount();
    });

    it('on a new sample, creates without closeView so the new tab can create the chemical', () => {
      sample.is_new = true;
      buildInstance();
      instance.state.isChemicalEdited = true;
      instance.chemicalTabRef = { current: { getChemicalSnapshot: () => ({ cas: '1-2-3' }) } };
      const createSample = sinon.stub(ElementActions, 'createSample');

      instance.render().props.onSaveClose();

      expect(createSample.calledOnce).toBe(true);
      expect(createSample.firstCall.args[1]).toBe(false);
    });
  });
});
