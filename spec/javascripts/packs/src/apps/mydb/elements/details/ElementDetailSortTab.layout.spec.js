/* global describe, it, afterEach */
import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { configure, mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';

import ElementDetailSortTab from 'src/apps/mydb/elements/details/ElementDetailSortTab';
import UIStore from 'src/stores/alt/stores/UIStore';
import { StoreContext } from 'src/stores/mobx/RootStore';

configure({ adapter: new Adapter() });

// PUT /api/v1/collections/:id takes tabs_segment as any Hash, and PUT /api/v1/profiles stores the layout_detail_*
// keys it does not declare (SBMM samples, cell lines, generic elements) as sent, so the tab layout of an element
// type can be stored as another value than a { tab: order } object.
describe('ElementDetailSortTab with a tab layout that is not an object', () => {
  afterEach(() => sinon.restore());

  const tabsOf = ({ type = 'sample', tabsSegment = {}, profileLayout }) => {
    sinon.stub(UIStore, 'getState').returns({ currentCollection: { id: 3, label: 'C', tabs_segment: tabsSegment } });
    const stores = {
      collections: { own_collection_tree: { id: 0, children: [] }, shared_with_me_collection_tree: { id: -1, children: [] }, isOwnCollection: () => true },
      userStore: { profile: { data: { [`layout_detail_${type}`]: profileLayout } } },
    };
    const onTabPositionChanged = sinon.spy();
    mount(
      <StoreContext.Provider value={stores}>
        <ElementDetailSortTab
          type={type}
          availableTabs={['properties', 'analyses', 'references']}
          onTabPositionChanged={onTabPositionChanged}
        />
      </StoreContext.Provider>
    ).unmount();
    return onTabPositionChanged.lastCall.args[0].toArray();
  };

  it('shows the default tabs for a collection layout stored as a string', () => {
    expect(tabsOf({ tabsSegment: { sample: 'properties' } })).toEqual(['properties', 'analyses']);
  });

  it('shows the default tabs for a profile layout stored as a number', () => {
    expect(tabsOf({ type: 'sequence_based_macromolecule_sample', profileLayout: 2 })).toEqual(['properties', 'analyses']);
  });

  it('keeps the order of a layout object', () => {
    expect(tabsOf({ profileLayout: { analyses: 1, references: 2, properties: -1 } })).toEqual(['analyses', 'references']);
  });
});
