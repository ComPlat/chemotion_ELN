import expect from 'expect';
import sinon from 'sinon';
import { cloneDeep } from 'lodash';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
// Initialize the root store before the model/component graph's circular imports.
import 'src/stores/mobx/RootStore';
import Sample from 'src/models/Sample';
import Component from 'src/models/Component';
import SampleDetails from 'src/apps/mydb/elements/details/samples/SampleDetails';
import SampleFactory from 'factories/SampleFactory';
import CopyButton from 'src/components/common/CopyButton';
import DetailActions from 'src/stores/alt/actions/DetailActions';
import ElementActions from 'src/stores/alt/actions/ElementActions';
import LoadingActions from 'src/stores/alt/actions/LoadingActions';
import UserActions from 'src/stores/alt/actions/UserActions';
import ElementStore from 'src/stores/alt/stores/ElementStore';
import SamplesFetcher from 'src/fetchers/SamplesFetcher';
import ChemicalFetcher from 'src/fetchers/ChemicalFetcher';
import ComponentsFetcher from 'src/fetchers/ComponentsFetcher';
import CommentActions from 'src/stores/alt/actions/CommentActions';
import * as routesUtils from 'src/utilities/routesUtils';

configure({ adapter: new Adapter() });

describe('SampleDetails MOF save guard', () => {
  let sample;
  let instance;
  let notify;

  beforeEach(async () => {
    sample = await SampleFactory.build('empty');
    sample.sample_type = 'MOF';
    sample.sample_details = { mof: { mofid: 'C MOFid-v1.pcu.cat0' } };
    instance = new SampleDetails({ sample });
    notify = sinon.spy();
    instance.context = { notifications: { add: notify } };
  });

  afterEach(() => sinon.restore());

  it('keeps MOF save invalid despite scoped and quick-create overrides', () => {
    sample.is_scoped = true;
    instance.state.quickCreator = true;
    expect(instance.sampleIsValid()).toBe(false);
  });

  it('blocks MOF saving during lookup even when a molecule is present', () => {
    sample.molecule = { id: 4, inchikey: 'KEY' };
    sample.molfile = 'molfile';
    instance.state.loadingMolecule = true;
    expect(instance.sampleIsValid()).toBe(false);
    instance.state.loadingMolecule = false;
    expect(instance.sampleIsValid()).toBe(true);
  });

  it('keeps the Save button disabled for an unresolved MOF with pending chemical edits', () => {
    sample.is_new = false;
    sample.can_update = true;
    instance.state.isChemicalEdited = true;
    expect(instance.render().props.saveDisabled).toBe(true);
  });

  it('rejects direct submission before starting loading or dispatching a save action', () => {
    const startLoading = sinon.stub(LoadingActions.start, 'defer');
    const create = sinon.stub(ElementActions, 'createSample');
    const update = sinon.stub(ElementActions, 'updateSample');
    instance.handleSubmit();
    sinon.assert.calledOnce(notify);
    expect(notify.firstCall.args[0].title).toBe('MOF molecule not resolved');
    sinon.assert.notCalled(startLoading);
    sinon.assert.notCalled(create);
    sinon.assert.notCalled(update);
  });

  it('retains scoped and quick-create overrides for ordinary samples', () => {
    sample.sample_type = 'Micromolecule';
    sample.molfile = '';
    sample.is_scoped = true;
    expect(instance.sampleIsValid()).toBe(true);
    sample.is_scoped = false;
    instance.state.quickCreator = true;
    expect(instance.sampleIsValid()).toBe(true);
  });
});

