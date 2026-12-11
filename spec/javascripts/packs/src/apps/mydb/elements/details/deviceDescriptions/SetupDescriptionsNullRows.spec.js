import expect from 'expect';
import { describe, it } from 'mocha';
// RootStore before the component, see ElementCollectionLabels.spec.js.
// eslint-disable-next-line no-unused-vars
import { StoreContext } from 'src/stores/mobx/RootStore';
import { DeviceDescriptionsStore } from 'src/stores/mobx/DeviceDescriptionsStore';
import { componentInput } from 'src/apps/mydb/elements/details/deviceDescriptions/FormFields';

// PUT /device_descriptions takes setup_descriptions as any Hash, so a list of components can hold null.
describe('device description setup components with null entries', () => {
  const rowFields = [{ key: 'name', label: 'Name' }];

  [[null], [null, { device_description_id: 2, name: 'pump' }], ['pump']].forEach((rows) => {
    it(`shows the setup components ${JSON.stringify(rows)}`, () => {
      const store = DeviceDescriptionsStore.create({});
      const element = { id: 3, setup_descriptions: { setup: rows } };

      expect(() => componentInput(element, store, 'Setup', 'setup_descriptions', 'setup', rowFields, ''))
        .not.toThrow();
    });
  });
});
