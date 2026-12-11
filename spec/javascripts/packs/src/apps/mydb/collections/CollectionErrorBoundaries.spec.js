/* global describe, it, beforeEach, afterEach */
import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { configure, mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { Button, Dropdown } from 'react-bootstrap';
import { act } from 'react-dom/test-utils';
import { applySnapshot, getSnapshot } from 'mobx-state-tree';

import { rootStore } from 'src/stores/mobx/RootStore';
import UIStore from 'src/stores/alt/stores/UIStore';
import Sidebar from 'src/apps/mydb/mainNavigation/sidebar/Sidebar';
import CollectionSubtreeFunctions from 'src/apps/mydb/collections/CollectionSubtreeFunctions';
import CollectionManagementButton from 'src/apps/mydb/collections/CollectionManagementButton';
import CollectionManagementMenu from 'src/apps/mydb/collections/CollectionManagementMenu';
import MyCollections from 'src/apps/mydb/collections/MyCollections';
import useCollectionShares from 'src/apps/mydb/collections/useCollectionShares';
import * as CollectionTree from 'src/apps/mydb/collections/CollectionTree';
import * as ModalImport from 'src/apps/mydb/collections/importSamples/ModalImport';
import * as LiteratureModal from 'src/apps/mydb/collections/LiteratureModal';
import * as ModalExportRadarCollection from 'src/apps/mydb/collections/ModalExportRadarCollection';
import * as CollectionManagementModal from 'src/apps/mydb/collections/CollectionManagementModal';
import * as ModalExportCollection from 'src/apps/mydb/collections/ModalExportCollection';
import * as CollectionTabsEditorModal from 'src/apps/mydb/collections/CollectionTabsEditorModal';
import * as CollectionSharesEditModal from 'src/apps/mydb/collections/CollectionSharesEditModal';
import * as SelectionShareModal from 'src/apps/mydb/elements/list/selectionActions/SelectionShareModal';

configure({ adapter: new Adapter() });

// The collection tree and the dialogs it opens sit outside the element panels; a dialog that
// cannot render stored data (e.g. collection metadata with a null title) must not take the tree,
// or the app, down with it.
// Like the dialogs, renders nothing while it is not shown.
function Broken({ show }) {
  if (show === false) return null;
  throw new Error('cannot read stored data');
}

const event = { stopPropagation() {}, preventDefault() {} };
const clickItem = (wrapper, text) => act(() => {
  wrapper.find(Dropdown.Item).filterWhere((n) => n.text().includes(text)).first().props().onClick(event);
});
const pageText = () => document.body.textContent;

describe('error boundaries around the collection tree and its dialogs', () => {
  let stubs;
  let wrapper;
  const breakComponent = (module) => stubs.push(sinon.stub(module, 'default').value(Broken));

  beforeEach(() => {
    stubs = [sinon.stub(console, 'error')];
  });
  afterEach(() => {
    if (wrapper) wrapper.unmount();
    wrapper = null;
    stubs.forEach((stub) => stub.restore());
  });

  it('shows the fallback in place of the collection tree and keeps the rest of the sidebar', () => {
    breakComponent(CollectionTree);
    wrapper = mount(<Sidebar />);

    expect(wrapper.text()).toContain('This panel could not be displayed.');
    expect(wrapper.find('.sidebar-collapse-button-container button').exists()).toBe(true);
  });

  it('shows a compact fallback in place of the collection tree of the collapsed sidebar', () => {
    breakComponent(CollectionTree);
    stubs.push(sinon.stub(UIStore, 'getState').returns({ ...UIStore.getState(), isSidebarCollapsed: true }));
    wrapper = mount(<Sidebar />);

    expect(wrapper.text()).not.toContain('This panel could not be displayed.');
    expect(wrapper.find('button[title^="This could not be displayed"]').exists()).toBe(true);
    expect(wrapper.find('.sidebar-collapse-button-container button').exists()).toBe(true);
  });

  [
    ['RADAR export', 'Publish via RADAR', ModalExportRadarCollection],
    ['reference report', 'Reference Report', LiteratureModal],
    ['sample import', 'Import samples to collection', ModalImport],
  ].forEach(([name, item, module]) => {
    it(`shows the ${name} dialog that throws as an error dialog and keeps the collection row`, () => {
      breakComponent(module);
      wrapper = mount(<CollectionSubtreeFunctions collection={{ id: 1, label: 'Own' }} hasRadar />);

      clickItem(wrapper, item);
      wrapper.update();

      expect(pageText()).toContain('This dialog could not be displayed.');
      expect(wrapper.find(Dropdown.Toggle).exists()).toBe(true);

      wrapper.find('button.btn-close').simulate('click');
      wrapper.update();
      expect(wrapper.find('Modal').filterWhere((n) => n.prop('show')).exists()).toBe(false);
      expect(wrapper.find(Dropdown.Toggle).exists()).toBe(true);
    });
  });

  // LiteratureModal stays mounted once opened and builds the report from its references in render,
  // whether it is shown or not: closing its error dialog must not bring the error dialog back.
  it('keeps the reference report error dialog closed once closed, though the report throws while closed', () => {
    stubs.push(sinon.stub(LiteratureModal, 'default').value(() => {
      throw new Error('cannot read stored data');
    }));
    wrapper = mount(<CollectionSubtreeFunctions collection={{ id: 1, label: 'Own' }} />);
    const shownModal = () => wrapper.find('Modal').filterWhere((n) => n.prop('show'));

    clickItem(wrapper, 'Reference Report');
    wrapper.update();
    expect(shownModal().exists()).toBe(true);

    wrapper.find('button.btn-close').simulate('click');
    wrapper.update();
    expect(shownModal().exists()).toBe(false);

    clickItem(wrapper, 'Reference Report');
    wrapper.update();
    expect(shownModal().exists()).toBe(true);
  });

  it('keeps the Manage Collections button when the collection management dialog throws', () => {
    breakComponent(CollectionManagementModal);
    wrapper = mount(<CollectionManagementButton />);
    wrapper.find('button.collection-management-button').simulate('click');

    expect(pageText()).toContain('This dialog could not be displayed.');
    wrapper.find('button.btn-close').simulate('click');
    wrapper.update();
    expect(wrapper.find('Modal').filterWhere((n) => n.prop('show')).exists()).toBe(false);
    expect(wrapper.find('button.collection-management-button').exists()).toBe(true);
  });

  it('keeps the export and import buttons when the export dialog throws', () => {
    breakComponent(ModalExportCollection);
    wrapper = mount(<CollectionManagementMenu />);

    wrapper.find(Button).filterWhere((n) => n.text() === 'Export collections').simulate('click');

    expect(pageText()).toContain('This dialog could not be displayed.');
    expect(wrapper.find(Button).filterWhere((n) => n.text() === 'Import collections').exists()).toBe(true);
  });

  it('keeps the collection list when the tabs editor throws', () => {
    breakComponent(CollectionTabsEditorModal);
    const store = rootStore.collections;
    applySnapshot(store, {
      ...getSnapshot(store), own_collections: [], locked_collection: [], chemotion_repository_collection: null,
    });
    store.setOwnCollections([{
      id: 9, label: 'All', ancestry: '/', position: 0, is_locked: true, shared: false,
    }, {
      id: 4, label: 'Project', ancestry: '/', position: 1, is_locked: false, shared: false,
    }]);
    store.setOwnCollectionTree();
    wrapper = mount(<MyCollections />);

    clickItem(wrapper, 'Edit collection tabs');
    wrapper.update();

    expect(pageText()).toContain('This dialog could not be displayed.');
    expect(wrapper.text()).toContain('System collections');
  });

  [
    ['manage shares', CollectionSharesEditModal, 'openManageShares'],
    ['share', SelectionShareModal, 'openAddShare'],
  ].forEach(([name, module, opener]) => {
    it(`keeps the tree when the ${name} dialog throws`, () => {
      breakComponent(module);
      let open;
      function Tree() {
        const shares = useCollectionShares(rootStore.collections);
        open = shares[opener];
        return (
          <div>
            <span className="tree">tree</span>
            {shares.shareModals}
          </div>
        );
      }
      wrapper = mount(<Tree />);

      act(() => open({ id: 4, label: 'Project' }));
      wrapper.update();

      expect(pageText()).toContain('This dialog could not be displayed.');
      expect(wrapper.find('.tree').exists()).toBe(true);
    });
  });
});
