import React from 'react';
import expect from 'expect';
import { describe, it } from 'mocha';
import Enzyme, { mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
// RootStore before the components, see ElementCollectionLabels.spec.js.
import 'src/stores/mobx/RootStore';
import { DeviceDescriptionsStore } from 'src/stores/mobx/DeviceDescriptionsStore';
import {
  dateTimePickerInput, mulipleRowInput
} from 'src/apps/mydb/elements/details/deviceDescriptions/FormFields';

Enzyme.configure({ adapter: new Adapter() });

const rowFields = [
  { value: 'date', label: 'Date', type: 'date' },
  { value: 'time', label: 'Time', type: 'time' },
];
const inputValues = (wrapper) => wrapper.find('input').map((input) => input.prop('value'));

// Dates in the maintenance rows are kept in jsonb as the API sent them; one the date picker cannot parse is shown
// empty instead of throwing on render.
describe('device description date fields', () => {
  it('shows a maintenance row with dates it cannot parse as empty', () => {
    const store = DeviceDescriptionsStore.create({});
    const element = { type: 'device_description', planned_maintenance: [{ date: 'next week', time: 'soon' }] };

    const wrapper = mount(<div>{mulipleRowInput(element, store, 'Planned', 'planned_maintenance', rowFields, '')}</div>);

    expect(inputValues(wrapper)).toEqual(['', '']);
    wrapper.unmount();
  });

  it('shows a maintenance row with a date as before', () => {
    const store = DeviceDescriptionsStore.create({});
    const element = { type: 'device_description', planned_maintenance: [{ date: '2026-12-01' }] };

    const wrapper = mount(<div>{mulipleRowInput(element, store, 'Planned', 'planned_maintenance', rowFields, '')}</div>);

    expect(inputValues(wrapper)[0]).toEqual('01-12-26');
    wrapper.unmount();
  });

  it('shows a date and time it cannot parse as empty', () => {
    const store = DeviceDescriptionsStore.create({});
    const element = { type: 'device_description', version_installation_start_date: 'unknown' };

    const wrapper = mount(<div>{dateTimePickerInput(element, store, 'version_installation_start_date', 'Start', '')}</div>);

    expect(inputValues(wrapper)).toEqual(['']);
    wrapper.unmount();
  });
});
