import React from 'react';
import expect from 'expect';
import { describe, it } from 'mocha';
import Enzyme, { mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
// RootStore before the component, see ElementCollectionLabels.spec.js.
import { StoreContext } from 'src/stores/mobx/RootStore';
import DeviceMetadataTab from 'src/apps/admin/devices/DeviceMetadataTab';

Enzyme.configure({ adapter: new Adapter() });

// POST /admin/device_metadata takes dates without a type and stores them as sent.
describe('DeviceMetadataTab with dates of another shape', () => {
  const mountTab = (dates) => mount(
    <StoreContext.Provider
      value={{
        devices: { device: { id: 1 } },
        deviceMetadata: {
          device_metadata: { device_id: 1, data_cite_state: 'draft', dates },
          changeDeviceMetadata: () => {},
        },
      }}
    >
      <DeviceMetadataTab />
    </StoreContext.Provider>
  );

  ['2020-01-01', { date: '2020-01-01' }, [null], ['2020-01-01']].forEach((dates) => {
    it(`shows the metadata of a device whose dates are ${JSON.stringify(dates)}`, () => {
      const wrapper = mountTab(dates);

      expect(wrapper.find('input[placeholder="Date e.g. \'2020-01-01\'"]').length).toBeLessThan(2);
      wrapper.unmount();
    });
  });

  it('shows the dates of a device', () => {
    const wrapper = mountTab([{ date: '2020-01-01', dateType: 'Created' }]);

    expect(wrapper.find('input[placeholder="Date e.g. \'2020-01-01\'"]').prop('value')).toBe('2020-01-01');
    wrapper.unmount();
  });
});
