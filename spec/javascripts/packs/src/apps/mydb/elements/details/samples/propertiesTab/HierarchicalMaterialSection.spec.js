import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { Form } from 'react-bootstrap';
import HierarchicalMaterialSection from 'src/apps/mydb/elements/details/samples/propertiesTab/HierarchicalMaterialSection';

configure({ adapter: new Adapter() });

const deepFreeze = (object) => {
  Object.values(object).forEach((value) => {
    if (value && typeof value === 'object') deepFreeze(value);
  });
  return Object.freeze(object);
};

describe('HierarchicalMaterialSection', () => {
  let changed;
  let sample;

  const render = () => shallow(
    <HierarchicalMaterialSection
      sample={sample}
      onPropertiesChanged={changed}
      moleculeInput={<span />}
      infoButton={<span />}
      sampleAmount={<span />}
      compositionTable={<span />}
    />
  );
  const propertyInput = (wrapper) => wrapper.find('HierarchicalPropertyInput').first();

  beforeEach(() => {
    changed = sinon.spy();
    // A frozen sample makes any write into the prop throw.
    sample = deepFreeze({
      can_update: true,
      height: 2,
      xref: { color: 'Blue' },
      sample_details: { selected_properties: ['height'], height_unit: 'mm' },
    });
  });

  it('reports a field value without writing into the sample', () => {
    propertyInput(render()).prop('onFieldChange')('height', 3);
    expect(changed.calledOnceWith({ height: 3 })).toBe(true);
  });

  it('adds the default unit when a value is entered for a field that has none yet', () => {
    sample = deepFreeze({ can_update: true, sample_details: { selected_properties: ['height'] } });
    propertyInput(render()).prop('onFieldChange')('height', 3);
    const [changes] = changed.firstCall.args;
    expect(changes.height).toEqual(3);
    expect(changes.sample_details.selected_properties).toEqual(['height']);
    expect(changes.sample_details.height_unit).toBeTruthy();
  });

  it('converts the value when the unit changes', () => {
    propertyInput(render()).prop('onUnitChange')('height', 'cm');
    const [changes] = changed.firstCall.args;
    expect(changes.height).toBeCloseTo(0.2);
    expect(changes.sample_details).toMatchObject({ height: changes.height, height_unit: 'cm' });
  });

  // A sample imported without a unit shows the field's first unit (µm), so that is the unit to
  // convert from.
  it('converts from the displayed default unit when no unit is stored', () => {
    sample = deepFreeze({ can_update: true, height: 2000, sample_details: { selected_properties: ['height'] } });
    propertyInput(render()).prop('onUnitChange')('height', 'mm');
    const [changes] = changed.firstCall.args;
    expect(changes.height).toBeCloseTo(2);
    expect(changes.sample_details.height_unit).toEqual('mm');
  });

  it('keeps a range as typed when the unit changes', () => {
    sample = deepFreeze({
      can_update: true,
      sieve_fraction: '100-200',
      sample_details: { selected_properties: ['sieve_fraction'], sieve_fraction_unit: 'µm' },
    });
    propertyInput(render()).prop('onUnitChange')('sieve_fraction', 'mm');
    const [changes] = changed.firstCall.args;
    expect(changes).not.toHaveProperty('sieve_fraction');
    expect(changes.sample_details.sieve_fraction_unit).toEqual('mm');
  });

  it('reports the chosen properties', () => {
    render().find('[name="hierarchicalProperties"]').prop('onChange')([{ value: 'height' }, { value: 'shape' }]);
    const [changes] = changed.firstCall.args;
    expect(changes.sample_details.selected_properties).toEqual(['height', 'shape']);
    expect(changes.sample_details.height_unit).toEqual('mm');
  });

  it('reports the physical state in xref and keeps the other xref values', () => {
    render().find('[controlId="hierarchicalStateSelect"]').find(Form.Select).prop('onChange')({ target: { value: 'solid' } });
    expect(changed.calledOnceWith({ xref: { color: 'Blue', physical_state: 'solid' } })).toBe(true);
  });
});
