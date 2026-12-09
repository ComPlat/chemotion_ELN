import React from 'react';
import { configure, mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import expect from 'expect';
import sinon from 'sinon';
import { act } from 'react-dom/test-utils';
import TreeSelect from 'antd/lib/tree-select';
// Load RootStore first to avoid the existing circular model imports through UIStore.
import { StoreContext } from 'src/stores/mobx/RootStore';
import DetailSearch from 'src/components/searchModal/forms/DetailSearch';
import UserStore from 'src/stores/alt/stores/UserStore';
import UIStore from 'src/stores/alt/stores/UIStore';

configure({ adapter: new Adapter() });

describe('DetailSearch ontology selections', () => {
  const canonicalValue = 'BAO:0000001 | bioassay';
  const treeValue = `${canonicalValue} $550e8400-e29b-41d4-a716-446655440000`;
  let search;
  let wrapper;
  let browserGlobals;

  before(() => {
    // The shared jsdom setup does not expose these constructors required by Ant Design.
    browserGlobals = { SVGElement: global.SVGElement, ShadowRoot: global.ShadowRoot };
    Object.keys(browserGlobals).forEach((name) => { global[name] = window[name]; });
  });

  after(() => {
    Object.entries(browserGlobals).forEach(([name, value]) => {
      if (value === undefined) delete global[name];
      else global[name] = value;
    });
  });

  beforeEach(() => {
    search = {
      searchElement: { table: 'samples', element_table: 'samples', element_id: 0 },
      detailSearchValues: [{ kind_analyses: { value: canonicalValue, match: 'ILIKE', sub_values: [], unit: '' } }],
      activeTabKey: 0,
      addDetailSearchValue: sinon.spy(),
      removeDetailSearchValue: sinon.spy(),
    };
    sinon.stub(UserStore, 'getState').returns({
      chmos: [],
      bao: [{ title: 'bioassay', value: treeValue }],
      rxnos: [],
      profile: { data: { layout_detail_sample: { analyses: 1 } } },
    });
    sinon.stub(UIStore, 'getState').returns({ currentCollection: {} });
    wrapper = mount(
      <StoreContext.Provider value={{ search }}>
        <DetailSearch />
      </StoreContext.Provider>
    );
  });

  afterEach(() => {
    if (wrapper) wrapper.unmount();
    sinon.restore();
  });

  it('matches a restored canonical search value to its UUID-suffixed tree node', () => {
    expect(wrapper.find(TreeSelect).prop('value')).toBe(treeValue);
    expect(wrapper.find('.ant-select-selection-item').text()).toBe('bioassay');
    expect(search.detailSearchValues[0].kind_analyses.value).toBe(canonicalValue);
  });

  it('reuses tree data when the search rerenders with the same ontology sources', () => {
    const treeData = wrapper.find(TreeSelect).prop('treeData');

    wrapper.setProps({ value: { search } });

    expect(wrapper.find(TreeSelect).prop('treeData')).toBe(treeData);
  });

  it('highlights the restored term when the dropdown is opened', async () => {
    await act(async () => {
      wrapper.find('.ant-select-selector').simulate('mouseDown', { button: 0 });
      await new Promise((resolve) => { setTimeout(resolve, 0); });
    });

    expect(document.querySelector('.ant-select-tree-node-selected')?.textContent).toBe('bioassay');
  });

  it('stores the canonical value when selecting a UUID-suffixed node', () => {
    wrapper.find(TreeSelect).prop('onChange')(treeValue);

    expect(search.addDetailSearchValue.calledOnce).toBe(true);
    expect(search.addDetailSearchValue.firstCall.args[0]).toBe('kind_analyses');
    expect(search.addDetailSearchValue.firstCall.args[1].value).toBe(canonicalValue);
  });

  it('removes the filter when its selection is cleared', () => {
    wrapper.find(TreeSelect).prop('onChange')(undefined);

    expect(search.removeDetailSearchValue.calledOnceWith('kind_analyses')).toBe(true);
  });
});
