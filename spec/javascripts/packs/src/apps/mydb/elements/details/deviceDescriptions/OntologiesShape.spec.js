import React from 'react';
import expect from 'expect';
import { describe, it } from 'mocha';
import Enzyme, { mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
// RootStore before the component, see ElementCollectionLabels.spec.js.
import { StoreContext } from 'src/stores/mobx/RootStore';
import { DeviceDescriptionsStore } from 'src/stores/mobx/DeviceDescriptionsStore';
import OntologiesList from 'src/apps/mydb/elements/details/deviceDescriptions/OntologiesList';
import OntologySegmentsList from 'src/apps/mydb/elements/details/deviceDescriptions/OntologySegmentsList';
import { componentInput } from 'src/apps/mydb/elements/details/deviceDescriptions/FormFields';
import { listedOntologies } from 'src/models/DeviceDescription';

Enzyme.configure({ adapter: new Adapter() });

// PUT /device_descriptions takes ontologies[].data and paths as optional and setup_descriptions as any JSON, and
// an admin can delete the segment klass an ontology's form points to.
describe('device description ontologies of another shape', () => {
  const mountIn = (node) => mount(
    <StoreContext.Provider value={{ userStore: { segmentKlasses: [] } }}>{node}</StoreContext.Provider>
  );

  it('gives an ontology without data or paths empty ones, for the order mode too', () => {
    expect(listedOntologies({ ontologies: [{ index: 0 }, null] })).toEqual([{ index: 0, data: {}, paths: [] }]);
  });

  [0].forEach(() => {
    it('lists an ontology without data or paths', () => {
      const store = DeviceDescriptionsStore.create({});
      const element = {
        id: 3, name: 'NMR', type: 'device_description', segments: [],
        ontologies: [{ index: 0, segments: [] }, { data: { short_form: 'CHMO_1', label: 'spectrometer' }, index: 1 }],
      };
      const wrapper = () => mountIn(<OntologiesList store={store} element={element} />);
      expect(wrapper).not.toThrow();
      expect(wrapper().text()).toContain('spectrometer');
    });
  });

  it('shows the forms of an ontology whose segment klass is gone', () => {
    const store = DeviceDescriptionsStore.create({});
    const element = {
      id: 3, name: 'NMR', type: 'device_description', segments: [],
      ontologies: [{ data: { label: 'spectrometer' }, index: 0, segments: [{ segment_klass_id: 99, show: true }] }],
    };
    expect(() => mountIn(<OntologySegmentsList store={store} element={element} isSelection />)).not.toThrow();
  });

  it('shows setup components that are not a list', () => {
    const store = DeviceDescriptionsStore.create({});
    const element = { id: 3, setup_descriptions: { setup: { device_description_id: 1 } } };
    expect(() => componentInput(element, store, 'Setup', 'setup_descriptions', 'setup', [], '')).not.toThrow();
  });
});
