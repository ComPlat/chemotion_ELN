/* global describe, it, beforeEach, afterEach */
import React from 'react';
import expect from 'expect';
import { configure, mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { protect, unprotect } from 'mobx-state-tree';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';

import { StoreContext, rootStore } from 'src/stores/mobx/RootStore';
import DeviceDescriptionList from 'src/apps/mydb/elements/list/deviceDescriptions/DeviceDescriptionList';
import DeviceDescription from 'src/models/DeviceDescription';

configure({ adapter: new Adapter() });

// POST /api/v1/device_descriptions takes every descriptive field as optional, so a device description made through
// the API (or by an agent) has them NULL; ontologies are stored as sent, and their data is optional.
describe('device description list with incomplete records', () => {
  beforeEach(() => {
    unprotect(rootStore);
    rootStore.userStore.currentUser = { id: 1, name: 'Test User', matrix: 0 };
  });
  afterEach(() => {
    rootStore.userStore.currentUser = null;
    protect(rootStore);
  });

  const deviceDescription = (attrs) => new DeviceDescription({
    id: 1, type: 'device_description', name: 'D', short_label: 'U-DD1', ancestor_ids: [], ...attrs,
  });
  const renderList = (groupedBy, element) => {
    rootStore.deviceDescriptions.setListGroupedBy(groupedBy);
    return mount(
      <DndProvider backend={HTML5Backend}>
        <StoreContext.Provider value={rootStore}>
          <DeviceDescriptionList elements={[element]} />
        </StoreContext.Provider>
      </DndProvider>
    );
  };

  it('groups a device description without serial number by serial number', () => {
    const list = renderList('serial_number', deviceDescription({ serial_number: null }));
    expect(list.text()).toContain('[missing serial no]');
  });

  it('groups a device description by an ontology without data', () => {
    const element = deviceDescription({ ontologies: [null, { paths: [] }, { data: { label: 'balance' } }] });
    expect(renderList('ontology', element).text()).toContain('balance');
    expect(renderList('ontology_combined', element).text()).toContain('balance');
  });
});
