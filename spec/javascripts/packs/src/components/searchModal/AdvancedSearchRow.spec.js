import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import Enzyme, { mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
// RootStore must be required before the component under test (cf. ElementCollectionLabels.spec.js).
import { StoreContext } from 'src/stores/mobx/RootStore';
import AdvancedSearchRow from 'src/components/searchModal/forms/AdvancedSearchRow';

Enzyme.configure({ adapter: new Adapter() });

const selectionFor = (table) => ({
  link: '', match: 'ILIKE', table, element_id: 0, field: '', value: 'needle', unit: '',
});

const mountRow = (table) => {
  const searchStore = {
    advancedSearchValues: [selectionFor(table)],
    searchElement: { table, element_id: 0 },
    addAdvancedSearchValue: sinon.spy(),
    removeErrorMessage: () => {},
    addErrorMessage: () => {},
  };
  const wrapper = mount(
    <StoreContext.Provider value={{ searchStore, userStore: { rxnos: [] } }}>
      <AdvancedSearchRow idx={0} />
    </StoreContext.Provider>
  );
  const fieldSelect = () => wrapper.find('Select').filterWhere((s) => s.prop('className') === 'field-select-options');
  return { wrapper, searchStore, fieldSelect };
};

describe('AdvancedSearchRow "Search all" field', () => {
  const mounted = [];
  afterEach(() => { mounted.splice(0).forEach((m) => m.wrapper.unmount()); });

  const row = (table) => { const m = mountRow(table); mounted.push(m); return m; };

  it('is the first option and searches all other sample fields', () => {
    const options = row('samples').fieldSelect().prop('options');
    const [searchAll, ...others] = options;

    expect(searchAll.label).toEqual('Search all');
    expect(searchAll.value.column).toEqual('search_all');
    expect(searchAll.value.fields).toEqual(others.map(({ value }) => value));
    expect(others.map(({ label }) => label)).toContain('Inventory Label');
    expect(others.map(({ label }) => label)).toContain('Molecule name');
  });

  it('leaves out the fields compared as numbers with a unit', () => {
    const [searchAll, ...others] = row('reactions').fieldSelect().prop('options');
    const columns = searchAll.value.fields.map(({ column }) => column);

    expect(others.map(({ value }) => value.column)).toContain('temperature');
    expect(columns).not.toContain('temperature');
    expect(columns).not.toContain('duration');
    expect(columns).toContain('plain_text_description');
    expect(columns).toContain('content');
  });

  it('stores the field list with the selected row', () => {
    const { searchStore, fieldSelect } = row('samples');
    const searchAll = fieldSelect().prop('options')[0];

    fieldSelect().prop('onChange')(searchAll);

    const stored = searchStore.addAdvancedSearchValue.lastCall.args[1];
    expect(stored.field).toEqual(searchAll.value);
    expect(stored.table).toEqual('samples');
  });
});