describe('SampleDetails chemical identifiers', () => {
  let sample;
  let instance;

  const identifierInput = () => shallow(instance.chemicalIdentifierInput(sample));

  beforeEach(async () => {
    sample = await SampleFactory.build('empty');
    sample.sample_type = 'MOF';
    sample.can_update = true;
    sample.molfile = 'retained molfile';
    sample.molecule = {
      inchikey: 'VNWKTOKETHGBQD-UHFFFAOYSA-N',
      inchistring: 'InChI=1S/CH4/h1H4',
      cano_smiles: 'C',
    };
    sample.sample_details = {
      other_detail: 'retained',
      mof: {
        mofid: 'C MOFid-v1.pcu.cat0.mofidwrapper0.1.0;structure',
        mofkey: 'Cu.TEST.MOFkey-v1.pcu.NO_REF',
        topology: 'pcu',
      },
    };
    instance = new SampleDetails({ sample });
    // Exercise the identifier handlers without mounting unrelated sample tabs and stores.
    sinon.stub(instance, 'setState').callsFake((update, callback) => {
      const patch = typeof update === 'function' ? update(instance.state) : update;
      instance.state = { ...instance.state, ...patch };
      if (callback) callback();
    });
  });

  afterEach(() => sinon.restore());

  it('cycles only MOF identifiers and sends the selected full value to Copy', () => {
    const identifiers = [
      ['MOF identifier', sample.sample_details.mof.mofid],
      ['MOF Key', sample.sample_details.mof.mofkey],
    ];
    identifiers.forEach(([label, value]) => {
      const wrapper = identifierInput();
      expect(wrapper.find('Button').text()).toBe(label);
      expect(wrapper.find('FormControl').prop('value')).toBe(value);
      expect(wrapper.find(CopyButton).prop('text')).toBe(value || ' ');
      wrapper.find('Button').simulate('click');
      wrapper.unmount();
    });
    expect(identifierInput().find('Button').text()).toBe('MOF identifier');
  });

  it('displays empty MOF values before any CIF analysis exists', () => {
    sample.sample_details = null;
    expect(identifierInput().find('FormControl').prop('value')).toBe('');
    instance.toggleIdentifier();
    expect(identifierInput().find('FormControl').prop('value')).toBe('');
  });

  it('keeps both MOF identifiers read-only even when the sample can be updated', () => {
    [0, 1].forEach((index) => {
      instance.state.identifierIndex = index;
      const wrapper = identifierInput();
      expect(wrapper.find('FormControl').prop('readOnly')).toBe(true);
      expect(wrapper.find('FormControl').prop('disabled')).toBe(true);
      expect(wrapper.find('FormControl').prop('onChange')).toBe(undefined);
    });
  });

  it('prevents MOF Key edits for a read-only sample while retaining Copy', () => {
    sample.can_update = false;
    instance.toggleIdentifier();
    const previousDetails = sample.sample_details;
    const wrapper = identifierInput();
    expect(wrapper.find('FormControl').prop('readOnly')).toBe(true);
    expect(wrapper.find('FormControl').prop('disabled')).toBe(true);
    expect(sample.sample_details).toBe(previousDetails);
    expect(wrapper.find(CopyButton).prop('text')).toBe(previousDetails.mof.mofkey);
  });

  it('refreshes the displayed and copied ordinary sample InChI when the molecule changes', () => {
    sample.sample_type = 'Micromolecule';
    [null, { inchistring: 'InChI=1S/H2O/h1H2' }, { inchistring: 'InChI=1S/H3N/h1H3' }].forEach((molecule) => {
      sample.molecule = molecule;
      instance.handleSampleChanged(sample);
      const wrapper = identifierInput();
      expect(wrapper.find('FormControl').prop('value')).toBe(molecule?.inchistring || '');
      expect(wrapper.find(CopyButton).prop('text')).toBe(molecule?.inchistring || ' ');
      wrapper.unmount();
    });
  });

  ['MOF', 'Micromolecule'].forEach((sampleType) => {
    it(`preserves stored ${sampleType} data while displaying and switching identifiers`, () => {
      sample.sample_type = sampleType;
      const stored = JSON.parse(JSON.stringify(sample.serialize()));
      [0, 1, 2, 3].forEach(() => {
        const wrapper = identifierInput();
        if (sample.isMof()) {
          expect(wrapper.find('Button').text()).not.toContain('InChI');
          expect(wrapper.find('OverlayTrigger').prop('overlay').props.children).not.toContain('InChI');
        }
        wrapper.find('Button').simulate('click');
        wrapper.unmount();
      });
      expect(JSON.parse(JSON.stringify(sample.serialize()))).toEqual(stored);
    });
  });

  it('hides the MOF SMILES and Molfile rows without altering their data', () => {
    const previousMolfile = sample.molfile;
    const previousSmiles = sample.molecule_cano_smiles;
    const smiles = sinon.spy(instance, 'moleculeCanoSmiles');
    const molfile = sinon.spy(instance, 'moleculeMolfile');
    shallow(instance.chemicalIdentifiersItem(sample));
    expect(smiles.called).toBe(false);
    expect(molfile.called).toBe(false);
    expect(sample.molfile).toBe(previousMolfile);
    expect(sample.molecule_cano_smiles).toBe(previousSmiles);
  });

  ['Micromolecule', 'Mixture'].forEach((sampleType) => {
    it(`shows stored SMILES and molfile values in the ${sampleType} identifiers panel`, () => {
      sample.sample_type = sampleType;
      const stored = JSON.parse(JSON.stringify(sample.serialize()));
      const wrapper = shallow(instance.chemicalIdentifiersItem(sample));
      const smiles = wrapper.find('FormControl').filterWhere((input) => input.prop('value') === 'C');
      const molfile = wrapper.find('FormControl[as="textarea"]');
      expect(wrapper.find('Button').first().text()).toBe('InChI');
      expect(smiles.prop('readOnly')).toBe(true);
      expect(molfile.prop('value')).toBe('retained molfile');
      expect(molfile.prop('readOnly')).toBe(true);
      expect(wrapper.find('#smile-create-molecule').exists()).toBe(true);
      expect(wrapper.find('#molfile-upload').exists()).toBe(true);
      expect(JSON.parse(JSON.stringify(sample.serialize()))).toEqual(stored);
      wrapper.unmount();
    });
  });

  it('exposes the existing SMILES, molfile paste and upload handlers for editable ordinary samples', () => {
    sample.sample_type = 'Micromolecule';
    instance.state.smileReadonly = false;
    const createFromSmiles = sinon.stub(instance, 'handleMoleculeBySmile');
    const pasteMolfile = sinon.stub(instance, 'handleMolfileInput');
    const uploadMolfile = sinon.stub(instance, 'handleMolfileUpload');
    const wrapper = shallow(instance.chemicalIdentifiersItem(sample));
    const smiles = wrapper.find('FormControl[type="text"]').last();
    expect(smiles.prop('disabled')).toBe(false);
    smiles.simulate('change', { target: { value: 'CC' } });
    expect(instance.state.smilesInput).toBe('CC');
    wrapper.find('#smile-create-molecule').simulate('click');
    sinon.assert.calledOnce(createFromSmiles);

    const molfile = wrapper.find('FormControl[as="textarea"]');
    expect(molfile.prop('disabled')).toBe(false);
    molfile.simulate('change', { target: { value: 'pasted molfile' } });
    sinon.assert.calledWithExactly(pasteMolfile, 'pasted molfile', 'What you pasted');
    expect(wrapper.find('#molfile-upload').prop('disabled')).toBe(false);
    const event = { target: { files: [] } };
    wrapper.find('FormControl[type="file"]').simulate('change', event);
    sinon.assert.calledWithExactly(uploadMolfile, event);
    wrapper.unmount();
  });

  it('retains the two-state InChI switch for ordinary samples', () => {
    sample.sample_type = 'Micromolecule';
    expect(identifierInput().find('Button').text()).toBe('InChI');
    identifierInput().find('Button').simulate('click');
    expect(identifierInput().find('Button').text()).toBe('InChIKey');
    identifierInput().find('Button').simulate('click');
    expect(identifierInput().find('Button').text()).toBe('InChI');
  });

  it('keeps the switch valid when changing from MOF to another sample type', () => {
    instance.state.identifierIndex = 3;
    sample.sample_type = 'Micromolecule';
    expect(identifierInput().find('Button').text()).toBe('InChIKey');
    identifierInput().find('Button').simulate('click');
    expect(identifierInput().find('Button').text()).toBe('InChI');
    sample.sample_type = 'MOF';
    expect(identifierInput().find('Button').text()).toBe('MOF identifier');
    identifierInput().find('Button').simulate('click');
    expect(identifierInput().find('Button').text()).toBe('MOF Key');
  });

  it('shows the stored MOF Key beside the structure only for MOFs with a key', () => {
    sinon.stub(instance, 'svgOrLoading').returns(null);
    const mofKey = sample.sample_details.mof.mofkey;
    const wrapper = shallow(instance.sampleInfo(sample));
    expect(wrapper.find('Col').first().text()).toContain('MOF Key');
    expect(wrapper.find('Col').first().text()).toContain(mofKey);
    expect(sample.sample_details.mof.mofkey).toBe(mofKey);
    wrapper.unmount();

    sample.sample_type = 'Micromolecule';
    const ordinary = shallow(instance.sampleInfo(sample));
    expect(ordinary.text()).not.toContain(mofKey);
    ordinary.unmount();

    sample.sample_type = 'MOF';
    sample.sample_details = null;
    const empty = shallow(instance.sampleInfo(sample));
    expect(empty.text()).not.toContain('MOF Key');
    empty.unmount();
  });
});

