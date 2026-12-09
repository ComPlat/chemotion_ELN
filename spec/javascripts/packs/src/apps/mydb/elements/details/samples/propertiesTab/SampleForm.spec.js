import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import SampleForm from 'src/apps/mydb/elements/details/samples/propertiesTab/SampleForm';
import SampleFactory from 'factories/SampleFactory';
import MoleculesFetcher from 'src/fetchers/MoleculesFetcher';
import { MOF_CIF_CONTAINER_TYPE } from 'src/components/mof/mofUtils';

configure({ adapter: new Adapter() });

const buildInstance = (sample) => {
  const instance = new SampleForm({
    sample,
    handleSampleChanged: () => {},
    showStructureEditor: () => {},
    customizableField: () => {},
    decoupleMolecule: () => {},
  });
  // isolate from the heavy real implementation so we only assert the input wiring
  instance.handleFieldChanged = sinon.spy();
  return instance;
};

const findControl = (wrapper) => wrapper.find('FormControl');

describe('SampleForm new property inputs', () => {
  let sample;
  let instance;
  let notificationCalls;

  beforeEach(async () => {
    notificationCalls = [];
    sample = await SampleFactory.build('empty');
    sample.can_update = true;
    sample.xref = {};
    instance = buildInstance(sample);
    // SampleForm uses this.context.notifications (legacy React context).
    // Set it manually since the instance is created directly, not via mount/shallow.
    instance.context = { notifications: { add: (n) => notificationCalls.push(n) } };
  });

  describe('numericInputWithAddon', () => {
    it('stores the parsed value as typed without clamping (clamp is on blur)', () => {
      const wrapper = shallow(instance.numericInputWithAddon(sample, 'xref_moisture', 'Moisture', '%', 0, 100));
      findControl(wrapper).simulate('change', { target: { value: '150' } });
      expect(instance.handleFieldChanged.calledWith('xref_moisture', 150)).toEqual(true);
      expect(notificationCalls.length).toEqual(0);
    });

    it('stores decimal values and exposes step="any"', () => {
      const wrapper = shallow(instance.numericInputWithAddon(sample, 'xref_moisture', 'Moisture', '%', 0, 100));
      expect(findControl(wrapper).props().step).toEqual('any');
      findControl(wrapper).simulate('change', { target: { value: '12.5' } });
      expect(instance.handleFieldChanged.calledWith('xref_moisture', 12.5)).toEqual(true);
    });

    it('stores null for an empty input', () => {
      const wrapper = shallow(instance.numericInputWithAddon(sample, 'xref_moisture', 'Moisture', '%', 0, 100));
      findControl(wrapper).simulate('change', { target: { value: '' } });
      expect(instance.handleFieldChanged.calledWith('xref_moisture', null)).toEqual(true);
    });

    it('never stores NaN for intermediate/invalid input', () => {
      const wrapper = shallow(instance.numericInputWithAddon(sample, 'xref_moisture', 'Moisture', '%', 0, 100));
      findControl(wrapper).simulate('change', { target: { value: '-' } });
      expect(instance.handleFieldChanged.called).toEqual(false);
    });

    it('clamps to the max bound on blur and notifies', () => {
      const wrapper = shallow(instance.numericInputWithAddon(sample, 'xref_moisture', 'Moisture', '%', 0, 100));
      findControl(wrapper).simulate('blur', { target: { value: '150' } });
      expect(instance.handleFieldChanged.calledWith('xref_moisture', 100)).toEqual(true);
      expect(notificationCalls.length).toEqual(1);
    });

    it('clamps to the min bound on blur and notifies', () => {
      const wrapper = shallow(instance.numericInputWithAddon(sample, 'xref_particle_size', 'Particle size', 'µm', 0));
      findControl(wrapper).simulate('blur', { target: { value: '-5' } });
      expect(instance.handleFieldChanged.calledWith('xref_particle_size', 0)).toEqual(true);
      expect(notificationCalls.length).toEqual(1);
    });

    it('does not clamp or notify for an in-range value on blur', () => {
      const wrapper = shallow(instance.numericInputWithAddon(sample, 'xref_moisture', 'Moisture', '%', 0, 100));
      findControl(wrapper).simulate('blur', { target: { value: '42' } });
      expect(instance.handleFieldChanged.called).toEqual(false);
      expect(notificationCalls.length).toEqual(0);
    });
  });

  describe('moleculeInput', () => {
    const findMoleculeSelect = (wrapper) => wrapper.findWhere((n) => n.prop('name') === 'moleculeName');

    it('shows the assigned molecule name when it matches the current molecule', () => {
      sample.molecule = { id: 42 };
      sample.molecule_name = { label: 'Water', value: 5, mid: 42, desc: 'iupac_name' };
      const wrapper = shallow(instance.moleculeInput());
      expect(findMoleculeSelect(wrapper).props().value).toEqual({
        value: 5, label: 'Water', type: 'iupac_name',
      });
    });

    it('clears the field when the structure was redrawn (molecule id no longer matches)', () => {
      sample.molecule = { id: 42 };
      sample.molecule_name = { label: 'Water', value: 5, mid: 999, desc: 'iupac_name' };
      const wrapper = shallow(instance.moleculeInput());
      expect(findMoleculeSelect(wrapper).props().value).toBeNull();
    });

    it('keeps the value for a name just picked from the dropdown (option carries no mid)', () => {
      // updateMolName stores the raw react-select option, which has no `mid`;
      // that must not be mistaken for a structure redraw.
      sample.molecule = { id: 42 };
      sample.molecule_name = { label: 'Water', value: 5, type: 'iupac_name' };
      const wrapper = shallow(instance.moleculeInput());
      expect(findMoleculeSelect(wrapper).props().value).toEqual({
        value: 5, label: 'Water', type: 'iupac_name',
      });
    });

    it('shows no selected value when the sample has no assigned molecule name', () => {
      sample.molecule = { id: 42 };
      sample.molecule_name = {};
      const wrapper = shallow(instance.moleculeInput());
      expect(findMoleculeSelect(wrapper).props().value).toBeNull();
    });

    it('still shows the value for a disabled (read-only) select whose options never loaded', () => {
      // Read-only/disabled selects never fire onMenuOpen, so molecule_names (the
      // lazily-fetched plural options) stays unset; the value must still display.
      sample.molecule = { id: 42 };
      sample.molecule_name = { label: 'Water', value: 5, mid: 42, desc: 'iupac_name' };
      sample.molecule_names = undefined;
      sample.can_update = false;
      const wrapper = shallow(instance.moleculeInput());
      const select = findMoleculeSelect(wrapper);
      expect(select.props().isDisabled).toBe(true);
      expect(select.props().value).toEqual({ value: 5, label: 'Water', type: 'iupac_name' });
    });
  });

  describe('physicalStateInput', () => {
    const findSelect = (wrapper) => wrapper.findWhere((n) => n.prop('name') === 'physicalState');

    it('renders capitalized labels with lowercase values', () => {
      const wrapper = shallow(instance.physicalStateInput(sample));
      expect(findSelect(wrapper).props().options).toEqual([
        { label: 'Solid', value: 'solid' },
        { label: 'Liquid', value: 'liquid' },
        { label: 'Gas', value: 'gas' },
      ]);
    });

    it('reflects the current xref value as the selected option', () => {
      sample.xref = { physical_state: 'liquid' };
      const wrapper = shallow(instance.physicalStateInput(sample));
      expect(findSelect(wrapper).props().value).toEqual({ label: 'Liquid', value: 'liquid' });
    });

    it('stores the lowercase value on selection', () => {
      const wrapper = shallow(instance.physicalStateInput(sample));
      findSelect(wrapper).props().onChange({ label: 'Solid', value: 'solid' });
      expect(instance.handleFieldChanged.calledWith('xref_physical_state', 'solid')).toEqual(true);
    });

    it('stores null when cleared', () => {
      const wrapper = shallow(instance.physicalStateInput(sample));
      findSelect(wrapper).props().onChange(null);
      expect(instance.handleFieldChanged.calledWith('xref_physical_state', null)).toEqual(true);
    });
  });

  describe('Decoupled checkbox', () => {
    const findDecoupled = (wrapper) => wrapper.findWhere((n) => n.prop('label') === 'Decoupled');
    const renderForm = (s) => shallow(
      <SampleForm
        sample={s}
        handleSampleChanged={() => {}}
        showStructureEditor={() => {}}
        customizableField={() => {}}
        decoupleMolecule={() => {}}
      />
    );

    it('is offered whenever the sample can be updated', () => {
      expect(findDecoupled(renderForm(sample)).length).toEqual(1);
    });

    it('is not offered for a read-only sample', () => {
      sample.can_update = false;
      expect(findDecoupled(renderForm(sample)).length).toEqual(0);
    });
  });
});

