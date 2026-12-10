import React from 'react';
import expect from 'expect';
import { describe, it } from 'mocha';
import Enzyme, { mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
// RootStore before the component, see ElementCollectionLabels.spec.js.
import { StoreContext } from 'src/stores/mobx/RootStore';
import { DeviceDescriptionsStore } from 'src/stores/mobx/DeviceDescriptionsStore';
import OntologiesList from 'src/apps/mydb/elements/details/deviceDescriptions/OntologiesList';

Enzyme.configure({ adapter: new Adapter() });

const mountList = (element) => {
  const store = DeviceDescriptionsStore.create({});
  return mount(
    <StoreContext.Provider value={{ userStore: { segmentKlasses: [] } }}>
      <OntologiesList store={store} element={element} />
    </StoreContext.Provider>
  );
};

describe('OntologiesList', () => {
  // A device description created through the API or by an agent without ontologies has null in this column.
  it('renders a device description whose ontologies are null', () => {
    const wrapper = mountList({ id: 3, name: 'NMR 400', ontologies: null, segments: [] });

    expect(wrapper.text()).toContain('Add ontology');
    expect(wrapper.find('li')).toHaveLength(0);
    wrapper.unmount();
  });

  it('lists the ontologies of a device description', () => {
    const ontology = { data: { short_form: 'CHMO_1', label: 'spectrometer' }, index: 0, segments: [] };
    const wrapper = mountList({ id: 3, name: 'NMR 400', ontologies: [ontology], segments: [] });

    expect(wrapper.find('h4').text()).toBe('spectrometer');
    wrapper.unmount();
  });
});
