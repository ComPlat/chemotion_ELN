import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import Enzyme, { mount } from 'enzyme';
import { Alert } from 'react-bootstrap';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
// RootStore must be required BEFORE the component under test (circular-import trap, see
// ElementCollectionLabels.spec.js).
import { StoreContext } from 'src/stores/mobx/RootStore';
import TenantConfigs from 'src/apps/admin/tenantConfigs/TenantConfigs';

Enzyme.configure({ adapter: new Adapter() });

const entry = (key, overrides = {}) => ({
  key,
  value: null,
  description: '',
  read_only: false,
  secret: false,
  secret_clearable: false,
  type: 'String',
  ...overrides,
});

// Plain-object stand-in for TenantConfigItemsStore with only the members the page touches.
const storeFor = (overrides = {}) => ({
  tenantConfigItemsStore: {
    load: sinon.spy(),
    selectSection: sinon.spy(),
    save: sinon.stub().resolves({ saved: true, errors: {} }),
    sectionNames: ['compute_config', 'converter'],
    selectedSection: 'converter',
    currentSection: {
      name: 'converter',
      entries: [
        entry('converter.url', { value: 'http://converter:4000' }),
        entry('converter.timeout', { value: 30, type: 'Integer', read_only: true }),
      ],
    },
    loading: false,
    loadError: false,
    ...overrides,
  },
});

const mounted = [];

const render = (store) => {
  const wrapper = mount(
    <StoreContext.Provider value={store}>
      <TenantConfigs />
    </StoreContext.Provider>
  );
  mounted.push(wrapper);
  return wrapper;
};

describe('TenantConfigs (admin page)', () => {
  afterEach(() => {
    while (mounted.length > 0) mounted.pop().unmount();
  });

  it('loads the configs once on mount', () => {
    const store = storeFor();

    render(store);

    expect(store.tenantConfigItemsStore.load.calledOnce).toBe(true);
  });

  it('renders one nav entry per section ("_" shown as " ") and switches sections through the store', () => {
    const store = storeFor();
    const wrapper = render(store);

    const navLinks = wrapper.find('.tenant-configs-nav a');
    expect(navLinks.map((link) => link.text())).toEqual(['compute config', 'converter']);

    navLinks.first().simulate('click');

    expect(store.tenantConfigItemsStore.selectSection.calledWith('compute_config')).toBe(true);
  });

  it('renders a config field per entry of the selected section', () => {
    const wrapper = render(storeFor());

    const fields = wrapper.find('.tenant-config-field').hostNodes();
    expect(fields).toHaveLength(2);
    expect(fields.first().text()).toContain('url');
    expect(fields.last().text()).toContain('Managed by the operator');
  });

  it('wires the Save button to the store with the section name and the changed values', () => {
    const store = storeFor();
    const wrapper = render(store);

    wrapper.find('.tenant-config-field').hostNodes().first().find('input')
      .simulate('change', { target: { value: 'http://other:4000' } });
    wrapper.update();

    wrapper.find('button').filterWhere((button) => button.text() === 'Save').simulate('click');

    expect(store.tenantConfigItemsStore.save.calledWith('converter', { 'converter.url': 'http://other:4000' }))
      .toBe(true);
  });

  it('shows a spinner and no section while loading', () => {
    const wrapper = render(storeFor({ loading: true }));

    expect(wrapper.text()).toContain('Loading config');
    expect(wrapper.find('.tenant-config-field').hostNodes()).toHaveLength(0);
  });

  it('surfaces a load failure with a retry affordance', () => {
    const store = storeFor({ loadError: true, currentSection: null, sectionNames: [] });
    const wrapper = render(store);

    expect(wrapper.find(Alert).text()).toContain('could not be loaded');

    wrapper.find('button').first().simulate('click');

    expect(store.tenantConfigItemsStore.load.callCount).toEqual(2);
  });
});