describe('SampleForm MOF identity fields', () => {
  let sample;
  let wrapper;
  let changed;
  let notify;

  const purityInput = () => wrapper.find('[label="Purity"]');

  beforeEach(async () => {
    sample = await SampleFactory.build('empty');
    sample.sample_type = 'MOF';
    sample.xref = { color: 'Blue', form: 'Crystals' };
    sample.purity = 0.8;
    changed = sinon.spy();
    notify = sinon.spy();
    wrapper = shallow(<SampleForm
      sample={sample}
      handleSampleChanged={changed}
      showStructureEditor={() => {}}
      customizableField={() => {}}
      decoupleMolecule={() => {}}
    />);
    wrapper.instance().context = { notifications: { add: notify } };
  });

  afterEach(() => wrapper.unmount());

  it('places Color and Purity below the labels row and renames the sample Name label', () => {
    const rows = wrapper.find('Row').map((row) => row);
    const labelsIndex = rows.findIndex((row) => row.find('#txinput_short_label').exists());
    const fieldsRow = rows[labelsIndex + 1];
    expect(fieldsRow.find('#txinput_xref_color').prop('value')).toBe('Blue');
    expect(fieldsRow.find('[label="Purity"]').prop('value')).toBe(0.8);
    const labels = wrapper.find('FormLabel').map((label) => label.text());
    expect(labels).toContain('Name (MOF class)');
    expect(labels).toContain('Molecule name');
    expect(labels).not.toContain('Name');
  });

  it('stores Color and Purity in the core sample fields and includes them when saving', () => {
    wrapper.find('#txinput_xref_color').simulate('change', { target: { value: 'Green' } });
    purityInput().prop('onChange')({ value: 0.95 });
    const serialized = sample.serialize();
    expect(serialized.xref).toMatchObject({ color: 'Green', form: 'Crystals' });
    expect(serialized.purity).toBe(0.95);
    expect(sample.changed).toBe(true);
    sinon.assert.calledWith(changed, sample);
    sinon.assert.notCalled(notify);
  });

  it('accepts zero and one as core purity bounds', () => {
    [0, 1].forEach((value) => {
      purityInput().prop('onChange')({ value });
      expect(sample.purity).toBe(value);
    });
    sinon.assert.notCalled(notify);
  });

  it('reuses core purity validation for out-of-range values', () => {
    [-0.1, 1.1].forEach((value) => {
      purityInput().prop('onChange')({ value });
      expect(sample.purity).toBe(1);
    });
    sinon.assert.calledTwice(notify);
    sinon.assert.calledWith(notify, {
      message: 'Purity value should be >= 0 and <=1', level: 'error',
    });
  });

  it('disables Color and Purity for read-only samples', () => {
    sample.can_update = false;
    wrapper.setProps({ sample });
    expect(wrapper.find('#txinput_xref_color').prop('disabled')).toBe(true);
    expect(wrapper.find('#txinput_xref_color').prop('readOnly')).toBe(true);
    expect(purityInput().prop('disabled')).toBe(true);
  });
});