describe('SampleDetails MOF CAS input', () => {
  let sample;
  let instance;

  const casInput = () => shallow(instance.moleculeCas());

  beforeEach(async () => {
    sample = await SampleFactory.build('empty');
    sample.sample_type = 'MOF';
    sample.xref = { color: 'Blue' };
    instance = new SampleDetails({ sample });
    sinon.stub(instance, 'setState').callsFake((update) => {
      instance.state = { ...instance.state, ...update };
    });
    sinon.stub(instance, 'svgOrLoading').returns(null);
  });

  afterEach(() => sinon.restore());

  [true, false].forEach((isNew) => {
    it(`shows CAS next to the structure area for ${isNew ? 'new' : 'saved'} MOF samples`, () => {
      sample.is_new = isNew;
      const wrapper = shallow(instance.sampleInfo(sample));
      const input = wrapper.find('FormControl[aria-label="CAS number"]');
      expect(input.exists()).toBe(true);
      expect(input.closest('Col').prop('md')).toBe(4);
      expect(wrapper.find('Col').at(1).prop('md')).toBe(8);
      wrapper.unmount();
    });
  });

  it('stores, copies and clears entered text without lookup, validation or formatting', () => {
    const lookup = sinon.spy(instance, 'onCasSelectOpen');
    const validate = sinon.spy(instance, 'isCASNumberValid');
    [' 12345-67-8 ', 'provisional CAS', ''].forEach((value) => {
      const wrapper = casInput();
      wrapper.find('FormControl').simulate('focus');
      wrapper.find('FormControl').simulate('change', { target: { value } });
      wrapper.find('FormControl').simulate('blur');
      const updated = casInput();
      expect(updated.find('FormControl').prop('value')).toBe(value);
      expect(updated.find(CopyButton).prop('text')).toBe(value);
      expect(sample.serialize().xref).toEqual({ color: 'Blue', cas: value });
      updated.unmount();
      wrapper.unmount();
    });
    sinon.assert.notCalled(lookup);
    sinon.assert.notCalled(validate);
  });

  it('disables editing but keeps the stored CAS and Copy available for read-only samples', () => {
    sample.can_update = false;
    sample.xref.cas = '7732-18-5';
    const wrapper = casInput();
    expect(wrapper.find('FormControl').prop('disabled')).toBe(true);
    expect(wrapper.find('FormControl').prop('readOnly')).toBe(true);
    expect(wrapper.find('FormControl').prop('value')).toBe('7732-18-5');
    expect(wrapper.find(CopyButton).prop('text')).toBe('7732-18-5');
    expect(wrapper.find(CopyButton).prop('disabled')).toBe(false);
    wrapper.unmount();
  });

  it('retains the core CAS dropdown lookup and validation handlers for ordinary samples', () => {
    sample.sample_type = 'Micromolecule';
    const lookup = sinon.stub(instance, 'onCasSelectOpen');
    const validate = sinon.stub(instance, 'isCASNumberValid');
    const wrapper = casInput();
    const select = wrapper.find('CreatableSelect');
    expect(select.exists()).toBe(true);
    expect(wrapper.find('FormControl').exists()).toBe(false);
    select.prop('onMenuOpen')();
    select.prop('onBlur')();
    sinon.assert.calledOnce(lookup);
    sinon.assert.calledOnce(validate);
    wrapper.unmount();
  });

  it('keeps CAS hidden for new ordinary samples and mixture samples', () => {
    const renderCas = sinon.spy(instance, 'moleculeCas');
    ['Micromolecule', 'Mixture'].forEach((sampleType) => {
      sample.sample_type = sampleType;
      sample.is_new = true;
      const wrapper = shallow(instance.sampleInfo(sample));
      sinon.assert.notCalled(renderCas);
      wrapper.unmount();
    });
  });
});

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
    // Save tests simulate a mounted inventory tab unless they explicitly remove it.
    instance.chemicalTabRef.current = {};
    instance.context = { notifications: { add: sinon.spy() } };
    instance.setState = (patch, callback) => {
      Object.assign(instance.state, typeof patch === 'function' ? patch(instance.state) : patch);
      if (callback) callback();
    };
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

    it('closes the sample and returns to the reaction after the update succeeds', async () => {
      detailClose.restore();
      detailClose = sinon.spy(DetailActions, 'close');
      ElementStore.state.activeKey = 1;
      sinon.stub(SamplesFetcher, 'update').resolves(new Sample({ ...sample, belongTo: undefined }));
      const updateAction = sinon.spy(ElementActions, 'updateSampleForReaction');

      instance.render().props.onSaveClose();
      expect(detailClose.called).toBe(false);
      await updateAction.firstCall.returnValue;

      expect(updateAction.calledOnce).toBe(true);
      expect(updateAction.firstCall.args[2]).toBe(false);
      expect(detailClose.calledOnceWith(sample, true)).toBe(true);
      expect(ElementStore.state.currentElement).toBe(reaction);
    });

    it('ordinary Save keeps the sample open', async () => {
      const saved = new Sample({ ...sample, belongTo: undefined });
      sinon.stub(SamplesFetcher, 'update').resolves(saved);
      const updateAction = sinon.spy(ElementActions, 'updateSampleForReaction');

      instance.render().props.onSave();
      await updateAction.firstCall.returnValue;

      expect(updateAction.calledOnce).toBe(true);
      expect(updateAction.firstCall.args[2]).toBe(false);
      expect(hasSampleTab(sample)).toBe(true);
      expect(ElementStore.state.currentElement).toBe(sample);
      expect(sample.belongTo).toBe(reaction);
      expect(sample.isPendingToSave).toBe(false);
    });

    [false, true].forEach((inventoryFirst) => {
      it(`returns to the reaction when inventory finishes ${inventoryFirst ? 'first' : 'last'}`, async () => {
        detailClose.restore();
        const unrelated = { type: 'sample', id: 99 };
        ElementStore.state.selecteds = [reaction, unrelated, sample];
        ElementStore.state.activeKey = 2;
        instance.state.isChemicalEdited = true;
        const saved = new Sample({ ...sample, belongTo: undefined });
        let resolveSave;
        sinon.stub(SamplesFetcher, 'update').returns(new Promise((resolve) => { resolveSave = resolve; }));
        const updateAction = sinon.spy(ElementActions, 'updateSampleForReaction');

        instance.render().props.onSaveClose();
        if (inventoryFirst) instance.handleInventorySaveComplete(true);
        resolveSave(saved);
        await updateAction.firstCall.returnValue;

        if (!inventoryFirst) {
          instance.handleInventorySaveComplete(true);
        }

        expect(hasSampleTab(sample)).toBe(false);
        expect(ElementStore.state.currentElement).toBe(reaction);
        expect(ElementStore.state.selecteds).toEqual([reaction, unrelated]);
      });
    });

    it('keeps the selected tab if the user switches away before inventory finishes', async () => {
      detailClose.restore();
      const unrelated = { type: 'sample', id: 99 };
      ElementStore.state.selecteds = [reaction, unrelated, sample];
      ElementStore.state.activeKey = 2;
      instance.state.isChemicalEdited = true;
      const saved = new Sample({ ...sample, belongTo: undefined });
      sinon.stub(SamplesFetcher, 'update').resolves(saved);
      const updateAction = sinon.spy(ElementActions, 'updateSampleForReaction');

      instance.render().props.onSaveClose();
      await updateAction.firstCall.returnValue;
      DetailActions.select(1);
      instance.handleInventorySaveComplete(true);

      expect(hasSampleTab(sample)).toBe(false);
      expect(ElementStore.state.currentElement).toBe(unrelated);
      expect(ElementStore.state.activeKey).toBe(1);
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
    it('waits for confirmation before closing the tab', async () => {
      buildInstance();
      sinon.stub(SamplesFetcher, 'update').callsFake((submitted) => Promise.resolve(new Sample(cloneDeep(submitted))));
      const updateSample = sinon.spy(ElementActions, 'updateSample');

      instance.render().props.onSaveClose();

      expect(updateSample.calledOnce).toBe(true);
      expect(updateSample.firstCall.args[1]).toBe(false);
      expect(detailClose.called).toBe(false);
      expect(sample.isPendingToSave).toBe(true);
      await updateSample.firstCall.returnValue;

      expect(detailClose.calledOnceWith(sample, true)).toBe(true);
      expect(sample.isPendingToSave).toBe(false);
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

  describe('confirmed sample saving without mounted Inventory', () => {
    beforeEach(() => {
      sample.can_update = true;
      buildInstance();
      instance.chemicalTabRef.current = null;
      ElementStore.state.selecteds = [sample];
      ElementStore.state.currentElement = sample;
    });

    [false, true].forEach((inReaction) => {
      [false, true].forEach((inventoryEdited) => {
        [false, true].forEach((closeView) => {
          it(`retains and retries a failed ${inReaction ? 'reaction' : 'standalone'} ${closeView ? 'Save and Close' : 'Save'}, inventory edited: ${inventoryEdited}`, async () => {
            if (inReaction) sample.belongTo = reaction;
            instance.state.isChemicalEdited = inventoryEdited;
            const update = sinon.stub(SamplesFetcher, 'update');
            update.onFirstCall().rejects(new Error('Sample save failed (HTTP 500).'));
            update.onSecondCall().callsFake((submitted) => Promise.resolve(new Sample(cloneDeep(submitted))));
            const action = sinon.spy(ElementActions, inReaction ? 'updateSampleForReaction' : 'updateSample');

            instance.saveSampleOrChemical(closeView);

            expect(detailClose.called).toBe(false);
            expect(sample.isPendingToSave).toBe(true);
            expect(instance.state.isSavingSample).toBe(true);
            expect(instance.render().props.saveDisabled).toBe(true);
            expect(update.firstCall.args[0]).not.toBe(sample);
            expect(update.firstCall.args[1].confirmSave).toBe(true);
            await action.firstCall.returnValue;

            expect(detailClose.called).toBe(false);
            expect(sample.name).toBe('Edited sample');
            expect(sample.isPendingToSave).toBe(true);
            expect(instance.state.isSavingSample).toBe(false);
            expect(instance.state.saveInventoryAction).toBe(false);
            expect(instance.pendingCombinedSave).toBeFalsy();
            expect(instance.context.notifications.add.firstCall.args[0].title).toBe('Sample not saved');

            instance.saveSampleOrChemical(closeView);
            expect(detailClose.called).toBe(false);
            await action.secondCall.returnValue;

            expect(update.secondCall.args[0].name).toBe('Edited sample');
            expect(sample.isPendingToSave).toBe(false);
            expect(instance.state.isSavingSample).toBe(false);
            expect(instance.state.saveInventoryAction).toBe(false);
            expect(instance.pendingCombinedSave).toBeFalsy();
            expect(detailClose.callCount).toBe(closeView ? 1 : 0);
          });
        });
      });

      it(`keeps newer ${inReaction ? 'reaction' : 'standalone'} edits open after saving without Inventory`, async () => {
        if (inReaction) sample.belongTo = reaction;
        let resolveSample;
        let requestSample;
        const update = sinon.stub(SamplesFetcher, 'update').callsFake((submitted) => {
          requestSample = submitted;
          return new Promise((resolve) => { resolveSample = resolve; });
        });
        const action = sinon.spy(ElementActions, inReaction ? 'updateSampleForReaction' : 'updateSample');
        instance.saveSampleOrChemical(true);
        instance.saveSampleOrChemical(true);
        expect(update.calledOnce).toBe(true);
        sample.name = 'Edited during the request';
        const saved = new Sample(cloneDeep(requestSample));
        saved.container.id = 600;
        saved.container.isNew = false;
        saved.updateChecksum();
        resolveSample(saved);
        await action.firstCall.returnValue;

        expect(detailClose.called).toBe(false);
        expect(instance.state.sample).toBe(sample);
        expect(sample.name).toBe('Edited during the request');
        expect(sample.container.id).toBe(600);
        expect(sample.isPendingToSave).toBe(true);
        expect(instance.pendingCombinedSave).toBeFalsy();
      });

      [false, true].forEach((failComponents) => {
        it(`waits for ${inReaction ? 'reaction' : 'standalone'} components to ${failComponents ? 'fail' : 'succeed'} without Inventory`, async () => {
          if (inReaction) sample.belongTo = reaction;
          sample.sample_type = 'Mixture';
          sample.components = [];
          sinon.stub(SamplesFetcher, 'update').callsFake((submitted) => Promise.resolve(new Sample(cloneDeep(submitted))));
          let resolveComponents;
          let rejectComponents;
          const components = sinon.stub(ComponentsFetcher, 'saveOrUpdateComponents')
            .returns(new Promise((resolve, reject) => {
              resolveComponents = resolve;
              rejectComponents = reject;
            }));
          const action = sinon.spy(ElementActions, inReaction ? 'updateSampleForReaction' : 'updateSample');
          instance.saveSampleOrChemical(true);
          await new Promise((resolve) => setTimeout(resolve, 0));

          expect(components.calledOnce).toBe(true);
          expect(components.firstCall.args[2].confirmSave).toBe(true);
          expect(detailClose.called).toBe(false);
          expect(sample.isPendingToSave).toBe(true);
          expect(instance.state.isSavingSample).toBe(true);
          if (failComponents) rejectComponents(new Error('Components refused'));
          else resolveComponents([]);
          await action.firstCall.returnValue;

          expect(detailClose.called).toBe(!failComponents);
          expect(sample.isPendingToSave).toBe(failComponents);
          expect(instance.state.isSavingSample).toBe(false);
          expect(instance.pendingCombinedSave).toBeFalsy();
          expect(components.calledOnce).toBe(true);
        });
      });
    });
  });

  describe('with inventory edits', () => {
    [false, true].forEach((closeView) => {
      it(`does not block ${closeView ? 'Save and Close' : 'Save'} after hiding Inventory`, async () => {
        sample.inventory_sample = true;
        sample.can_update = true;
        buildInstance();
        instance.state.visible = instance.state.visible.push('inventory');
        instance.editChemical(true);
        instance.handleInventorySample({ target: { checked: false } });
        // React clears the ref when removing ChemicalTab from the rendered tabs.
        instance.chemicalTabRef.current = null;
        sinon.stub(SamplesFetcher, 'update').callsFake((submitted) => Promise.resolve(new Sample(cloneDeep(submitted))));
        const updateSample = sinon.spy(ElementActions, 'updateSample');

        instance.saveSampleOrChemical(closeView);
        expect(detailClose.called).toBe(false);
        expect(instance.state.isSavingSample).toBe(true);
        await updateSample.firstCall.returnValue;

        expect(instance.state.visible.includes('inventory')).toBe(false);
        expect(instance.state.saveInventoryAction).toBe(false);
        expect(updateSample.calledOnce).toBe(true);
        expect(updateSample.firstCall.args[1]).toBe(false);
        expect(instance.state.isSavingSample).toBe(false);
        expect(instance.pendingCombinedSave).toBeFalsy();
        expect(instance.render().props.saveDisabled).toBe(false);
      });
    });

    it('on an existing sample, closes only after sample and inventory saving succeed', async () => {
      buildInstance();
      instance.state.isChemicalEdited = true;
      sinon.stub(SamplesFetcher, 'update').resolves(new Sample({ ...sample }));
      const updateSample = sinon.spy(ElementActions, 'updateSample');

      instance.render().props.onSaveClose();

      expect(updateSample.firstCall.args[1]).toBe(false);
      expect(instance.state.saveInventoryAction).toBe(true);
      expect(instance.state.closeAfterInventorySave).toBe(true);
      expect(detailClose.called).toBe(false);

      await updateSample.firstCall.returnValue;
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

      instance.handleInventorySaveComplete(true);
      expect(detailClose.calledOnceWith(sample, true)).toBe(true);
    });

    ['boiling_point', 'melting_point', 'decouple'].forEach((validation) => {
      it(`keeps unsaved sample edits open after ${validation} validation fails and inventory succeeds`, () => {
        if (validation === 'decouple') {
          sample.decoupled = false;
          sample.molecule = { id: '_none_' };
        } else {
          sample[`${validation}_lowerbound`] = 100;
          sample[`${validation}_upperbound`] = 50;
        }
        buildInstance();
        instance.state.isChemicalEdited = true;
        const updateSample = sinon.stub(ElementActions, 'updateSample');

        instance.render().props.onSaveClose();

        expect(updateSample.called).toBe(false);
        expect(instance.context.notifications.add.calledOnce).toBe(true);
        expect(instance.state.saveInventoryAction).toBe(true);
        expect(instance.state.closeAfterInventorySave).toBe(false);

        instance.handleInventorySaveComplete(true);

        expect(detailClose.called).toBe(false);
        expect(sample.isPendingToSave).toBe(true);
      });
    });

    [false, true].forEach((inventoryOnly) => {
      it(`keeps later sample edits open after ${inventoryOnly ? 'inventory-only' : 'sample and inventory'} saving`, () => {
        if (inventoryOnly) sample.updateChecksum();
        buildInstance();
        instance.state.isChemicalEdited = true;
        sinon.stub(ElementActions, 'updateSample');

        instance.render().props.onSaveClose();
        expect(instance.state.closeAfterInventorySave).toBe(true);

        sample.name = 'Edited while inventory was saving';
        instance.handleInventorySaveComplete(true);

        expect(detailClose.called).toBe(false);
        expect(sample.isPendingToSave).toBe(true);
        expect(instance.state.closeAfterInventorySave).toBe(false);
      });
    });

    it('does not close when the inventory save fails', () => {
      buildInstance();
      instance.state.isChemicalEdited = true;
      sinon.stub(ElementActions, 'updateSample');

      instance.render().props.onSaveClose();
      instance.handleInventorySaveComplete(false);

      expect(detailClose.called).toBe(false);
      expect(instance.state.closeAfterInventorySave).toBe(false);
    });

    it('ordinary Save keeps the tab open after the inventory save succeeds', () => {
      buildInstance();
      instance.state.isChemicalEdited = true;
      sinon.stub(ElementActions, 'updateSample');

      instance.render().props.onSave();
      instance.handleInventorySaveComplete(true);

      expect(detailClose.called).toBe(false);
      expect(instance.state.closeAfterInventorySave).toBe(false);
    });

    it('waits for the sample response when inventory saving finishes first', async () => {
      detailClose.restore();
      buildInstance();
      ElementStore.state.selecteds = [sample];
      ElementStore.state.currentElement = sample;
      instance.state.isChemicalEdited = true;
      let resolveSave;
      sinon.stub(SamplesFetcher, 'update').returns(new Promise((resolve) => { resolveSave = resolve; }));
      const updateAction = sinon.spy(ElementActions, 'updateSample');

      instance.render().props.onSaveClose();
      // Inventory success alone must not close a sample whose request is pending.
      instance.handleInventorySaveComplete(true);
      expect(hasSampleTab(sample)).toBe(true);
      expect(sample.isPendingToSave).toBe(true);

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

    describe('confirmed sample and inventory saving', () => {
      let resolveSample;
      let rejectSample;
      let requestSample;
      let updateAction;

      const finishInventory = (didSave, hasNewerEdits = false) => {
        instance.editChemical(!didSave || hasNewerEdits);
        instance.state.saveInventoryAction = false;
        instance.handleInventorySaveComplete(didSave, hasNewerEdits);
      };
      const finishSample = async () => {
        resolveSample(new Sample(cloneDeep(requestSample)));
        await updateAction.firstCall.returnValue;
      };

      beforeEach(() => {
        buildInstance();
        instance.state.isChemicalEdited = true;
        ElementStore.state.selecteds = [sample];
        ElementStore.state.currentElement = sample;
        ElementStore.state.activeKey = 0;
        sinon.stub(SamplesFetcher, 'update').callsFake((submitted) => {
          requestSample = submitted;
          return new Promise((resolve, reject) => { resolveSample = resolve; rejectSample = reject; });
        });
        updateAction = sinon.spy(ElementActions, 'updateSample');
      });

      [false, true].forEach((inventoryFirst) => {
        it(`closes exactly once after both succeed, inventory ${inventoryFirst ? 'first' : 'last'}`, async () => {
          instance.saveSampleOrChemical(true);
          expect(sample.isPendingToSave).toBe(true);
          expect(instance.render().props.saveDisabled).toBe(true);
          if (inventoryFirst) finishInventory(true);
          else await finishSample();
          expect(detailClose.called).toBe(false);

          if (inventoryFirst) await finishSample();
          else finishInventory(true);

          expect(detailClose.calledOnceWith(sample, true)).toBe(true);
          expect(sample.isPendingToSave).toBe(false);
          instance.handleInventorySaveComplete(true);
          expect(detailClose.calledOnce).toBe(true);
        });

        it(`keeps the failed sample dirty when inventory succeeds ${inventoryFirst ? 'first' : 'last'}`, async () => {
          instance.saveSampleOrChemical(true);
          if (inventoryFirst) finishInventory(true);
          rejectSample(new Error('Save refused'));
          await updateAction.firstCall.returnValue;
          if (!inventoryFirst) finishInventory(true);

          expect(detailClose.called).toBe(false);
          expect(sample.isPendingToSave).toBe(true);
          expect(sample.name).toBe('Edited sample');
          expect(instance.state.isSavingSample).toBe(false);
          expect(instance.context.notifications.add.firstCall.args[0].title).toBe('Sample not saved');
        });

        it(`reports a failed sample save after the tab unmounts, inventory ${inventoryFirst ? 'first' : 'last'}`, async () => {
          const { notifications } = instance.context;
          instance.saveSampleOrChemical(true);
          if (inventoryFirst) finishInventory(true);
          // Switching tabs unmounts SampleDetails (unmountOnExit) while the save is running.
          instance.unmounted = true;
          rejectSample(new Error('Save refused'));
          await updateAction.firstCall.returnValue;

          expect(notifications.add.calledOnce).toBe(true);
          expect(notifications.add.firstCall.args[0].title).toBe('Sample not saved');
          expect(notifications.add.firstCall.args[0].message).toContain('Save refused');
          expect(detailClose.called).toBe(false);
        });

        it(`keeps failed inventory open when the sample succeeds ${inventoryFirst ? 'last' : 'first'}`, async () => {
          instance.saveSampleOrChemical(true);
          if (inventoryFirst) finishInventory(false);
          await finishSample();
          if (!inventoryFirst) finishInventory(false);

          expect(detailClose.called).toBe(false);
          expect(instance.state.isChemicalEdited).toBe(true);
          expect(sample.isPendingToSave).toBe(false);
        });
      });

      it('retains later edits and server-generated fields together', async () => {
        instance.saveSampleOrChemical(true);
        const saved = new Sample(cloneDeep(requestSample));
        saved.updated_at = '2026-12-16T12:00:00Z';
        saved.container.id = 600;
        saved.container.isNew = false;
        saved.container.children[0].id = 601;
        saved.container.children[0].isNew = false;
        saved.updateChecksum();
        finishInventory(true);
        sample.name = 'Newer sample edit';
        sample.container.children[0].name = 'Newer analysis edit';
        resolveSample(saved);
        await updateAction.firstCall.returnValue;

        expect(detailClose.called).toBe(false);
        expect(instance.state.sample).toBe(sample);
        expect(ElementStore.state.selecteds[0]).toBe(sample);
        expect(sample.name).toBe('Newer sample edit');
        expect(sample.updated_at).toBe(saved.updated_at);
        expect(sample.container.id).toBe(600);
        expect(sample.container.children[0].id).toBe(601);
        expect(sample.container.children[0].name).toBe('Newer analysis edit');
        expect(sample.isPendingToSave).toBe(true);
      });

      it('recognizes a clean save even when the response has a different property order', async () => {
        instance.saveSampleOrChemical(true);
        const saved = new Sample(Object.fromEntries(Object.entries(cloneDeep(requestSample)).reverse()));
        finishInventory(true);
        resolveSample(saved);
        await updateAction.firstCall.returnValue;
        expect(sample.isPendingToSave).toBe(false);
        expect(detailClose.calledOnceWith(sample, true)).toBe(true);
      });

      it('keeps sample edits made after the sample response but before inventory completes', async () => {
        instance.saveSampleOrChemical(true);
        await finishSample();
        sample.name = 'Edited after response';
        finishInventory(true);
        expect(detailClose.called).toBe(false);
        expect(sample.isPendingToSave).toBe(true);
      });

      it('keeps inventory edits made before inventory finishes, even with queued React state', async () => {
        instance.saveSampleOrChemical(true);
        await finishSample();
        const queued = [];
        instance.setState = (patch, callback) => queued.push({ patch, callback });
        finishInventory(true, true);
        while (queued.length) {
          const { patch, callback } = queued.shift();
          Object.assign(instance.state, patch);
          if (callback) callback();
        }
        expect(detailClose.called).toBe(false);
        expect(instance.state.isChemicalEdited).toBe(true);
      });

      it('keeps inventory edits made after inventory succeeds while the sample is pending', async () => {
        instance.saveSampleOrChemical(true);
        finishInventory(true);
        instance.editChemical(true);
        await finishSample();
        expect(detailClose.called).toBe(false);
        expect(instance.state.isChemicalEdited).toBe(true);
      });

      it('prevents a second combined save while the sample request is pending', async () => {
        instance.saveSampleOrChemical(true);
        finishInventory(true);
        instance.saveSampleOrChemical(true);
        expect(updateAction.calledOnce).toBe(true);
        expect(instance.render().props.saveDisabled).toBe(true);
        await finishSample();
      });

      it('ordinary Save waits for success without closing', async () => {
        instance.saveSampleOrChemical(false);
        finishInventory(true);
        await finishSample();
        expect(detailClose.called).toBe(false);
        expect(sample.isPendingToSave).toBe(false);
      });

      [false, true].forEach((inReaction) => {
        it(`preserves the selected tab when the ${inReaction ? 'reaction' : 'standalone'} sample finishes in the background`, async () => {
          detailClose.restore();
          if (inReaction) sample.belongTo = reaction;
          const first = { id: 98, type: 'sample' };
          const second = { id: 99, type: 'sample' };
          ElementStore.state.selecteds = [first, second, sample];
          ElementStore.state.activeKey = 2;
          const action = inReaction ? sinon.spy(ElementActions, 'updateSampleForReaction') : updateAction;
          instance.saveSampleOrChemical(true);
          DetailActions.select(1);
          finishInventory(true);
          resolveSample(new Sample(cloneDeep(requestSample)));
          await action.firstCall.returnValue;

          expect(hasSampleTab(sample)).toBe(false);
          expect(ElementStore.state.currentElement).toBe(second);
          expect(ElementStore.state.activeKey).toBe(1);
        });

        it(`waits for ${inReaction ? 'reaction' : 'standalone'} mixture components and saves them once`, async () => {
          sample.sample_type = 'Mixture';
          sample.components = [];
          if (inReaction) sample.belongTo = reaction;
          let resolveComponents;
          const components = sinon.stub(ComponentsFetcher, 'saveOrUpdateComponents')
            .returns(new Promise((resolve) => { resolveComponents = resolve; }));
          const action = inReaction ? sinon.spy(ElementActions, 'updateSampleForReaction') : updateAction;
          instance.saveSampleOrChemical(true);
          finishInventory(true);
          resolveSample(new Sample(cloneDeep(requestSample)));
          await new Promise((resolve) => setTimeout(resolve, 0));
          expect(detailClose.called).toBe(false);
          expect(sample.isPendingToSave).toBe(true);
          resolveComponents([]);
          await action.firstCall.returnValue;
          expect(detailClose.calledOnceWith(sample, true)).toBe(true);
          expect(components.calledOnce).toBe(true);
        });

        it(`retains component edits for retry when ${inReaction ? 'reaction' : 'standalone'} components fail`, async () => {
          sample.sample_type = 'Mixture';
          sample.components = [
            new Component({ id: 101, position: 0, equivalent: 1, amount_mol: 0.001, reference: true,
              molecule: { molecular_weight: 100 }, component_properties: { relative_molecular_weight: 200 } }),
            new Component({ id: 102, position: 1, equivalent: 1, amount_mol: 0.001 }),
          ];
          const storedComponents = cloneDeep(sample.components);
          sample.components[1].equivalent = 2;
          sample.components[1].amount_mol = 0.002;
          if (inReaction) sample.belongTo = reaction;
          const components = sinon.stub(ComponentsFetcher, 'saveOrUpdateComponents');
          components.onFirstCall().rejects(new Error('Components refused'));
          components.onSecondCall().resolves([]);
          const action = inReaction ? sinon.spy(ElementActions, 'updateSampleForReaction') : updateAction;
          instance.saveSampleOrChemical(true);
          const saved = new Sample(cloneDeep(requestSample));
          saved.components = storedComponents;
          saved.container.id = 600;
          saved.container.isNew = false;
          saved.updateChecksum();
          finishInventory(true);
          resolveSample(saved);
          await action.firstCall.returnValue;
          expect(detailClose.called).toBe(false);
          expect(sample.isPendingToSave).toBe(true);
          expect(sample.container.id).toBe(600);
          expect(sample.components[1].equivalent).toBe(2);
          expect(sample.components[1].amount_mol).toBe(0.002);
          expect(instance.context.notifications.add.firstCall.args[0].title).toBe('Sample not saved');

          instance.saveSampleOrChemical(false);
          // Reaction retries save components before issuing the sample request.
          await new Promise((resolve) => setTimeout(resolve, 0));
          resolveSample(new Sample(cloneDeep(requestSample)));
          await action.secondCall.returnValue;
          expect(components.calledTwice).toBe(true);
          expect(components.secondCall.args[1][1].serializeComponent().component_properties.equivalent).toBe(2);
        });
      });

      it('does not close a different sample or leave its Save button busy', async () => {
        instance.saveSampleOrChemical(true);
        const next = new Sample({ ...sample, id: 90 });
        instance.props = { sample: next };
        instance.componentDidUpdate({ sample });
        await finishSample();
        instance.handleInventorySaveComplete(true);
        expect(detailClose.called).toBe(false);
        expect(instance.state.sample).toBe(next);
        expect(instance.state.isSavingSample).toBe(false);
        expect(instance.state.saveInventoryAction).toBe(false);
      });

      it('does not force-close an editor after it unmounts', async () => {
        instance.saveSampleOrChemical(true);
        instance.componentWillUnmount();
        finishInventory(true);
        await finishSample();
        expect(detailClose.called).toBe(false);
      });
    });

    describe('new standalone sample inventory handoff', () => {
      const finish = () => new Promise((resolve) => setTimeout(resolve, 0));
      let saved;
      let next;
      let create;
      let resolveChemical;
      let mounted;

      const mountDetails = (element, mountInventory = true) => {
        const details = new SampleDetails({ sample: element });
        details.context = { notifications: { add: sinon.spy() } };
        details.setState = (patch, callback) => {
          Object.assign(details.state, patch);
          if (callback) callback();
        };
        if (mountInventory) {
          details.chemicalTabRef = { current: {
            fetchChemical: sinon.spy(), markChemicalCreated: sinon.spy(), beginChemicalCreate: sinon.spy(),
          } };
        }
        details.componentDidMount();
        mounted.push(details);
        return details;
      };

      beforeEach(() => {
        mounted = [];
        next = undefined;
        sample.is_new = true;
        buildInstance();
        instance.state.isChemicalEdited = true;
        instance.chemicalTabRef = { current: {
          getChemicalSnapshot: () => ({ cas: '1-2-3', chemical_data: [{ price: '10' }] }),
        } };
        saved = Sample.buildEmpty(2);
        saved.id = 43;
        saved.is_new = false;
        saved.updateChecksum();
        sinon.stub(SamplesFetcher, 'create').resolves(saved);
        sinon.stub(CommentActions, 'fetchComments');
        sinon.stub(ElementStore.StoreModel.prototype, 'navigateToNewElement').callsFake((element) => {
          // The real route fetches a fresh Sample instance after creation.
          next = mountDetails(new Sample({ ...element }));
        });
        create = sinon.stub(ChemicalFetcher, 'create').returns(new Promise((resolve) => {
          resolveChemical = resolve;
        }));
      });

      afterEach(() => mounted.forEach((details) => {
        if (!details.unmounted) details.componentWillUnmount();
      }));

      const start = async (closeView = true) => {
        instance.saveSampleOrChemical(closeView);
        // Ignore the old, unsaved tab closing; inspect the newly-created tab.
        detailClose.resetHistory();
        await finish();
      };

      it('closes the created tab only after inventory creation succeeds', async () => {
        await start();

        expect(create.calledOnce).toBe(true);
        expect(create.firstCall.args[0]).toEqual({
          sample_id: 43, cas: '1-2-3', chemical_data: [{ price: '10' }],
        });
        expect(detailClose.called).toBe(false);
        expect(next.render().props.saveDisabled).toBe(true);
        expect(next.chemicalTabRef.current.beginChemicalCreate.calledOnce).toBe(true);

        resolveChemical({ id: 71, sample_id: 43 });
        await finish();

        expect(detailClose.calledOnceWith(saved, true)).toBe(true);
        expect(next.chemicalTabRef.current.fetchChemical.called).toBe(false);
      });

      it('ordinary Create keeps the new tab open and refreshes the inventory', async () => {
        await start(false);
        resolveChemical({ id: 71, sample_id: 43 });
        await finish();

        expect(detailClose.called).toBe(false);
        expect(next.chemicalTabRef.current.fetchChemical.calledOnceWith(saved)).toBe(true);
      });

      [false, true].forEach((closeView) => {
        it(`does not block ${closeView ? 'Save and Close' : 'Save'} after inventory creation fails without a tab`, async () => {
          saved.can_update = true;
          ElementStore.StoreModel.prototype.navigateToNewElement.callsFake((element) => {
            next = mountDetails(new Sample({ ...element }), false);
          });
          await start();
          resolveChemical({ error: 'Inventory refused' });
          await finish();
          expect(next.chemicalTabRef.current).toBe(null);
          expect(next.state.isChemicalEdited).toBe(true);
          expect(next.state.isCreatingChemical).toBe(false);
          expect(next.context.notifications.add.calledOnce).toBe(true);

          next.saveSampleOrChemical(closeView);

          expect(next.state.saveInventoryAction).toBe(false);
          expect(next.state.isSavingSample).toBe(false);
          expect(next.render().props.saveDisabled).toBe(false);
          expect(detailClose.called).toBe(closeView);
        });
      });

      [undefined, null, {}, { error: 'Refused' }, { id: 71, sample_id: 99 }].forEach((response) => {
        it(`keeps the tab open for an unconfirmed inventory response: ${JSON.stringify(response)}`, async () => {
          await start();
          resolveChemical(response);
          await finish();

          expect(detailClose.called).toBe(false);
          expect(next.context.notifications.add.calledOnce).toBe(true);
          expect(next.state.isChemicalEdited).toBe(true);
          expect(next.state.isCreatingChemical).toBe(false);
        });
      });

      it('reports a refused inventory creation after the tab unmounts', async () => {
        await start();
        const { notifications } = next.context;
        // Switching tabs unmounts SampleDetails (unmountOnExit) while the create is running.
        next.componentWillUnmount();
        resolveChemical({ error: 'Inventory refused' });
        await finish();

        expect(notifications.add.calledOnce).toBe(true);
        expect(notifications.add.firstCall.args[0].title).toBe('Inventory data not saved');
        expect(notifications.add.firstCall.args[0].message).toContain('Inventory refused');
        expect(detailClose.called).toBe(false);
      });

      [false, true].forEach((networkFailure) => {
        it(`keeps the tab open after a ${networkFailure ? 'network' : 'HTTP'} failure`, async () => {
          create.restore();
          const fetchStub = sinon.stub(global, 'fetch');
          if (networkFailure) fetchStub.rejects(new Error('Network unavailable'));
          else fetchStub.resolves(new Response(JSON.stringify({ id: 71, sample_id: 43 }), { status: 500 }));

          await start();
          await finish();

          expect(fetchStub.calledOnce).toBe(true);
          expect(detailClose.called).toBe(false);
          expect(next.context.notifications.add.calledOnce).toBe(true);
        });
      });

      it('keeps new sample edits open after inventory creation', async () => {
        await start();
        next.state.sample.name = 'Edited while creating inventory';
        resolveChemical({ id: 71, sample_id: 43 });
        await finish();

        expect(detailClose.called).toBe(false);
        expect(next.state.sample.isPendingToSave).toBe(true);
      });

      it('keeps new inventory edits and marks their record as already created', async () => {
        await start();
        next.editChemical(true);
        const response = { id: 71, sample_id: 43 };
        resolveChemical(response);
        await finish();

        expect(detailClose.called).toBe(false);
        expect(next.chemicalTabRef.current.fetchChemical.called).toBe(false);
        expect(next.chemicalTabRef.current.markChemicalCreated.calledOnceWith(response)).toBe(true);
        expect(next.state.isChemicalEdited).toBe(true);
      });

      it('does not close a tab that has already unmounted', async () => {
        await start();
        next.componentWillUnmount();
        resolveChemical({ id: 71, sample_id: 43 });
        await finish();

        expect(detailClose.called).toBe(false);
      });

      [false, true].forEach((edited) => {
        it(`waits for queued React updates before closing a ${edited ? 'dirty' : 'clean'} tab`, async () => {
          await start();
          const updates = [];
          next.setState = (patch, callback) => updates.push({ patch, callback });
          if (edited) next.editChemical(true);
          resolveChemical({ id: 71, sample_id: 43 });
          await finish();

          expect(detailClose.called).toBe(false);
          updates.forEach(({ patch }) => Object.assign(next.state, patch));
          updates.forEach(({ callback }) => { if (callback) callback(); });

          expect(detailClose.called).toBe(!edited);
          expect(next.state.isChemicalEdited).toBe(edited);
          expect(next.chemicalTabRef.current.markChemicalCreated.calledOnce).toBe(edited);
        });
      });

      it('does not close another sample if the component receives different props', async () => {
        await start();
        const other = Sample.buildEmpty(2);
        other.id = 90;
        other.is_new = false;
        other.updateChecksum();
        next.props = { sample: other };
        next.componentDidUpdate({ sample: saved });
        resolveChemical({ id: 71, sample_id: 43 });
        await finish();

        expect(detailClose.called).toBe(false);
        expect(next.chemicalTabRef.current.fetchChemical.called).toBe(false);
      });

      it('does not start either create after sample validation fails', async () => {
        sample.melting_point_lowerbound = 100;
        sample.melting_point_upperbound = 50;
        await start();

        expect(SamplesFetcher.create.called).toBe(false);
        expect(create.called).toBe(false);
        expect(next).toBe(undefined);
      });

      it('does not let an unrelated sample consume the pending inventory', async () => {
        let resolveSample;
        SamplesFetcher.create.returns(new Promise((resolve) => { resolveSample = resolve; }));
        await start();
        const unrelated = Sample.buildEmpty(2);
        unrelated.id = 90;
        unrelated.is_new = false;
        const otherDetails = mountDetails(unrelated);
        expect(create.called).toBe(false);

        resolveSample(saved);
        await finish();
        expect(create.calledOnce).toBe(true);
        expect(create.firstCall.args[0].sample_id).toBe(43);
        resolveChemical({ id: 71, sample_id: 43 });
        await finish();

        expect(detailClose.calledOnceWith(saved, true)).toBe(true);
        expect(otherDetails.context.notifications.add.called).toBe(false);
      });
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
