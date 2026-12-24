import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import SampleForm from 'src/apps/mydb/elements/details/samples/propertiesTab/SampleForm';
import SampleFactory from 'factories/SampleFactory';
import MoleculesFetcher from 'src/fetchers/MoleculesFetcher';
import DetailActions from 'src/stores/alt/actions/DetailActions';
import { attachMofCif, MOF_CIF_CONTAINER_TYPE } from 'src/components/mof/mofUtils';

configure({ adapter: new Adapter() });

const buildInstance = (sample) => {
  const instance = new SampleForm({
    sample,
    handleSampleChanged: () => {},
    showStructureEditor: () => {},
    customizableField: () => {},
    decoupleMolecule: () => {},
    setMoleculeLoading: () => {},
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

    afterEach(() => sinon.restore());

    [null, { id: '_none_' }].forEach((molecule) => {
      it(`keeps blank molecule names editable without loading for ${JSON.stringify(molecule)}`, () => {
        sample.molecule = molecule;
        sample.molecule_names = [{ label: 'Old molecule name', value: 5 }];
        sinon.stub(instance, 'setState').callsFake((patch) => {
          instance.state = { ...instance.state, ...patch };
        });
        const lookup = sinon.stub(DetailActions, 'updateMoleculeNames');
        const wrapper = shallow(instance.moleculeInput());
        const select = findMoleculeSelect(wrapper);

        expect(select.prop('isDisabled')).toBe(false);
        expect(select.prop('options')).toEqual([]);
        select.prop('onMenuOpen')();
        select.prop('onInputChange')('Custom name', { action: 'input-change' });
        select.prop('onCreateOption')('Custom name');

        expect(instance.state.moleculeNameInputValue).toBe('Custom name');
        expect(instance.state.isMolNameLoading).toBe(false);
        sinon.assert.notCalled(lookup);
        wrapper.unmount();
      });
    });

    it('supports typing, selecting, and clearing an ordinary molecule name', () => {
      sample.sample_type = 'Micromolecule';
      sample.molecule = { id: 42 };
      sinon.stub(instance, 'setState').callsFake((patch) => {
        instance.state = { ...instance.state, ...patch };
      });
      const wrapper = shallow(instance.moleculeInput());
      const select = findMoleculeSelect(wrapper);

      select.prop('onInputChange')('Typed water', { action: 'input-change' });
      expect(instance.state.moleculeNameInputValue).toBe('Typed water');

      const name = { label: 'Water', value: 5 };
      select.prop('onChange')(name);
      expect(instance.state.moleculeNameInputValue).toBe('Water');
      expect(sample.molecule_name).toBe(name);

      select.prop('onChange')(null);
      expect(instance.state.moleculeNameInputValue).toBe('');
      expect(sample.molecule_name).toBe(null);
      wrapper.unmount();
    });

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

  const purityInput = () => wrapper.find('NumeralInputWithUnitsCompo');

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
    expect(fieldsRow.find('NumeralInputWithUnitsCompo').prop('value')).toBe(0.8);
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

  it('provides a hover and keyboard-focus hint explaining the purity range', () => {
    const label = shallow(purityInput().prop('label'));
    const hint = label.find('OverlayTrigger');
    expect(hint.prop('trigger')).toEqual(['hover', 'focus']);
    expect(hint.prop('overlay').props.children).toBe('Enter a value from 0 to 1 (e.g. 0.95 = 95%).');
    expect(label.find('[aria-label="Purity range"]').prop('tabIndex')).toBe(0);
    label.unmount();
  });

  it('moves the surface checkbox beside Purity and preserves stored fields when toggled', () => {
    const surface = { substrate: 'Glass', coating: 'Gold', dimensions: '2 x 3 mm' };
    sample.sample_details = { mof: { ...surface, surface_coated: true, mofid: 'original', fragments: [] } };
    sinon.stub(wrapper.instance(), 'attachMofMolecule');
    wrapper.setProps({ sample });
    const checkbox = () => wrapper.find('[name="mofSurfaceCoated"]');
    expect(checkbox().closest('Row').find('NumeralInputWithUnitsCompo').exists()).toBe(true);

    [false, true].forEach((checked) => {
      checkbox().simulate('change', { target: { checked } });
      wrapper.setProps({ sample });
      expect(checkbox().prop('checked')).toBe(checked);
      expect(sample.serialize().sample_details.mof).toMatchObject({
        ...surface, surface_coated: checked, mofid: 'original',
      });
      const details = shallow(wrapper.find('MofDetails').getElement());
      expect(details.find('[name="mofSubstrate"]').exists()).toBe(checked);
      details.unmount();
    });
    sinon.assert.calledTwice(changed);
  });

  it('keeps the surface checkbox compatible with saved values and read-only permissions', () => {
    sample.sample_details = { mof: { substrate: 'Glass' } };
    sample.can_update = false;
    wrapper.setProps({ sample });
    const checkbox = wrapper.find('[name="mofSurfaceCoated"]');
    expect(checkbox.prop('checked')).toBe(true);
    expect(checkbox.prop('disabled')).toBe(true);
    checkbox.simulate('change', { target: { checked: false } });
    expect(sample.sample_details.mof).toEqual({ substrate: 'Glass' });
    sinon.assert.notCalled(changed);
    sample.sample_details.mof.surface_coated = false;
    wrapper.setProps({ sample });
    expect(wrapper.find('[name="mofSurfaceCoated"]').prop('checked')).toBe(false);
  });

  it('hides Solvents only for MOFs without deleting stored solvent data', () => {
    const stored = [{ id: 7, label: 'Water', smiles: 'O', amount_l: 0.001 }];
    sample.solvent = stored.map((solvent) => ({ ...solvent }));
    wrapper.setProps({ sample });
    expect(wrapper.find('SampleDetailsSolvents').exists()).toBe(false);
    expect(sample.serialize().solvent).toEqual(stored);
    sample.sample_type = 'Micromolecule';
    const ordinary = shallow(<SampleForm {...wrapper.instance().props} sample={sample} />);
    expect(ordinary.find('SampleDetailsSolvents').exists()).toBe(true);
    ordinary.unmount();
  });
});

describe('SampleForm leaving MOF', () => {
  let sample;
  let instance;
  let onChange;

  const cifContainer = () => sample.container.children
    .find((child) => child.container_type === MOF_CIF_CONTAINER_TYPE);

  const selectAndConfirm = (sampleType) => {
    instance.handleSampleTypeChanged({ value: sampleType });
    const input = shallow(instance.sampleTypeInput());
    input.find('Button').filterWhere((button) => button.text() === 'Confirm').prop('onClick')();
    input.unmount();
  };

  beforeEach(async () => {
    sample = await SampleFactory.build('empty');
    sample.sample_type = 'MOF';
    sample.sample_details = { unrelated: 'retained', mof: { mofid: 'original identifier' } };
    instance = buildInstance(sample);
    onChange = sinon.spy(instance.props, 'handleSampleChanged');
    sinon.stub(instance, 'setState').callsFake((patch, callback) => {
      instance.state = { ...instance.state, ...patch };
      callback?.();
    });
    sinon.stub(instance, 'createComponentsFromCurrentSample');
  });

  afterEach(() => sinon.restore());

  it('anchors the confirmation to the start of the sample type field and applies only when confirmed', () => {
    const nativeConfirm = sinon.stub(window, 'confirm');
    instance.handleSampleTypeChanged({ value: 'Micromolecule', label: 'Single molecule' });
    const element = instance.sampleTypeInput();
    const input = shallow(element);

    expect(input.find('Tooltip').text()).toContain('Changing to Single molecule will remove the CIF');
    const overlay = input.find('Overlay');
    expect(overlay.prop('show')).toBe(true);
    expect(overlay.prop('placement')).toBe('bottom-start');
    expect(overlay.prop('rootClose')).toBe(true);
    expect(element.ref).toBe(instance.sampleTypeRef);
    const target = document.createElement('div');
    instance.sampleTypeRef.current = target;
    expect(overlay.prop('target')()).toBe(target);
    expect(input.find('[name="sampleType"]').prop('value').value).toBe('MOF');
    expect(sample.sample_type).toBe('MOF');
    sinon.assert.notCalled(onChange);
    sinon.assert.notCalled(nativeConfirm);

    input.find('Button').filterWhere((button) => button.text() === 'Confirm').prop('onClick')();
    instance.confirmSampleTypeChange();

    expect(sample.sample_type).toBe('Micromolecule');
    expect(instance.state.pendingTypeChange).toBe(null);
    sinon.assert.calledOnceWithExactly(onChange, sample);
    input.unmount();
  });

  [
    ['Micromolecule', 'MOF'],
    ['Mixture', 'MOF'],
    ['MOF', 'Micromolecule'],
    ['MOF', 'Mixture'],
  ].forEach(([from, to]) => {
    it(`preserves all data and pending requests when cancelling ${from} to ${to}`, () => {
      sample.sample_type = from;
      sample.molecule = { id: 8, inchikey: 'ORIGINAL-KEY', cano_smiles: 'C.O' };
      sample.molecule_id = 8;
      sample.molfile = 'original molfile';
      sample.molecule_name = { label: 'Original molecule name', value: 9 };
      instance.state.moleculeNameInputValue = 'Original molecule name';
      sample.components = [{ name: 'Original component' }];
      attachMofCif(sample, { name: 'original.cif' });
      const attachment = cifContainer().attachments[0];
      attachment.is_new = false;
      attachment.id = 7;
      const original = JSON.parse(JSON.stringify(sample.serializeMaterial()));
      const previousState = instance.state;
      const analysis = {};
      const lookup = {};
      instance.mofAnalysisRequest = analysis;
      instance.mofMoleculeRequest = lookup;
      const loading = sinon.spy(instance.props, 'setMoleculeLoading');

      instance.handleSampleTypeChanged({ value: to });
      const input = shallow(instance.sampleTypeInput());
      expect(input.find('Overlay').prop('show')).toBe(true);
      expect(JSON.parse(JSON.stringify(sample.serializeMaterial()))).toEqual(original);
      if (from === 'MOF') {
        input.find('Overlay').prop('onHide')();
      } else {
        input.find('Button').filterWhere((button) => button.text() === 'Discard').prop('onClick')();
      }

      expect(JSON.parse(JSON.stringify(sample.serializeMaterial()))).toEqual(original);
      expect(instance.state).toEqual(previousState);
      expect(instance.state.moleculeNameInputValue).toBe('Original molecule name');
      expect(instance.mofAnalysisRequest).toBe(analysis);
      expect(instance.mofMoleculeRequest).toBe(lookup);
      sinon.assert.notCalled(loading);
      sinon.assert.notCalled(onChange);
      sinon.assert.notCalled(instance.createComponentsFromCurrentSample);
      input.unmount();
    });
  });

  [
    ['Micromolecule', 'MOF'],
    ['Mixture', 'MOF'],
    ['MOF', 'Micromolecule'],
    ['MOF', 'Mixture'],
  ].forEach(([from, to]) => {
    it(`clears the molecule name input after confirming ${from} to ${to}`, () => {
      sample.sample_type = from;
      sample.molecule_name = { label: 'Old molecule name', value: 9 };
      instance.state.moleculeNameInputValue = 'Old molecule name';
      const previousProps = instance.props;

      selectAndConfirm(to);
      instance.componentDidUpdate(previousProps);

      expect(sample.molecule_name).toBe(null);
      expect(instance.state.moleculeNameInputValue).toBe('');
      expect(sample.serialize().molecule_name_id).toBeUndefined();
      const input = shallow(instance.moleculeInput());
      expect(input.find('[name="moleculeName"]').prop('inputValue')).toBe('');
      input.unmount();
    });
  });

  it('does not restore the old name after an unsaved Micromolecule to MOF round trip', () => {
    sample.sample_type = 'Micromolecule';
    sample.molecule_name = { label: 'Benzene', value: 9 };
    instance.state.moleculeNameInputValue = 'Benzene';

    selectAndConfirm('MOF');
    selectAndConfirm('Micromolecule');

    expect(sample.molecule_name).toBe(null);
    const input = shallow(instance.moleculeInput());
    expect(input.find('[name="moleculeName"]').prop('inputValue')).toBe('');
    input.unmount();
  });

  it('keeps name input editable after a type switch and looks up names when a new molecule resolves', () => {
    sample.molecule_names = [{ label: 'Old molecule name', value: 5 }];
    selectAndConfirm('Micromolecule');
    const lookup = sinon.stub(DetailActions, 'updateMoleculeNames');
    const emptyInput = shallow(instance.moleculeInput());
    expect(sample.molecule).toBe(null);
    expect(emptyInput.find('[name="moleculeName"]').prop('isDisabled')).toBe(false);
    expect(emptyInput.find('[name="moleculeName"]').prop('options')).toEqual([]);
    emptyInput.find('[name="moleculeName"]').prop('onMenuOpen')();
    expect(instance.state.isMolNameLoading).toBe(false);
    sinon.assert.notCalled(lookup);
    emptyInput.unmount();

    sample.molecule = { id: 42 };
    const restoredInput = shallow(instance.moleculeInput());
    const select = restoredInput.find('[name="moleculeName"]');
    expect(select.prop('isDisabled')).toBe(false);
    select.prop('onMenuOpen')();

    sinon.assert.calledOnceWithExactly(lookup, sample);
    expect(instance.state.isMolNameLoading).toBe(true);
    const name = { label: 'Benzene', value: 5 };
    select.prop('onChange')(name);
    expect(sample.molecule_name).toBe(name);
    expect(instance.state.moleculeNameInputValue).toBe('Benzene');
    select.prop('onCreateOption')('Custom name');
    sinon.assert.calledWithExactly(lookup, sample, 'Custom name');
    expect(instance.state.moleculeNameInputValue).toBe('Custom name');
    restoredInput.unmount();
  });

  ['Micromolecule', 'Mixture'].forEach((sampleType) => {
    it(`clears the MOF structure before switching to ${sampleType} without creating components`, () => {
      sample.molecule = { id: 8, inchikey: 'MOF-KEY', cano_smiles: 'C.O' };
      sample.molecule_id = 8;
      sample.molfile = 'MOF molfile';
      sample.molecule_name = { label: 'MOF structure', value: 9 };
      sample.showed_name = 'MOF structure';
      sample.sample_svg_file = 'mof.svg';
      sample.components = [{ name: 'Stale component' }];

      selectAndConfirm(sampleType);

      expect(sample.sample_type).toBe(sampleType);
      expect(sample.molecule).toBe(null);
      expect(sample.molecule_id).toBe(null);
      expect(sample.molfile).toBe('');
      expect(sample.molecule_name).toBe(null);
      expect(sample.showed_name).toBe('');
      expect(sample.sample_svg_file).toBe(null);
      expect(sample.components).toEqual([]);
      expect(sample.sample_details).toEqual({ unrelated: 'retained' });
      expect(sample.serialize().molecule_id).toBeUndefined();
      expect(sample.serializeMaterial().components).toEqual([]);
      sinon.assert.notCalled(instance.createComponentsFromCurrentSample);
      sinon.assert.calledOnceWithExactly(onChange, sample);
    });
  });

  it('discards mixture components when entering MOF without mutating their original array', () => {
    sample.sample_type = 'Mixture';
    const components = [{ name: 'Original component' }];
    sample.components = components;

    selectAndConfirm('MOF');

    expect(sample.components).toEqual([]);
    expect(sample.serializeMaterial().components).toEqual([]);
    expect(components).toEqual([{ name: 'Original component' }]);
    expect(sample.isValid).toBe(false);
    sinon.assert.notCalled(instance.createComponentsFromCurrentSample);
  });

  it('keeps ordinary molecule-to-mixture conversion without a MOF confirmation', () => {
    sample.sample_type = 'Micromolecule';
    sample.molecule = { id: 8, inchikey: 'ORIGINAL-KEY', cano_smiles: 'C.O' };
    sample.molfile = 'original molfile';
    instance.state.moleculeNameInputValue = 'Original molecule name';

    instance.handleSampleTypeChanged({ value: 'Mixture' });

    sinon.assert.calledOnceWithExactly(instance.createComponentsFromCurrentSample, sample);
    expect(instance.state.pendingTypeChange).toBe(null);
    expect(instance.state.moleculeNameInputValue).toBe('Original molecule name');
    expect(sample.molfile).toBe('original molfile');
  });

  it('clears the previous structure and display data when switching into MOF', () => {
    sample.sample_type = 'Micromolecule';
    sample.molecule = { id: 8, inchikey: 'OLD-KEY', cano_smiles: 'O' };
    sample.molecule_id = 8;
    sample.molfile = 'old molfile';
    sample.molecule_name = { label: 'Water', value: 9 };
    sample.showed_name = 'Water';
    sample.sample_svg_file = 'old.svg';

    selectAndConfirm('MOF');

    expect(sample.molecule).toBe(null);
    expect(sample.molecule_id).toBe(null);
    expect(sample.molfile).toBe('');
    expect(sample.molecule_name).toBe(null);
    expect(sample.showed_name).toBe('');
    expect(sample.sample_svg_file).toBe(null);
    expect(sample.isValid).toBe(false);
    sinon.assert.calledOnceWithExactly(onChange, sample);
  });

  it('uses the resolved MOF formula and mass after converting a decoupled sample', async () => {
    sample.sample_type = 'Micromolecule';
    sample.decoupled = true;
    sample.sum_formula = 'C8H18N2';
    sample.molecular_mass = 142.24;
    expect(sample.molecule_formula).toBe('C8H18N2');
    expect(sample.molecule_molecular_weight).toBe(142.24);

    selectAndConfirm('MOF');

    expect(sample.decoupled).toBe(false);
    expect(sample.sum_formula).toBe('');
    expect(sample.molecular_mass).toBe(0);
    expect(sample.isValid).toBe(false);

    sample.sample_details.mof = {
      mofid: 'CCO MOFid-v1.pcu.cat0', fragments: [{ smiles: 'CCO' }],
    };
    sinon.stub(MoleculesFetcher, 'fetchBySmi').resolves({
      id: 4, inchikey: 'ETHANOL-KEY', cano_smiles: 'CCO', molfile: 'new molfile',
      sum_formular: 'C2H6O', molecular_weight: 46.07,
    });
    await instance.attachMofMolecule(sample);

    expect(sample.isValid).toBe(true);
    expect(sample.molecule_formula).toBe('C2H6O');
    expect(sample.molecule_molecular_weight).toBe(46.07);
    expect(sample.serialize()).toMatchObject({
      decoupled: false, sum_formula: '', molecular_mass: 0, molecule_id: 4,
    });
  });

  ['Micromolecule', 'Mixture'].forEach((sampleType) => {
    it(`preserves the original MOF details when converting a copy to ${sampleType}`, () => {
      sample.sample_details.mof = {
        mofid: 'C MOFid-v1.pcu.cat0', mofkey: 'Cu.X.MOFkey-v1.pcu',
        fragments: [{ smiles: 'C', ratio: 1, comment: 'Original fragment' }],
        surface_coated: true, substrate: 'Glass',
      };
      const originalDetails = sample.sample_details;
      const originalSnapshot = JSON.parse(JSON.stringify(originalDetails));
      const copy = sample.buildCopy();
      instance.props = { ...instance.props, sample: copy };

      selectAndConfirm(sampleType);

      expect(sample.sample_type).toBe('MOF');
      expect(sample.sample_details).toBe(originalDetails);
      expect(sample.sample_details).toEqual(originalSnapshot);
      expect(sample.serialize().sample_details).toEqual(originalSnapshot);
      expect(copy.sample_type).toBe(sampleType);
      expect(copy.sample_details).not.toBe(originalDetails);
      expect(copy.sample_details).toEqual({ unrelated: 'retained' });
      expect(copy.serialize().sample_details).toEqual({ unrelated: 'retained' });
      sinon.assert.calledOnceWithExactly(onChange, copy);
    });

    it(`drops a pending CIF when changing to ${sampleType} without touching analyses`, () => {
      attachMofCif(sample, { name: 'pending.cif' });
      const analyses = JSON.parse(JSON.stringify(sample.analysesContainers()));

      selectAndConfirm(sampleType);

      expect(sample.sample_type).toBe(sampleType);
      expect(sample.sample_details).toEqual({ unrelated: 'retained' });
      expect(cifContainer()).toBe(undefined);
      expect(JSON.parse(JSON.stringify(sample.analysesContainers()))).toEqual(analyses);
      sinon.assert.calledOnceWithExactly(onChange, sample);
    });

    it(`marks the saved CIF for deletion when changing to ${sampleType}`, () => {
      attachMofCif(sample, { name: 'saved.cif' });
      const container = cifContainer();
      container.is_new = false;
      const saved = container.attachments[0];
      saved.is_new = false;
      saved.id = 7;
      selectAndConfirm(sampleType);

      expect(container.attachments).toEqual([saved]);
      expect(saved.serialize()).toMatchObject({ filename: 'saved.cif', is_deleted: true });
      expect(sample.serialize().sample_details).toEqual({ unrelated: 'retained' });
      sinon.assert.calledOnceWithExactly(onChange, sample);
    });
  });

  it('keeps MOF details and the CIF when the sample remains a MOF', () => {
    attachMofCif(sample, { name: 'current.cif' });
    const stored = JSON.parse(JSON.stringify(sample.serialize()));

    instance.handleSampleTypeChanged({ value: 'MOF' });

    expect(JSON.parse(JSON.stringify(sample.serialize()))).toEqual(stored);
    sinon.assert.calledOnceWithExactly(onChange, sample);
    expect(instance.state.pendingTypeChange).toBe(null);
  });

  it('dismisses the pending change when the original sample type is selected again', () => {
    const original = JSON.parse(JSON.stringify(sample.serializeMaterial()));
    instance.handleSampleTypeChanged({ value: 'Mixture' });

    instance.handleSampleTypeChanged({ value: 'MOF' });

    expect(instance.state.pendingTypeChange).toBe(null);
    expect(JSON.parse(JSON.stringify(sample.serializeMaterial()))).toEqual(original);
    expect(shallow(instance.sampleTypeInput()).find('Overlay').prop('show')).toBe(false);
  });

  it('discards a pending confirmation when the form changes to a different sample', async () => {
    instance.handleSampleTypeChanged({ value: 'Micromolecule' });
    const previousProps = instance.props;
    const nextSample = await SampleFactory.build('empty');
    nextSample.sample_type = 'Mixture';
    instance.props = { ...instance.props, sample: nextSample };
    instance.componentDidUpdate(previousProps);

    instance.confirmSampleTypeChange();

    expect(instance.state.pendingTypeChange).toBe(null);
    expect(sample.sample_type).toBe('MOF');
    expect(nextSample.sample_type).toBe('Mixture');
    sinon.assert.notCalled(onChange);
  });

  it('does not apply a confirmation after the sample becomes read-only', () => {
    instance.handleSampleTypeChanged({ value: 'Micromolecule' });
    sample.can_update = false;

    instance.confirmSampleTypeChange();

    expect(sample.sample_type).toBe('MOF');
    expect(sample.sample_details.mof.mofid).toBe('original identifier');
    sinon.assert.notCalled(onChange);
  });
});

describe('SampleForm MOF analysis', () => {
  let sample;
  let instance;
  let fetchMolecule;
  let notify;
  let loading;

  const deferred = () => {
    let resolve;
    const promise = new Promise((finish) => { resolve = finish; });
    return { promise, resolve };
  };

  beforeEach(async () => {
    sample = await SampleFactory.build('empty');
    sample.sample_type = 'MOF';
    sample.sample_details = { mof: { mofid: 'C MOFid-v1.pcu.cat0', fragments: [{ smiles: 'C', ratio: 1 }] } };
    instance = buildInstance(sample);
    sinon.stub(instance, 'setState').callsFake((patch, callback) => {
      instance.state = { ...instance.state, ...patch };
      callback?.();
    });
    notify = sinon.spy();
    instance.context = { notifications: { add: notify } };
    loading = sinon.spy(instance.props, 'setMoleculeLoading');
    fetchMolecule = sinon.stub(MoleculesFetcher, 'fetchBySmi');
  });

  afterEach(() => sinon.restore());

  it('blocks saving and clears a previous molecule until the new lookup succeeds', async () => {
    const lookup = deferred();
    fetchMolecule.returns(lookup.promise);
    sample.molecule = { id: 3, inchikey: 'OLD-KEY', cano_smiles: 'O' };
    sample.molfile = 'old molfile';
    sample.sample_svg_file = 'old.svg';
    const pending = instance.attachMofMolecule(sample);

    expect(sample.isValid).toBe(false);
    expect(sample.molecule).toBe(null);
    expect(sample.molfile).toBe('');
    expect(sample.sample_svg_file).toBe(null);
    sinon.assert.calledWithExactly(fetchMolecule, 'C', null, null, 'ketcher');
    sinon.assert.calledOnceWithExactly(loading, true);

    lookup.resolve({ id: 4, inchikey: 'NEW-KEY', cano_smiles: 'C', molfile: 'new molfile' });
    await pending;
    expect(sample.isValid).toBe(true);
    expect(sample.serialize().molecule_id).toBe(4);
    expect(sample.molfile).toBe('new molfile');
    expect(loading.lastCall.args).toEqual([false]);
    sinon.assert.notCalled(notify);
  });

  [
    {},
    { id: 4, inchikey: '', molfile: 'molfile' },
    { id: 4, inchikey: 'DUMMY', molfile: 'molfile' },
    { id: 4, inchikey: 'DECOUPLED', molfile: 'molfile' },
    { id: 4, inchikey: 'KEY' },
  ].forEach((response) => {
    it(`reports an unusable molecule response and keeps Save blocked: ${JSON.stringify(response)}`, async () => {
      fetchMolecule.resolves(response);
      await instance.attachMofMolecule(sample);
      expect(sample.isValid).toBe(false);
      expect(sample.molecule).toBe(null);
      expect(sample.serialize().molecule_id).toBeUndefined();
      sinon.assert.calledOnce(notify);
      expect(notify.firstCall.args[0].title).toBe('MOF molecule lookup failed');
      expect(loading.lastCall.args).toEqual([false]);
    });
  });

  it('shows a lookup error and releases the loading indicator while keeping Save blocked', async () => {
    fetchMolecule.rejects(new Error('Service unavailable'));
    await instance.attachMofMolecule(sample);
    expect(sample.isValid).toBe(false);
    expect(notify.firstCall.args[0].message).toContain('Service unavailable');
    expect(loading.lastCall.args).toEqual([false]);
  });

  it('reports missing fragment SMILES instead of keeping a previous molecule', async () => {
    sample.sample_details.mof.fragments = [];
    sample.molecule = { id: 3, inchikey: 'OLD-KEY' };
    sample.molfile = 'old molfile';
    await instance.attachMofMolecule(sample);
    expect(sample.isValid).toBe(false);
    expect(sample.molecule).toBe(null);
    expect(notify.firstCall.args[0].message).toContain('no building-block SMILES');
    sinon.assert.notCalled(fetchMolecule);
  });

  it('reuses an already resolved molecule for the same building blocks', async () => {
    sample.molecule = { id: 4, inchikey: 'KEY', cano_smiles: 'C' };
    sample.molfile = 'molfile';
    await instance.attachMofMolecule(sample);
    expect(sample.isValid).toBe(true);
    expect(sample.molecule.id).toBe(4);
    sinon.assert.notCalled(fetchMolecule);
    sinon.assert.notCalled(notify);
  });

  const editMetadata = () => {
    const { mof } = sample.sample_details;
    [
      { topology: 'fcu' },
      { cat: 'cat2' },
      { ccdc_no: '755080' },
      { defects: [{ description: 'Missing linker' }] },
      { fragments: mof.fragments.map((fragment) => ({ ...fragment, ratio: 2, comment: 'Edited' })) },
    ].forEach((patch) => instance.handleMofDetailsChanged({ ...sample.sample_details.mof, ...patch }));
  };

  it('preserves a reopened MOF molecule on its first metadata edits despite different canonical SMILES', () => {
    sample.sample_details.mof.fragments = [{ smiles: 'C(C)O', cano_smiles: 'CCO' }];
    sample.molecule = { id: 4, inchikey: 'ETHANOL-KEY', cano_smiles: 'CCO', molfile: 'saved molfile' };
    sample.molecule_id = 4;
    sample.molfile = 'saved molfile';
    const { molecule } = sample;
    const clear = sinon.spy(sample, 'clearMoleculeData');
    fetchMolecule.rejects(new Error('Service unavailable'));
    expect(instance.mofMoleculeLookup).toBeUndefined();
    expect(sample.isValid).toBe(true);

    editMetadata();

    sinon.assert.notCalled(fetchMolecule);
    sinon.assert.notCalled(clear);
    sinon.assert.notCalled(loading);
    sinon.assert.notCalled(notify);
    expect(sample.molecule).toBe(molecule);
    expect(sample.molfile).toBe('saved molfile');
    expect(sample.isValid).toBe(true);
    expect(sample.serialize()).toMatchObject({ molecule_id: 4, molfile: 'saved molfile' });
    expect(sample.serialize().sample_details.mof).toMatchObject({
      topology: 'fcu', cat: 'cat2', ccdc_no: '755080',
      defects: [{ description: 'Missing linker' }],
      fragments: [{ smiles: 'C(C)O', cano_smiles: 'CCO', ratio: 2, comment: 'Edited' }],
    });
  });

  it('looks up changed fragment SMILES and keeps Save blocked until the replacement resolves', async () => {
    sample.molecule = { id: 3, inchikey: 'METHANE-KEY', cano_smiles: 'C' };
    sample.molfile = 'saved molfile';
    const lookup = deferred();
    fetchMolecule.returns(lookup.promise);

    instance.handleMofDetailsChanged({ ...sample.sample_details.mof, fragments: [{ smiles: 'O' }] });

    sinon.assert.calledOnceWithExactly(fetchMolecule, 'O', null, null, 'ketcher');
    expect(sample.molecule).toBe(null);
    expect(sample.isValid).toBe(false);
    sinon.assert.calledOnceWithExactly(loading, true);
    lookup.resolve({ id: 4, inchikey: 'WATER-KEY', cano_smiles: 'O', molfile: 'replacement molfile' });
    await lookup.promise;

    expect(sample.isValid).toBe(true);
    expect(sample.molecule.id).toBe(4);
    expect(sample.molfile).toBe('replacement molfile');
    expect(loading.lastCall.args).toEqual([false]);
  });

  it('keeps one pending lookup and accepts its result after metadata edits', async () => {
    const lookup = deferred();
    fetchMolecule.returns(lookup.promise);
    const clear = sinon.spy(sample, 'clearMoleculeData');
    const pending = instance.attachMofMolecule(sample);
    editMetadata();

    sinon.assert.calledOnce(fetchMolecule);
    sinon.assert.calledOnce(clear);
    sinon.assert.calledOnceWithExactly(loading, true);
    lookup.resolve({ id: 4, inchikey: 'KEY', cano_smiles: 'C', molfile: 'molfile' });
    await pending;
    expect(sample.isValid).toBe(true);
    expect(loading.lastCall.args).toEqual([false]);
  });

  it('does not repeat a successful lookup when canonical SMILES differs from submitted input', async () => {
    sample.sample_details.mof.fragments = [{ smiles: 'C(C)O' }];
    fetchMolecule.resolves({ id: 4, inchikey: 'KEY', cano_smiles: 'CCO', molfile: 'molfile' });
    const clear = sinon.spy(sample, 'clearMoleculeData');
    await instance.attachMofMolecule(sample);
    const { molecule } = sample;
    editMetadata();

    sinon.assert.calledOnce(fetchMolecule);
    sinon.assert.calledOnce(clear);
    expect(sample.molecule).toBe(molecule);
    expect(sample.isValid).toBe(true);
    expect(loading.args).toEqual([[true], [false]]);
  });

  it('does not retry a failed lookup on metadata edits and recovers through the Retry button', async () => {
    fetchMolecule.onFirstCall().rejects(new Error('Service unavailable'));
    const lookup = deferred();
    fetchMolecule.onSecondCall().returns(lookup.promise);
    await instance.attachMofMolecule(sample);
    editMetadata();
    sinon.assert.calledOnce(fetchMolecule);
    sinon.assert.calledOnce(notify);
    expect(sample.isValid).toBe(false);

    const wrapper = shallow(instance.render());
    expect(wrapper.find('Alert').text()).toContain('Service unavailable');
    const retry = wrapper.find('Button').filterWhere((button) => button.text() === 'Retry molecule lookup');
    expect(retry.length).toBe(1);
    const pending = retry.prop('onClick')();
    retry.prop('onClick')(); // A second click must not duplicate the pending retry.
    sinon.assert.calledTwice(fetchMolecule);
    expect(instance.state.mofMoleculeError).toBe(null);
    lookup.resolve({ id: 4, inchikey: 'KEY', cano_smiles: 'C', molfile: 'molfile' });
    await pending;
    expect(sample.isValid).toBe(true);
    expect(shallow(instance.render()).find('Alert').length).toBe(0);
    wrapper.unmount();
  });

  it('does not retry missing fragment SMILES on metadata edits', async () => {
    sample.sample_details.mof.fragments = [];
    const clear = sinon.spy(sample, 'clearMoleculeData');
    await instance.attachMofMolecule(sample);
    editMetadata();
    sinon.assert.notCalled(fetchMolecule);
    sinon.assert.calledOnce(clear);
    sinon.assert.calledOnce(notify);
    expect(sample.isValid).toBe(false);
  });

  it('allows a new CIF analysis to look up the same input after a failed attempt', async () => {
    fetchMolecule.resolves({});
    await instance.attachMofMolecule(sample);
    sinon.stub(instance, 'resolveMofFragments');
    instance.handleMofResult({ result: { mofid: 'C MOFid-v1.pcu.cat0', smiles_nodes: 'C' } });
    await Promise.resolve();

    sinon.assert.calledTwice(fetchMolecule);
    sinon.assert.calledTwice(notify);
  });

  it('does not reuse another sample\'s failed lookup or show its Retry action', async () => {
    fetchMolecule.resolves({});
    await instance.attachMofMolecule(sample);
    const nextSample = await SampleFactory.build('empty');
    nextSample.sample_type = 'MOF';
    nextSample.sample_details = { mof: { ...sample.sample_details.mof } };
    instance.props = { ...instance.props, sample: nextSample };
    expect(shallow(instance.render()).find('Alert').length).toBe(0);
    instance.retryMofMolecule();
    sinon.assert.calledOnce(fetchMolecule);

    await instance.attachMofMolecule(nextSample);
    sinon.assert.calledTwice(fetchMolecule);
    expect(instance.state.mofMoleculeError.sample).toBe(nextSample);
  });

  it('does not offer or perform Retry for a read-only sample', async () => {
    fetchMolecule.resolves({});
    await instance.attachMofMolecule(sample);
    sample.can_update = false;
    const wrapper = shallow(instance.render());
    expect(wrapper.find('Alert').find('Button').length).toBe(0);
    instance.retryMofMolecule();
    sinon.assert.calledOnce(fetchMolecule);
    wrapper.unmount();
  });

  it('clears the lookup error and Retry action when removing the CIF or leaving MOF', async () => {
    fetchMolecule.resolves({});
    await instance.attachMofMolecule(sample);
    instance.handleMofResult({ result: null });
    expect(instance.state.mofMoleculeError).toBe(null);
    expect(shallow(instance.render()).find('Alert').length).toBe(0);

    sample.sample_details.mof = { mofid: 'N MOFid-v1.pcu.cat0', fragments: [{ smiles: 'N' }] };
    await instance.attachMofMolecule(sample);
    instance.handleSampleTypeChanged({ value: 'Micromolecule' });
    instance.confirmSampleTypeChange();
    expect(instance.state.mofMoleculeError).toBe(null);
    expect(shallow(instance.render()).find('Alert').length).toBe(0);
  });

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

  it('enriches metadata-edited fragments without overwriting their current user fields', async () => {
    const lookup = deferred();
    fetchMolecule.withArgs('C', null, null, 'ketcher').returns(lookup.promise);
    fetchMolecule.withArgs('O', null, null, 'ketcher').resolves({ id: 2, iupac_name: 'Water' });
    const otherFragment = { smiles: 'O', ratio: 2 };
    sample.sample_details.mof.fragments.push(otherFragment);
    const pending = instance.resolveMofFragments(sample);
    const edited = {
      smiles: 'C', type_function: 'custom role', ratio: 6, comment: 'Edited while loading', custom: 'Keep me',
    };
    instance.handleMofDetailsChanged({
      ...sample.sample_details.mof, substrate: 'Glass', fragments: [edited, otherFragment],
    });
    lookup.resolve({
      id: 1, iupac_name: 'Methane', inchikey: 'METHANE-KEY', inchistring: 'InChI=1S/CH4/h1H4',
      cano_smiles: 'C', sum_formular: 'CH4', molecule_svg_file: 'methane.svg',
    });
    await pending;

    expect(sample.sample_details.mof.substrate).toEqual('Glass');
    expect(sample.sample_details.mof.fragments[0]).toEqual({
      ...edited, molecule_id: 1, iupac: 'Methane', inchikey: 'METHANE-KEY',
      inchistring: 'InChI=1S/CH4/h1H4', cano_smiles: 'C', sum_formula: 'CH4', svg_file: 'methane.svg',
    });
    expect(sample.sample_details.mof.fragments[1].iupac).toEqual('Water');
    expect(edited.iupac).toBeUndefined();
    sinon.assert.calledTwice(fetchMolecule);
  });

  it('does not enrich a fragment whose SMILES changed while its lookup was pending', async () => {
    const lookup = deferred();
    fetchMolecule.returns(lookup.promise);
    const pending = instance.resolveMofFragments(sample);
    const changed = { smiles: 'N', type_function: 'linker', ratio: 3, comment: 'New structure' };
    sample.sample_details.mof = { ...sample.sample_details.mof, fragments: [changed] };

    lookup.resolve({ id: 1, iupac_name: 'Methane', inchikey: 'METHANE-KEY' });
    await pending;

    expect(sample.sample_details.mof.fragments[0]).toBe(changed);
    expect(sample.sample_details.mof.fragments[0].iupac).toBeUndefined();
  });

  it('keeps edited metadata and existing identifiers when fragment enrichment fails', async () => {
    const lookup = deferred();
    fetchMolecule.returns(lookup.promise);
    sample.sample_details.mof.fragments[0].iupac = 'Saved identifier';
    const pending = instance.resolveMofFragments(sample);
    const edited = { ...sample.sample_details.mof.fragments[0], ratio: 6, comment: 'Keep this edit' };
    instance.handleMofDetailsChanged({ ...sample.sample_details.mof, fragments: [edited] });

    lookup.resolve({});
    await pending;

    expect(sample.sample_details.mof.fragments[0]).toEqual(edited);
    sinon.assert.calledOnce(fetchMolecule);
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
    const pending = instance.attachMofMolecule(sample);
    instance.handleMofResult({ result: null });
    lookup.resolve({ id: 1, molfile: 'old molfile' });
    await pending;
    expect(sample.molecule).toBe(null);
    expect(sample.isValid).toBe(false);
    expect(loading.lastCall.args).toEqual([false]);
    sinon.assert.notCalled(notify);
  });

  it('keeps the newest attached molecule when requests finish out of order', async () => {
    const oldLookup = deferred();
    const newLookup = deferred();
    fetchMolecule.onFirstCall().returns(oldLookup.promise);
    fetchMolecule.onSecondCall().returns(newLookup.promise);
    const first = instance.attachMofMolecule(sample);
    sample.sample_details.mof = { mofid: 'N MOFid-v1.pcu.cat0', fragments: [{ smiles: 'N' }] };
    const second = instance.attachMofMolecule(sample);
    newLookup.resolve({ id: 2, inchikey: 'NEW-KEY', molfile: 'new molfile' });
    await second;
    oldLookup.resolve({ id: 1, molfile: 'old molfile' });
    await first;
    expect(sample.molecule_id).toEqual(2);
    expect(sample.molfile).toEqual('new molfile');
    expect(sample.isValid).toBe(true);
    sinon.assert.notCalled(notify);
  });

  it('does not let a stale failure clear the loading indicator of the newer lookup', async () => {
    const oldLookup = deferred();
    const newLookup = deferred();
    fetchMolecule.onFirstCall().returns(oldLookup.promise);
    fetchMolecule.onSecondCall().returns(newLookup.promise);
    const first = instance.attachMofMolecule(sample);
    sample.sample_details.mof.fragments = [{ smiles: 'N' }];
    const second = instance.attachMofMolecule(sample);
    oldLookup.resolve({});
    await first;
    sinon.assert.notCalled(notify);
    expect(loading.args).toEqual([[true], [true]]);
    newLookup.resolve({ id: 2, inchikey: 'NEW-KEY', molfile: 'molfile' });
    await second;
    expect(loading.lastCall.args).toEqual([false]);
  });

  it('ignores a pending molecule result after leaving MOF and releases loading immediately', async () => {
    const lookup = deferred();
    fetchMolecule.returns(lookup.promise);
    const pending = instance.attachMofMolecule(sample);
    instance.handleSampleTypeChanged({ value: 'Micromolecule' });
    instance.confirmSampleTypeChange();
    expect(loading.lastCall.args).toEqual([false]);
    lookup.resolve({ id: 4, inchikey: 'KEY', molfile: 'old molfile' });
    await pending;
    expect(sample.molecule).toBe(null);
    sinon.assert.notCalled(notify);
  });

  it('ignores a pending molecule result after unmounting and releases loading', async () => {
    const lookup = deferred();
    fetchMolecule.returns(lookup.promise);
    const pending = instance.attachMofMolecule(sample);
    instance.componentWillUnmount();
    expect(loading.lastCall.args).toEqual([false]);
    lookup.resolve({});
    await pending;
    expect(sample.molecule).toBe(null);
    sinon.assert.notCalled(notify);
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

describe('SampleForm hierarchical composition table', () => {
  let sample;
  let wrapper;
  let changed;

  // The table is handed to HierarchicalMaterialSection as an element prop.
  const tableRows = () => wrapper.find('HierarchicalMaterialSection').prop('compositionTable').props.components;
  const names = (rows) => rows.map((row) => row.name);

  beforeEach(async () => {
    sample = await SampleFactory.build('empty');
    sample.sample_type = 'HierarchicalMaterial';
    sample.can_update = true;
    sample.components = [
      { name: 'Silica', source: 'label-1', molar_mass: 60 },
      { name: 'Titania', source: 'label-2', molar_mass: 80 },
    ];
    changed = sinon.spy();
    wrapper = shallow(<SampleForm
      sample={sample}
      handleSampleChanged={changed}
      showStructureEditor={() => {}}
      customizableField={() => {}}
      decoupleMolecule={() => {}}
    />);
  });

  afterEach(() => wrapper.unmount());

  // The structure-editor save assigns a new components array to the same sample object.
  const relabelInKetcher = () => {
    sample.components = [
      { name: 'Alumina', source: 'label-1', molar_mass: 60 },
      { name: 'Zirconia', source: 'label-2', molar_mass: 80 },
    ];
    wrapper.setProps({ sample });
  };

  it('shows the relabelled components after a Ketcher save with the same number of rows', () => {
    expect(names(tableRows())).toEqual(['Silica', 'Titania']);

    relabelInKetcher();

    expect(names(tableRows())).toEqual(['Alumina', 'Zirconia']);
  });

  it('saves the relabelled components when a cell is edited afterwards', () => {
    relabelInKetcher();

    wrapper.instance().handleComponentFieldChanged(0, 'molar_mass', 102);

    expect(names(sample.components)).toEqual(['Alumina', 'Zirconia']);
    expect(sample.components[0].molar_mass).toBe(102);
    sinon.assert.calledWith(changed, sample);
  });

  it('keeps the edited value when the form re-renders after a cell edit', () => {
    wrapper.instance().handleComponentFieldChanged(1, 'molar_mass', 79.9);
    wrapper.setProps({ sample });

    expect(tableRows()[1].molar_mass).toBe(79.9);
  });
});

describe('SampleForm switching to hierarchical material', () => {
  const draft = (key, text) => JSON.stringify({ blocks: [{ key, text }], entityMap: {} });
  const molfile = `\n  Ketcher\n\n  0  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n> <TextNode>\n0#k1#t_70_0#${draft('k1', 'SiO2')}\n> </TextNode>\n$$$$\n`;
  let sample;
  let changed;
  let wrapper;
  let releaseShapes;

  beforeEach(async () => {
    sample = await SampleFactory.build('empty');
    sample.can_update = true;
    sample.molfile = molfile;
    sample.components = [];
    changed = sinon.spy();
    // The rows' category needs the shapes file; hold that fetch until the test releases it.
    sinon.stub(global, 'fetch').callsFake(() => new Promise((resolve) => {
      releaseShapes = () => resolve({ ok: true, json: async () => ({}) });
    }));
    wrapper = shallow(<SampleForm
      sample={sample}
      handleSampleChanged={changed}
      showStructureEditor={() => {}}
      customizableField={() => {}}
      decoupleMolecule={() => {}}
      setMoleculeLoading={() => {}}
    />);
    wrapper.instance().context = { notifications: { add: () => {} } };
  });

  afterEach(() => {
    sinon.restore();
    wrapper.unmount();
  });

  it('reports the type change at once, before the rows are derived', () => {
    wrapper.instance().applySampleTypeChange({ label: 'Hierarchical material', value: 'HierarchicalMaterial' });
    expect(changed.called).toBe(true);
    expect(sample.sample_type).toBe('HierarchicalMaterial');
  });

  it('adds the derived rows with their template once they are ready', async () => {
    const switching = wrapper.instance().applySampleTypeChange({ value: 'HierarchicalMaterial' });
    releaseShapes();
    await switching;
    expect(sample.components.map((c) => [c.source, c.template_id])).toEqual([['SiO2', 70]]);
  });

  it('drops the derived rows when the sample is no longer a hierarchical material by then', async () => {
    const switching = wrapper.instance().applySampleTypeChange({ value: 'HierarchicalMaterial' });
    await wrapper.instance().applySampleTypeChange({ value: 'Micromolecule' });
    releaseShapes();
    await switching;
    expect(sample.components).toEqual([]);
  });

  it('drops the hierarchical rows when the sample becomes a mixture', async () => {
    sample.sample_type = 'HierarchicalMaterial';
    sample.components = [{ name: 'HierarchicalMaterial', source: 'SiO2', molecule_id: null }];
    await wrapper.instance().applySampleTypeChange({ value: 'Mixture' });
    expect(sample.components.filter((c) => c.name === 'HierarchicalMaterial')).toEqual([]);
  });

  // Splitting a structure with beads into mixture molecules replaces its molfile, which loses the
  // beads and their labels.
  it('keeps the bead structure when the sample becomes a mixture', async () => {
    sample.sample_type = 'HierarchicalMaterial';
    sample.molecule = { id: 1, is_partial: true };
    const split = sinon.stub(sample, 'createComponentsFromCurrentSample').resolves(true);
    await wrapper.instance().applySampleTypeChange({ value: 'Mixture' });
    expect(split.called).toBe(false);
    expect(sample.molfile).toBe(molfile);
  });

  it('still splits an ordinary structure into components when the sample becomes a mixture', async () => {
    sample.molfile = '\n  RDKit\n\n  0  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n';
    sample.molecule = { id: 1, is_partial: false };
    const split = sinon.stub(sample, 'createComponentsFromCurrentSample').resolves(true);
    await wrapper.instance().applySampleTypeChange({ value: 'Mixture' });
    expect(split.called).toBe(true);
  });

  it('replaces the mixture components with derived rows when the sample becomes hierarchical', async () => {
    sample.sample_type = 'Mixture';
    sample.components = [{ name: 'Benzene', molecule_id: 1 }];
    const switching = wrapper.instance().applySampleTypeChange({ value: 'HierarchicalMaterial' });
    releaseShapes();
    await switching;
    expect(sample.components.map((c) => [c.source, c.template_id])).toEqual([['SiO2', 70]]);
  });
});

describe('SampleForm component rows', () => {
  let sample;
  let wrapper;

  beforeEach(async () => {
    sample = await SampleFactory.build('empty');
    sample.can_update = true;
    sample.components = [{ name: 'Benzene', molecule_id: 1 }];
    wrapper = shallow(<SampleForm
      sample={sample}
      handleSampleChanged={() => {}}
      showStructureEditor={() => {}}
      customizableField={() => {}}
      decoupleMolecule={() => {}}
      setMoleculeLoading={() => {}}
    />);
  });

  afterEach(() => {
    sinon.restore();
    wrapper.unmount();
  });

  // The mixture components view re-wraps the same components in a new array on every render;
  // rebuilding the rows for that would re-render it, and so on without end.
  it('does not rebuild the rows when only the array holding the same components is new', () => {
    const setState = sinon.spy(wrapper.instance(), 'setState');
    sample.components = [...sample.components];
    wrapper.instance().componentDidUpdate(wrapper.instance().props);
    expect(setState.getCalls().some((c) => 'components' in (c.args[0] || {}))).toBe(false);
  });

  it('rebuilds the rows when a component was added or replaced', () => {
    const setState = sinon.spy(wrapper.instance(), 'setState');
    sample.components = [...sample.components, { name: 'Toluene', molecule_id: 2 }];
    wrapper.instance().componentDidUpdate(wrapper.instance().props);
    expect(setState.getCalls().some((c) => 'components' in (c.args[0] || {}))).toBe(true);
  });
});

describe('SampleForm hierarchical material property changes', () => {
  it('applies a reported change to the sample and passes the sample on', async () => {
    const sample = await SampleFactory.build('empty');
    sample.sample_type = 'HierarchicalMaterial';
    sample.xref = { color: 'Blue' };
    const changed = sinon.spy();
    const wrapper = shallow(<SampleForm
      sample={sample}
      handleSampleChanged={changed}
      showStructureEditor={() => {}}
      customizableField={() => {}}
      decoupleMolecule={() => {}}
    />);
    wrapper.instance().handleHierarchicalPropertiesChanged({
      height: 3, xref: { color: 'Blue', physical_state: 'solid' },
    });
    expect(sample.height).toEqual(3);
    expect(sample.xref).toEqual({ color: 'Blue', physical_state: 'solid' });
    expect(changed.calledOnceWith(sample)).toBe(true);
    wrapper.unmount();
  });

  // The edit check ignores numbers and blanks, so clearing a number would not count as a change.
  it('marks the sample for saving when a property is cleared', async () => {
    const sample = await SampleFactory.build('empty');
    sample.sample_type = 'HierarchicalMaterial';
    sample.height = 3;
    sample.isNew = false;
    sample.updateChecksum();
    expect(sample.isPendingToSave).toBe(false);
    const wrapper = shallow(<SampleForm
      sample={sample}
      handleSampleChanged={() => {}}
      showStructureEditor={() => {}}
      customizableField={() => {}}
      decoupleMolecule={() => {}}
    />);
    wrapper.instance().handleHierarchicalPropertiesChanged({ height: '' });
    expect(sample.isPendingToSave).toBe(true);
    wrapper.unmount();
  });
});