describe('SampleForm MOF analysis', () => {
  let sample;
  let instance;
  let fetchMolecule;

  const deferred = () => {
    let resolve;
    const promise = new Promise((finish) => { resolve = finish; });
    return { promise, resolve };
  };

  beforeEach(async () => {
    sample = await SampleFactory.build('empty');
    sample.sample_type = 'MOF';
    sample.sample_details = { mof: { fragments: [{ smiles: 'C', ratio: 1 }] } };
    instance = buildInstance(sample);
    fetchMolecule = sinon.stub(MoleculesFetcher, 'fetchBySmi');
  });

  afterEach(() => sinon.restore());

  it('saves CIF reference edits as MOF metadata without losing existing details', () => {
    sample.sample_details = {
      unrelated: true,
      mof: { ...sample.sample_details.mof, mofid: 'full identifier', ccdc_no: '755080' },
    };
    sinon.stub(instance, 'attachMofMolecule');
    const wrapper = shallow(instance.render());
    const edit = wrapper.find('MofGenerator').prop('onDetailsChange');
    edit({ ccdc_no: '1234567' });
    edit({ ccdc_link: 'https://www.ccdc.cam.ac.uk/structures/Search?pid=ccdc:1234567' });

    expect(sample.serialize().sample_details).toMatchObject({
      unrelated: true,
      mof: {
        mofid: 'full identifier', ccdc_no: '1234567',
        ccdc_link: 'https://www.ccdc.cam.ac.uk/structures/Search?pid=ccdc:1234567',
        fragments: [{ smiles: 'C', ratio: 1 }],
      },
    });
    expect(sample.changed).toBe(true);
    wrapper.unmount();
  });

  it('preserves user-entered fields on a new CIF analysis and replaces derived fields', () => {
    const userFields = {
      name: 'My framework', substrate: 'Glass', coating: 'Gold', dimensions: '2 x 3 mm',
      surface_coated: true,
      format_comments: 'Comment', defects: [{ defect_type: 'Vacancy', description: 'Missing linker' }],
    };
    sample.sample_details = { unrelated: true, mof: { ...userFields, mofkey: 'old', svg: 'unused.svg' } };
    sinon.stub(instance, 'resolveMofFragments');
    sinon.stub(instance, 'attachMofMolecule');
    instance.handleMofResult({ result: {
      mofid: 'C MOFid-v1.pcu.cat0.wrapper;new', mofkey: 'new', smiles_nodes: 'C', node_ratios: [3],
    } });
    expect(sample.sample_details.mof).toMatchObject({ ...userFields, mofkey: 'new' });
    expect(sample.sample_details.mof.fragments[0].ratio).toEqual(3);
    expect(sample.sample_details.mof.svg).toEqual(undefined);
    expect(sample.sample_details.unrelated).toEqual(true);
    sinon.assert.notCalled(fetchMolecule);
  });

  it('preserves an unchecked surface setting and hidden values when analyzing another CIF', () => {
    const surface = { surface_coated: false, substrate: 'Glass', coating: 'Gold', dimensions: '2 x 3 mm' };
    sample.sample_details.mof = { ...sample.sample_details.mof, ...surface };
    sinon.stub(instance, 'resolveMofFragments');
    sinon.stub(instance, 'attachMofMolecule');

    instance.handleMofResult({ result: { mofid: 'C MOFid-v1.pcu.cat0', smiles_nodes: 'C' } });

    expect(sample.sample_details.mof).toMatchObject(surface);
    expect(sample.serialize().sample_details.mof).toMatchObject(surface);
  });

  it('keeps the uploaded CIF outside the analyses and removes the unsaved CIF on Clear', () => {
    sinon.stub(instance, 'resolveMofFragments');
    sinon.stub(instance, 'attachMofMolecule');
    const cifContainer = () => sample.container.children
      .find((child) => child.container_type === MOF_CIF_CONTAINER_TYPE);

    instance.handleMofResult({
      result: { mofid: 'C MOFid-v1.pcu.cat0', smiles_nodes: 'C', filename: 'a.cif' }, file: { name: 'a.cif' },
    });
    expect(cifContainer().attachments[0].filename).toEqual('a.cif');
    expect(sample.analysesContainers()[0].children.length).toEqual(0);

    instance.handleMofResult({ result: null });
    expect(cifContainer()).toEqual(undefined);
    expect(sample.sample_details.mof).toEqual(undefined);
  });

  it('does not restore MOF data when a fragment lookup finishes after Clear', async () => {
    const lookup = deferred();
    fetchMolecule.returns(lookup.promise);
    const pending = instance.resolveMofFragments(sample);
    instance.handleMofResult({ result: null });
    lookup.resolve({ id: 1, iupac_name: 'methane' });
    await pending;
    expect(sample.sample_details.mof).toEqual(undefined);
  });

  it('keeps edited rows and metadata while enriching unchanged fragments', async () => {
    const lookup = deferred();
    fetchMolecule.returns(lookup.promise);
    const otherFragment = { smiles: 'O', ratio: 2 };
    sample.sample_details.mof.fragments.push(otherFragment);
    const pending = instance.resolveMofFragments(sample);
    const edited = { smiles: 'C', ratio: 6, iupac: 'User name' };
    sample.sample_details.mof = {
      ...sample.sample_details.mof, substrate: 'Glass', fragments: [edited, otherFragment],
    };
    lookup.resolve({ id: 1, iupac_name: 'Resolved name' });
    await pending;
    expect(sample.sample_details.mof.substrate).toEqual('Glass');
    expect(sample.sample_details.mof.fragments[0]).toEqual(edited);
    expect(sample.sample_details.mof.fragments[1].iupac).toEqual('Resolved name');
  });

  it('ignores fragment lookups from an earlier analysis', async () => {
    const lookup = deferred();
    fetchMolecule.returns(lookup.promise);
    const pending = instance.resolveMofFragments(sample);
    sinon.stub(instance, 'resolveMofFragments');
    sinon.stub(instance, 'attachMofMolecule');
    instance.handleMofResult({ result: { mofid: 'new', smiles_nodes: 'N' } });
    lookup.resolve({ id: 1, iupac_name: 'Old name' });
    await pending;
    expect(sample.sample_details.mof.mofid).toEqual('new');
    expect(sample.sample_details.mof.fragments[0].smiles).toEqual('N');
    expect(sample.sample_details.mof.fragments[0].iupac).toEqual('');
  });

  it('does not attach a molecule after the MOF result was cleared', async () => {
    const lookup = deferred();
    fetchMolecule.returns(lookup.promise);
    const originalMolecule = sample.molecule;
    const pending = instance.attachMofMolecule(sample);
    instance.handleMofResult({ result: null });
    lookup.resolve({ id: 1, molfile: 'old molfile' });
    await pending;
    expect(sample.molecule).toEqual(originalMolecule);
  });

  it('keeps the newest attached molecule when requests finish out of order', async () => {
    const oldLookup = deferred();
    const newLookup = deferred();
    fetchMolecule.onFirstCall().returns(oldLookup.promise);
    fetchMolecule.onSecondCall().returns(newLookup.promise);
    const first = instance.attachMofMolecule(sample);
    sample.sample_details.mof = { fragments: [{ smiles: 'N' }] };
    const second = instance.attachMofMolecule(sample);
    newLookup.resolve({ id: 2, molfile: 'new molfile' });
    await second;
    oldLookup.resolve({ id: 1, molfile: 'old molfile' });
    await first;
    expect(sample.molecule_id).toEqual(2);
    expect(sample.molfile).toEqual('new molfile');
  });

  it('ignores pending lookups after leaving the MOF sample type', async () => {
    const lookup = deferred();
    fetchMolecule.returns(lookup.promise);
    const pending = instance.resolveMofFragments(sample);
    sample.sample_type = 'Micromolecule';
    lookup.resolve({ id: 1, iupac_name: 'Old name' });
    await pending;
    expect(sample.sample_details.mof.fragments[0].iupac).toEqual(undefined);
  });

  it('ignores pending lookups after the form unmounts', async () => {
    const lookup = deferred();
    fetchMolecule.returns(lookup.promise);
    const pending = instance.resolveMofFragments(sample);
    instance.componentWillUnmount();
    lookup.resolve({ id: 1, iupac_name: 'Old name' });
    await pending;
    expect(sample.sample_details.mof.fragments[0].iupac).toEqual(undefined);
  });
});
