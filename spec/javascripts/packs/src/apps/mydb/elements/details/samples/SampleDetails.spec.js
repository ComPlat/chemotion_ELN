import expect from 'expect';
import sinon from 'sinon';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import SampleDetails from 'src/apps/mydb/elements/details/samples/SampleDetails';
import SampleFactory from 'factories/SampleFactory';
import CopyButton from 'src/components/common/CopyButton';
import LoadingActions from 'src/stores/alt/actions/LoadingActions';
import ElementActions from 'src/stores/alt/actions/ElementActions';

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

  ['MOF', 'Mixture'].forEach((sampleType) => {
    it(`hides the ${sampleType} SMILES and Molfile rows without altering their data`, () => {
      sample.sample_type = sampleType;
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
  });

  it('shows stored SMILES and molfile values in the ordinary sample identifiers panel', () => {
    sample.sample_type = 'Micromolecule';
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
