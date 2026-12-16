import expect from 'expect';
import sinon from 'sinon';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
// Initialize the root store before the model/component graph's circular imports.
import 'src/stores/mobx/RootStore';
import Sample from 'src/models/Sample';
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
