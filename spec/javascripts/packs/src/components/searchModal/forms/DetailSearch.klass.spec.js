/* global describe, it, beforeEach, afterEach */
import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { applySnapshot, getSnapshot } from 'mobx-state-tree';

import { rootStore, StoreContext } from 'src/stores/mobx/RootStore';
import UIStore from 'src/stores/alt/stores/UIStore';
import DetailSearch from 'src/components/searchModal/forms/DetailSearch';

configure({ adapter: new Adapter() });

// A klass's template is stored as the generic designer API (update_template), a klass upload or the
// LabIMotion hub sent it: it can have no layers, or a layer without fields. The detail search builds its
// field lists from the templates of the dataset klasses and of the generic element searched for.
describe('DetailSearch with klass templates without layers or fields', () => {
  let userSnapshot;
  let searchSnapshot;
  let uiStub;
  let wrapper;

  const field = { field: 'f1', type: 'text', label: 'Batch' };
  const datasetKlass = (template) => ({
    id: 1, label: 'NMR', ols_term_id: 'CHMO:0000591', properties_template: template,
  });

  // as TextSearch selects it: a generic element is searched in the table elements
  const render = ({ table, elementTable = table, dsKlasses = [], genericEls = [] }) => {
    applySnapshot(rootStore.userStore, {
      ...getSnapshot(rootStore.userStore),
      profile: { data: { [`layout_detail_${table.slice(0, -1)}`]: { properties: 1, analyses: 2 } } },
      dsKlasses,
      genericEls,
    });
    rootStore.searchStore.changeSearchElement({
      table, element_id: 0, element_table: elementTable,
    });
    // the field lists are built in DetailSearch's own render
    wrapper = shallow(<DetailSearch />, {
      wrappingComponent: StoreContext.Provider, wrappingComponentProps: { value: rootStore },
    });
    return wrapper;
  };

  beforeEach(() => {
    userSnapshot = getSnapshot(rootStore.userStore);
    searchSnapshot = getSnapshot(rootStore.searchStore);
    uiStub = sinon.stub(UIStore, 'getState').returns({ ...UIStore.getState(), currentCollection: null });
  });
  afterEach(() => {
    if (wrapper) wrapper.unmount();
    wrapper = null;
    uiStub.restore();
    applySnapshot(rootStore.userStore, userSnapshot);
    applySnapshot(rootStore.searchStore, searchSnapshot);
  });

  it('renders the sample search with a dataset klass whose template has no layers', () => {
    expect(() => render({ table: 'samples', dsKlasses: [datasetKlass({ select_options: {} })] })).not.toThrow();
  });

  it('renders the sample search with a dataset klass that has a layer without fields', () => {
    const template = { layers: { a: { key: 'a', position: 1 } }, select_options: {} };
    expect(() => render({ table: 'samples', dsKlasses: [datasetKlass(template)] })).not.toThrow();
  });

  it('renders the search of a generic element whose template has no layers or a layer without fields', () => {
    [{ select_options: {} }, { layers: { a: { key: 'a', position: 1 }, b: { key: 'b', position: 2, fields: [field] } } }]
      .forEach((template) => {
        const genericEls = [{ id: 9, name: 'mygeneric', label: 'My generic', properties_template: template }];
        expect(() => render({ table: 'elements', elementTable: 'mygenerics', genericEls })).not.toThrow();
        wrapper.unmount();
        wrapper = null;
      });
  });
});
