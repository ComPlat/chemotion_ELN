import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import alt from 'src/stores/alt/alt';
import InboxActions from 'src/stores/alt/actions/InboxActions';
import LoadingActions from 'src/stores/alt/actions/LoadingActions';
import InboxFetcher from 'src/fetchers/InboxFetcher';
import InboxStore from 'src/stores/alt/stores/InboxStore';
import LoadingStore from 'src/stores/alt/stores/LoadingStore';
import UserStore from 'src/stores/alt/stores/UserStore';
import ContainerFetcher from 'src/fetchers/ContainerFetcher';
import AttachmentFetcher from 'src/fetchers/AttachmentFetcher';
import DeviceBox from 'src/apps/mydb/inbox/DeviceBox';
import Pagination from 'src/apps/mydb/inbox/Pagination';
import {
  DragDropItemTypes, targetContainerDataField,
} from 'src/utilities/DndConst';

configure({ adapter: new Adapter() });

const fetchInboxActionId = InboxActions.fetchInbox.id;
const fetchContainerActionId = InboxActions.fetchInboxContainer.id;
const dataset = (id) => ({
  id, name: `Dataset ${id}`, attachments: [{ id: id + 1000, attachable_id: id }],
});
const inboxPayload = () => ({
  count: 2,
  inbox_count: 37,
  unlinked_attachments: [],
  children: [{ id: 100, name: 'Device A', children_count: 36, children: [dataset(101)] },
    { id: 200, name: 'Device B', children_count: 1, children: [dataset(201)] }],
});

const selectDevicePage = (containerId, currentContainerPage) => {
  InboxActions.setActiveDeviceBoxId(containerId);
  alt.dispatch(fetchContainerActionId, {
    isLatestContainerRequest: true,
    inbox: {
      id: containerId,
      inbox_count: 37,
      children_count: containerId === 100 ? 36 : 1,
      children: [dataset(containerId + currentContainerPage)],
    },
    containerId,
    currentContainerPage,
  });
};

describe('Inbox device folder visibility during refresh', () => {
  let wrapper;
  let onStoreChange;

  beforeEach(() => {
    alt.recycle(InboxStore);
    InboxActions.toggleInboxModal();
    InboxActions.setInboxVisible({ inboxVisible: true });
    alt.dispatch(fetchInboxActionId, { inbox: inboxPayload() });
    selectDevicePage(100, 1);
    sinon.stub(InboxActions, 'fetchInboxContainer');
    wrapper = shallow(
      <DeviceBox device_box={InboxStore.getState().inbox.children[0]} deviceBoxVisible />
    );
    InboxActions.fetchInboxContainer.resetHistory();
    // Match InboxModal.inboxSubtrees: the store selection controls this prop.
    onStoreChange = (state) => wrapper.setProps({
      device_box: state.inbox.children.find((box) => box.id === 100) || inboxPayload().children[0],
      deviceBoxVisible: state.activeDeviceBoxId === 100,
    });
    InboxStore.listen(onStoreChange);
  });

  afterEach(() => {
    InboxStore.unlisten(onStoreChange);
    wrapper.unmount();
    sinon.restore();
  });

  it('keeps the source folder open when the inbox refreshes after an unsaved drop', async () => {
    const attachment = InboxStore.getState().inbox.children[0].children[0].attachments[0];
    const targetDataset = { attachments: [] };
    targetContainerDataField.dataTarget.drop({ datasetContainer: targetDataset, onChange: sinon.spy() }, {
      getItem: () => ({ attachment }),
      getItemType: () => DragDropItemTypes.DATA,
    });
    expect(wrapper.state('visible')).toBe(true);
    sinon.stub(InboxFetcher, 'fetchInbox').resolves({ inbox: inboxPayload() });

    await InboxActions.fetchInbox();

    expect(InboxStore.getState().activeDeviceBoxId).toBe(100);
    expect(wrapper.state('visible')).toBe(true);
    expect(wrapper.find('i.fa-folder-open').exists()).toBe(true);
    expect(wrapper.instance().props.device_box.children[0].attachments).toEqual([]);
    expect(targetDataset.attachments).toEqual([attachment]);
  });

  it('refreshes the expanded folder on page 2 without changing its selected page', async () => {
    wrapper.find(Pagination).prop('handleNextClick')();
    selectDevicePage(100, 2);
    InboxActions.fetchInboxContainer.resetHistory();
    sinon.stub(InboxFetcher, 'fetchInbox').resolves({ inbox: inboxPayload() });

    await InboxActions.fetchInbox();

    sinon.assert.calledOnceWithExactly(InboxActions.fetchInboxContainer, 100, 2);
    expect(wrapper.state('visible')).toBe(true);
    expect(wrapper.find(Pagination).prop('currentDataSetPage')).toBe(2);
  });

  [
    [false, true],
    [true, false],
    [false, false],
  ].forEach(([modalVisible, contentsVisible]) => {
    it(`skips the folder refresh when modal=${modalVisible} and contents=${contentsVisible}`, async () => {
      selectDevicePage(100, 2);
      if (!modalVisible) InboxActions.toggleInboxModal();
      InboxActions.setInboxVisible({ inboxVisible: contentsVisible });
      const displayed = wrapper.instance().props.device_box.children;
      const inbox = inboxPayload();
      inbox.inbox_count = 40;
      inbox.children[0].children = [];
      sinon.stub(InboxFetcher, 'fetchInbox').resolves({ inbox });

      await InboxActions.fetchInbox();

      sinon.assert.notCalled(InboxActions.fetchInboxContainer);
      expect(InboxStore.getState().activeDeviceBoxId).toBe(100);
      expect(InboxStore.getState().inbox.children[0].datasetPage).toBe(2);
      expect(InboxStore.getState().inbox.children[0].children).toBe(displayed);
      expect(InboxStore.getState().numberOfAttachments).toBe(40);

      if (!modalVisible) InboxActions.toggleInboxModal();
      InboxActions.setInboxVisible({ inboxVisible: true });
      wrapper.unmount();
      wrapper = shallow(
        <DeviceBox device_box={InboxStore.getState().inbox.children[0]} deviceBoxVisible />
      );

      sinon.assert.calledOnceWithExactly(InboxActions.fetchInboxContainer, 100, 2);
      alt.dispatch(fetchContainerActionId, {
        isLatestContainerRequest: true,
        inbox: { id: 100, inbox_count: 40, children_count: 36, children: [dataset(999)] },
        containerId: 100,
        currentContainerPage: 2,
      });
      expect(wrapper.instance().props.device_box.children).toEqual([dataset(999)]);
      expect(wrapper.find(Pagination).prop('currentDataSetPage')).toBe(2);
      sinon.assert.calledOnce(InboxActions.fetchInboxContainer);
    });
  });

  it('loads the clamped page on reopening after a hidden refresh reduces the dataset count', async () => {
    selectDevicePage(100, 2);
    const displayed = wrapper.instance().props.device_box.children;
    InboxActions.toggleInboxModal();
    const inbox = inboxPayload();
    inbox.children[0].children_count = 35;
    inbox.children[0].children = [];
    sinon.stub(InboxFetcher, 'fetchInbox').resolves({ inbox });

    await InboxActions.fetchInbox();

    sinon.assert.notCalled(InboxActions.fetchInboxContainer);
    expect(InboxStore.getState().inbox.children[0].datasetPage).toBe(1);
    expect(InboxStore.getState().inbox.children[0].children).toBe(displayed);
    InboxActions.toggleInboxModal();
    wrapper.unmount();
    wrapper = shallow(
      <DeviceBox device_box={InboxStore.getState().inbox.children[0]} deviceBoxVisible />
    );

    sinon.assert.calledOnceWithExactly(InboxActions.fetchInboxContainer, 100, 1);
  });

  it('keeps the sort reset when reopening after sorting a hidden inbox', async () => {
    selectDevicePage(100, 2);
    InboxActions.setInboxVisible({ inboxVisible: false });
    sinon.stub(UserStore, 'getState').returns({ profile: { data: { filters: {} } } });
    const inbox = inboxPayload();
    inbox.children[0].children = [];
    sinon.stub(InboxFetcher, 'fetchInbox').resolves({ inbox });

    InboxActions.changeInboxFilter({ name: 'inbox', sort: 'created_at' });
    await new Promise((resolve) => setImmediate(resolve));

    sinon.assert.notCalled(InboxActions.fetchInboxContainer);
    expect(InboxStore.getState().inbox.children[0].datasetPage).toBe(1);
    InboxActions.setInboxVisible({ inboxVisible: true });
    wrapper.unmount();
    wrapper = shallow(
      <DeviceBox device_box={InboxStore.getState().inbox.children[0]} deviceBoxVisible />
    );

    sinon.assert.calledOnceWithExactly(InboxActions.fetchInboxContainer, 100, 1);
  });

  it('does not refresh a collapsed folder when its component mounts', () => {
    selectDevicePage(100, 2);
    InboxActions.setActiveDeviceBoxId(null);
    wrapper.unmount();
    wrapper = shallow(
      <DeviceBox device_box={InboxStore.getState().inbox.children[0]} deviceBoxVisible={false} />
    );

    sinon.assert.notCalled(InboxActions.fetchInboxContainer);
    expect(wrapper.state('visible')).toBe(false);
  });

  ['created_at', 'name'].forEach((sort) => {
    it(`resets the selected folder to page 1 when sorting by ${sort}`, async () => {
      selectDevicePage(100, 2);
      const profile = { data: { filters: { inbox: { sort: sort === 'name' ? 'created_at' : 'name' } } } };
      sinon.stub(UserStore, 'getState').returns({ profile });
      const fetchInbox = sinon.stub(InboxFetcher, 'fetchInbox').resolves({ inbox: inboxPayload() });

      InboxActions.changeInboxFilter({ name: 'inbox', sort });
      await new Promise((resolve) => setImmediate(resolve));

      expect(profile.data.filters.inbox.sort).toBe(sort);
      sinon.assert.calledOnce(fetchInbox);
      sinon.assert.calledOnceWithExactly(InboxActions.fetchInboxContainer, 100, 1);
      expect(InboxStore.getState().activeDeviceBoxId).toBe(100);
      expect(InboxStore.getState().inbox.children[0].datasetPage).toBe(1);
      expect(wrapper.find(Pagination).prop('currentDataSetPage')).toBe(1);
      expect(wrapper.state('visible')).toBe(true);
    });
  });

  [null, -1].forEach((selection) => {
    const description = selection === null ? 'the folder collapsed' : 'Unsorted selected';
    it(`keeps ${description} when sorting changes`, async () => {
      selectDevicePage(100, 2);
      InboxActions.setActiveDeviceBoxId(selection);
      sinon.stub(UserStore, 'getState').returns({ profile: { data: { filters: {} } } });
      sinon.stub(InboxFetcher, 'fetchInbox').resolves({ inbox: inboxPayload() });

      InboxActions.changeInboxFilter({ name: 'inbox', sort: 'created_at' });
      await new Promise((resolve) => setImmediate(resolve));

      expect(InboxStore.getState().activeDeviceBoxId).toBe(selection);
      expect(wrapper.state('visible')).toBe(false);
      sinon.assert.notCalled(InboxActions.fetchInboxContainer);
    });
  });

  it('does not reopen a folder that the user explicitly collapsed', async () => {
    selectDevicePage(100, 2);
    wrapper.find('div[role="button"]').simulate('click');
    expect(wrapper.state('visible')).toBe(false);
    sinon.stub(InboxFetcher, 'fetchInbox').resolves({ inbox: inboxPayload() });

    await InboxActions.fetchInbox();

    expect(wrapper.state('visible')).toBe(false);
    expect(InboxStore.getState().activeDeviceBoxId).toBe(null);
    sinon.assert.notCalled(InboxActions.fetchInboxContainer);
  });

  [200, -1].forEach((previousSelection) => {
    it(`selects reopened folder A and its loaded page after selecting ${previousSelection === -1 ? 'Unsorted' : 'folder B'}`, async () => {
      selectDevicePage(100, 2);
      if (previousSelection === -1) {
        InboxActions.setActiveDeviceBoxId(-1);
      } else {
        selectDevicePage(previousSelection, 1);
      }
      expect(wrapper.state('visible')).toBe(false);
      InboxActions.fetchInboxContainer.resetHistory();

      wrapper.find('div[role="button"]').simulate('click');

      expect(wrapper.state('visible')).toBe(true);
      expect(InboxStore.getState().activeDeviceBoxId).toBe(100);
      expect(InboxStore.getState().inbox.children[0].datasetPage).toBe(2);
      sinon.assert.notCalled(InboxActions.fetchInboxContainer);
      sinon.stub(InboxFetcher, 'fetchInbox').resolves({ inbox: inboxPayload() });

      await InboxActions.fetchInbox();

      sinon.assert.calledOnceWithExactly(InboxActions.fetchInboxContainer, 100, 2);
      expect(wrapper.find(Pagination).prop('currentDataSetPage')).toBe(2);
      expect(wrapper.state('visible')).toBe(true);
    });
  });

  ['deleteAttachment', 'bulkDeleteAttachments'].forEach((action) => {
    it(`refreshes reopened folder A on its loaded page after ${action}`, () => {
      selectDevicePage(100, 2);
      InboxActions.setActiveDeviceBoxId(-1);
      wrapper.find('div[role="button"]').simulate('click');
      InboxActions.fetchInboxContainer.resetHistory();

      alt.dispatch(InboxActions[action].id, { fromUnsorted: false });

      sinon.assert.calledOnceWithExactly(InboxActions.fetchInboxContainer, 100, 2);
    });
  });

  ['deleteAttachment', 'bulkDeleteAttachments'].forEach((action) => {
    [null, -1, 'deleted'].forEach((selection) => {
      it(`does not fetch a folder after ${action} when selection is ${selection}`, () => {
        selectDevicePage(100, 2);
        if (selection === 'deleted') {
          alt.dispatch(InboxActions.deleteContainer.id, { id: 100 });
        } else {
          InboxActions.setActiveDeviceBoxId(selection);
        }
        InboxActions.fetchInboxContainer.resetHistory();

        alt.dispatch(InboxActions[action].id, { fromUnsorted: false });

        sinon.assert.notCalled(InboxActions.fetchInboxContainer);
      });
    });

    it(`uses page 1 after ${action} when the selected folder has no loaded page`, () => {
      alt.dispatch(fetchInboxActionId, { inbox: inboxPayload(), activeDeviceBoxId: null });
      InboxActions.setActiveDeviceBoxId(100);
      InboxActions.fetchInboxContainer.resetHistory();

      alt.dispatch(InboxActions[action].id, { fromUnsorted: false });

      sinon.assert.calledOnceWithExactly(InboxActions.fetchInboxContainer, 100, 1);
    });

    it(`uses the folder's clamped page after ${action} while its refresh is pending`, async () => {
      selectDevicePage(100, 2);
      const inbox = inboxPayload();
      inbox.children[0].children_count = 35;
      inbox.children[0].children = [];
      sinon.stub(InboxFetcher, 'fetchInbox').resolves({ inbox });
      await InboxActions.fetchInbox();
      InboxActions.fetchInboxContainer.resetHistory();

      alt.dispatch(InboxActions[action].id, { fromUnsorted: false });

      expect(InboxStore.getState().inbox.children[0].datasetPage).toBe(1);
      sinon.assert.calledOnceWithExactly(InboxActions.fetchInboxContainer, 100, 1);
    });
  });

  describe('cached attachments after deletion', () => {
    beforeEach(() => {
      const sourceDataset = dataset(102);
      sourceDataset.attachments.push(
        { id: 1103, attachable_id: 102 },
        { id: 1104, attachable_id: 102 },
      );
      alt.dispatch(fetchContainerActionId, {
        isLatestContainerRequest: true,
        inbox: { id: 100, inbox_count: 37, children_count: 36, children: [sourceDataset] },
        containerId: 100,
        currentContainerPage: 2,
      });
    });

    ['deleteAttachment', 'bulkDeleteAttachments'].forEach((action) => {
      [null, -1, 200, 100].forEach((selection) => {
        it(`removes confirmed ${action} files from cached page 2 with selection ${selection}`, async () => {
          const sourceBox = InboxStore.getState().inbox.children[0];
          const sourceDataset = sourceBox.children[0];
          const otherBox = InboxStore.getState().inbox.children[1];
          const moveCache = InboxStore.getState().cache;
          Object.freeze(sourceDataset.attachments);
          Object.freeze(sourceDataset);
          Object.freeze(sourceBox);
          const pending = sinon.promise();
          sinon.stub(AttachmentFetcher, action).returns(pending);
          const single = action === 'deleteAttachment';
          const requested = single ? sourceDataset.attachments[0] : [1102, 1103];
          const deleted = single ? [{ id: 1102 }] : [{ id: 1102 }, { id: 1103 }];
          InboxActions[action](requested, false);
          InboxActions.setActiveDeviceBoxId(selection);
          expect(InboxStore.getState().inbox.children[0].children[0].attachments).toHaveLength(3);

          pending.resolve(single ? deleted[0] : { deleted_attachments: deleted });
          await new Promise((resolve) => setImmediate(resolve));

          const state = InboxStore.getState();
          expect(state.activeDeviceBoxId).toBe(selection);
          expect(state.inbox.children[0].datasetPage).toBe(2);
          expect(state.inbox.children[0].children_count).toBe(36);
          expect(state.inbox.children[0].children[0].attachments.map((file) => file.id))
            .toEqual(single ? [1103, 1104] : [1104]);
          expect(sourceDataset.attachments.map((file) => file.id)).toEqual([1102, 1103, 1104]);
          expect(state.inbox.children[1]).toEqual(otherBox);
          expect(state.cache).toBe(moveCache);
          if (selection === 100 || selection === 200) {
            sinon.assert.calledOnceWithExactly(InboxActions.fetchInboxContainer, selection, selection === 100 ? 2 : 1);
          } else {
            sinon.assert.notCalled(InboxActions.fetchInboxContainer);
          }

          if (selection !== 100) {
            InboxActions.fetchInboxContainer.resetHistory();
            wrapper.find('div[role="button"]').simulate('click');

            expect(wrapper.state('visible')).toBe(true);
            expect(wrapper.find(Pagination).prop('currentDataSetPage')).toBe(2);
            expect(wrapper.instance().props.device_box.children[0].attachments.map((file) => file.id))
              .toEqual(single ? [1103, 1104] : [1104]);
            sinon.assert.notCalled(InboxActions.fetchInboxContainer);
          }
        });
      });

      it(`retains cached files when ${action} rejects`, async () => {
        sinon.stub(AttachmentFetcher, action).rejects(new Error('Delete failed'));
        sinon.stub(console, 'log');
        InboxActions[action](action === 'deleteAttachment' ? { id: 1102 } : [1102, 1103], false);
        InboxActions.setActiveDeviceBoxId(null);

        await new Promise((resolve) => setImmediate(resolve));

        expect(InboxStore.getState().inbox.children[0].children[0].attachments.map((file) => file.id))
          .toEqual([1102, 1103, 1104]);
        sinon.assert.notCalled(InboxActions.fetchInboxContainer);
      });
    });

    it('cleans bulk deletions across datasets without removing a dataset that loses its last file', async () => {
      const sourceDataset = InboxStore.getState().inbox.children[0].children[0];
      alt.dispatch(fetchContainerActionId, {
        isLatestContainerRequest: true,
        inbox: { id: 100, inbox_count: 37, children_count: 36, children: [sourceDataset, dataset(105)] },
        containerId: 100,
        currentContainerPage: 2,
      });
      sinon.stub(AttachmentFetcher, 'bulkDeleteAttachments').resolves({
        deleted_attachments: [{ id: 1102 }, { id: 1105 }],
      });
      InboxActions.bulkDeleteAttachments([1102, 1105], false);
      InboxActions.setActiveDeviceBoxId(null);

      await new Promise((resolve) => setImmediate(resolve));

      const sourceBox = InboxStore.getState().inbox.children[0];
      expect(sourceBox.datasetPage).toBe(2);
      expect(sourceBox.children_count).toBe(36);
      expect(sourceBox.children.map((row) => row.id)).toEqual([102, 105]);
      expect(sourceBox.children[0].attachments.map((file) => file.id)).toEqual([1103, 1104]);
      expect(sourceBox.children[1].attachments).toEqual([]);
      sinon.assert.notCalled(InboxActions.fetchInboxContainer);
    });

    it('removes only the bulk attachment IDs confirmed by the response', async () => {
      sinon.stub(AttachmentFetcher, 'bulkDeleteAttachments').resolves({ deleted_attachments: [{ id: 1102 }] });
      InboxActions.bulkDeleteAttachments([1102, 1103], false);
      InboxActions.setActiveDeviceBoxId(-1);

      await new Promise((resolve) => setImmediate(resolve));

      expect(InboxStore.getState().inbox.children[0].children[0].attachments.map((file) => file.id))
        .toEqual([1103, 1104]);
      expect(InboxStore.getState().activeDeviceBoxId).toBe(-1);
      sinon.assert.notCalled(InboxActions.fetchInboxContainer);
    });

    [undefined, { error: 'Delete failed' }].forEach((response) => {
      it(`retains cached files when bulk deletion returns ${response ? 'an error body' : 'no response'}`, async () => {
        sinon.stub(AttachmentFetcher, 'bulkDeleteAttachments').resolves(response);
        InboxActions.bulkDeleteAttachments([1102, 1103], false);
        InboxActions.setActiveDeviceBoxId(null);

        await new Promise((resolve) => setImmediate(resolve));

        expect(InboxStore.getState().inbox.children[0].children[0].attachments.map((file) => file.id))
          .toEqual([1102, 1103, 1104]);
        sinon.assert.notCalled(InboxActions.fetchInboxContainer);
      });
    });

    it('retains cached files when a single-delete response has no attachment ID', async () => {
      sinon.stub(AttachmentFetcher, 'deleteAttachment').resolves({});
      InboxActions.deleteAttachment({ id: 1102 }, false);
      InboxActions.setActiveDeviceBoxId(null);

      await new Promise((resolve) => setImmediate(resolve));

      expect(InboxStore.getState().inbox.children[0].children[0].attachments.map((file) => file.id))
        .toEqual([1102, 1103, 1104]);
      sinon.assert.notCalled(InboxActions.fetchInboxContainer);
    });
  });

  it('selects datasets from the reopened folder rather than the previous folder', () => {
    selectDevicePage(100, 2);
    selectDevicePage(200, 1);
    wrapper.find('div[role="button"]').simulate('click');

    wrapper.find('input[type="checkbox"]').simulate('change');

    expect(InboxStore.getState().checkedDeviceIds).toEqual([102]);
    expect(InboxStore.getState().checkedIds).toEqual([1102]);
  });

  it('opens a folder with no loaded page at page 1', () => {
    selectDevicePage(100, 2);
    const inbox = inboxPayload();
    inbox.children[0].children = [];
    alt.dispatch(fetchInboxActionId, { inbox, activeDeviceBoxId: null });
    InboxActions.fetchInboxContainer.resetHistory();

    wrapper.find('div[role="button"]').simulate('click');

    expect(InboxStore.getState().activeDeviceBoxId).toBe(100);
    expect(wrapper.find(Pagination).prop('currentDataSetPage')).toBe(1);
    sinon.assert.calledOnceWithExactly(InboxActions.fetchInboxContainer, 100, 1);
  });

  it('clears selection when the selected folder is deleted', () => {
    selectDevicePage(100, 2);

    alt.dispatch(InboxActions.deleteContainer.id, { id: 100 });

    expect(InboxStore.getState().inbox.children.map((box) => box.id)).toEqual([200]);
    expect(InboxStore.getState().activeDeviceBoxId).toBe(null);
    expect(wrapper.state('visible')).toBe(false);
    sinon.assert.notCalled(InboxActions.fetchInboxContainer);
  });

  it('preserves the selected folder and page when another folder is deleted', () => {
    selectDevicePage(100, 2);

    alt.dispatch(InboxActions.deleteContainer.id, { id: 200 });

    expect(InboxStore.getState().inbox.children.map((box) => box.id)).toEqual([100]);
    expect(InboxStore.getState().activeDeviceBoxId).toBe(100);
    expect(InboxStore.getState().inbox.children[0].datasetPage).toBe(2);
    expect(wrapper.state('visible')).toBe(true);
    sinon.assert.notCalled(InboxActions.fetchInboxContainer);
  });

  [
    ['a missing payload', undefined],
    ['a missing inbox', { containerId: 100, currentContainerPage: 2, isLatestContainerRequest: true }],
  ].forEach(([description, payload]) => {
    it(`ignores ${description} in a container response without changing the displayed folder`, () => {
      selectDevicePage(100, 2);

      expect(() => alt.dispatch(fetchContainerActionId, payload)).not.toThrow();

      expect(InboxStore.getState().activeDeviceBoxId).toBe(100);
      expect(InboxStore.getState().inbox.children[0].datasetPage).toBe(2);
      expect(InboxStore.getState().inbox.inbox_count).toBe(37);
      expect(InboxStore.getState().numberOfAttachments).toBe(37);
      expect(wrapper.instance().props.device_box.children).toEqual([dataset(102)]);
      sinon.assert.notCalled(InboxActions.fetchInboxContainer);
    });
  });

  it('honors an explicit request to clear the selected folder', () => {
    alt.dispatch(fetchInboxActionId, { inbox: inboxPayload(), activeDeviceBoxId: null });

    expect(InboxStore.getState().activeDeviceBoxId).toBe(null);
    expect(wrapper.state('visible')).toBe(false);
    sinon.assert.notCalled(InboxActions.fetchInboxContainer);
  });

  it('honors an explicit selection of another device folder', () => {
    alt.dispatch(fetchInboxActionId, { inbox: inboxPayload(), activeDeviceBoxId: 200 });

    expect(InboxStore.getState().activeDeviceBoxId).toBe(200);
    expect(wrapper.state('visible')).toBe(false);
    sinon.assert.calledOnceWithExactly(InboxActions.fetchInboxContainer, 200, 1);
  });

  it("uses folder B's cached page when an inbox response selects B", () => {
    alt.dispatch(fetchContainerActionId, {
      isLatestContainerRequest: true,
      inbox: { id: 200, inbox_count: 76, children_count: 40, children: [dataset(202)] },
      containerId: 200,
      currentContainerPage: 2,
    });
    const displayed = InboxStore.getState().inbox.children[1].children;
    const inbox = inboxPayload();
    inbox.children[1].children_count = 40;
    inbox.children[1].children = [];

    alt.dispatch(fetchInboxActionId, { inbox, activeDeviceBoxId: 200 });

    expect(InboxStore.getState().activeDeviceBoxId).toBe(200);
    expect(InboxStore.getState().inbox.children[1].datasetPage).toBe(2);
    expect(InboxStore.getState().inbox.children[1].children).toBe(displayed);
    sinon.assert.calledOnceWithExactly(InboxActions.fetchInboxContainer, 200, 2);
  });

  it('preserves Unsorted without fetching it as a device folder', async () => {
    InboxActions.setActiveDeviceBoxId(-1);
    sinon.stub(InboxFetcher, 'fetchInbox').resolves({ inbox: inboxPayload() });

    await InboxActions.fetchInbox();

    expect(InboxStore.getState().activeDeviceBoxId).toBe(-1);
    expect(wrapper.state('visible')).toBe(false);
    sinon.assert.notCalled(InboxActions.fetchInboxContainer);
  });

  it('clears the selection if the selected device is no longer in the returned inbox page', async () => {
    const inbox = inboxPayload();
    inbox.children.shift();
    sinon.stub(InboxFetcher, 'fetchInbox').resolves({ inbox });

    await InboxActions.fetchInbox();

    expect(InboxStore.getState().activeDeviceBoxId).toBe(null);
    expect(wrapper.state('visible')).toBe(false);
    sinon.assert.notCalled(InboxActions.fetchInboxContainer);
  });

  it('shows page 2 after closing and reopening the inbox with page-2 datasets still loaded', () => {
    selectDevicePage(100, 2);
    wrapper.unmount();
    wrapper = shallow(
      <DeviceBox device_box={InboxStore.getState().inbox.children[0]} deviceBoxVisible />
    );

    sinon.assert.calledOnceWithExactly(InboxActions.fetchInboxContainer, 100, 2);
    expect(wrapper.find(Pagination).prop('currentDataSetPage')).toBe(2);
    wrapper.find(Pagination).prop('handlePrevClick')();
    sinon.assert.calledWithExactly(InboxActions.fetchInboxContainer, 100, 1);
  });

  it('keeps the current datasets displayed until the refreshed device page arrives', async () => {
    selectDevicePage(100, 2);
    const displayed = wrapper.instance().props.device_box.children;
    sinon.stub(InboxFetcher, 'fetchInbox').resolves({ inbox: inboxPayload() });

    await InboxActions.fetchInbox();

    expect(wrapper.instance().props.device_box.children).toBe(displayed);
    expect(wrapper.find(Pagination).prop('currentDataSetPage')).toBe(2);
    sinon.assert.calledWithExactly(InboxActions.fetchInboxContainer, 100, 2);
  });

  [
    [3, 80, 40, 2],
    [2, 36, 35, 1],
  ].forEach(([previousPage, previousCount, remainingCount, requestedPage]) => {
    it(`keeps cached rows while a background refresh clamps page ${previousPage} to ${requestedPage}`, async () => {
      alt.dispatch(fetchContainerActionId, {
        isLatestContainerRequest: true,
        inbox: { id: 100, inbox_count: previousCount, children_count: previousCount, children: [dataset(999)] },
        containerId: 100,
        currentContainerPage: previousPage,
      });
      const displayed = wrapper.instance().props.device_box.children;
      const inbox = inboxPayload();
      inbox.inbox_count = remainingCount;
      inbox.children[0].children_count = remainingCount;
      inbox.children[0].children = [];
      sinon.stub(InboxFetcher, 'fetchInbox').resolves({ inbox });

      await InboxActions.fetchInbox();

      sinon.assert.calledOnceWithExactly(InboxActions.fetchInboxContainer, 100, requestedPage);
      expect(wrapper.instance().props.device_box.children).toBe(displayed);
      expect(wrapper.instance().props.device_box.datasetPage).toBe(requestedPage);
      expect(wrapper.instance().props.device_box.children_count).toBe(remainingCount);
      if (requestedPage > 1) {
        expect(wrapper.find(Pagination).prop('currentDataSetPage')).toBe(requestedPage);
      } else {
        expect(wrapper.find(Pagination).exists()).toBe(false);
      }

      const refreshed = [dataset(777)];
      alt.dispatch(fetchContainerActionId, {
        isLatestContainerRequest: true,
        inbox: { id: 100, inbox_count: remainingCount, children_count: remainingCount, children: refreshed },
        containerId: 100,
        currentContainerPage: requestedPage,
      });

      expect(wrapper.instance().props.device_box.children).toEqual(refreshed);
      expect(wrapper.instance().props.device_box.datasetPage).toBe(requestedPage);
      sinon.assert.calledOnce(InboxActions.fetchInboxContainer);
    });
  });

  [36, 35].forEach((remainingCount) => {
    it(`preserves the response's folder fields when refreshing to ${remainingCount} datasets`, () => {
      selectDevicePage(100, 2);
      const inbox = inboxPayload();
      const responseRows = [];
      inbox.children[0].children_count = remainingCount;
      inbox.children[0].children = responseRows;
      Object.freeze(inbox.children[0]);
      Object.freeze(inbox.children);
      Object.freeze(inbox);

      alt.dispatch(fetchInboxActionId, { inbox });

      const stateInbox = InboxStore.getState().inbox;
      const requestedPage = remainingCount > 35 ? 2 : 1;
      expect(stateInbox).not.toBe(inbox);
      expect(stateInbox.children).not.toBe(inbox.children);
      expect(stateInbox.children[0]).not.toBe(inbox.children[0]);
      expect(inbox.children[0].children).toBe(responseRows);
      expect(inbox.children[0].datasetPage).toBeUndefined();
      expect(stateInbox.children[0].children).toEqual([dataset(102)]);
      expect(stateInbox.children[0].datasetPage).toBe(requestedPage);
      sinon.assert.calledOnceWithExactly(InboxActions.fetchInboxContainer, 100, requestedPage);
    });
  });

  [1, 2].forEach((previousPage) => {
    it(`does not retain page-${previousPage} rows when the refreshed folder is empty`, async () => {
      selectDevicePage(100, previousPage);
      const inbox = inboxPayload();
      inbox.children[0].children_count = 0;
      inbox.children[0].children = [];
      sinon.stub(InboxFetcher, 'fetchInbox').resolves({ inbox });

      await InboxActions.fetchInbox();

      expect(wrapper.instance().props.device_box.children).toEqual([]);
      expect(wrapper.instance().props.device_box.children_count).toBe(0);
      expect(wrapper.find(Pagination).exists()).toBe(false);
      expect(InboxStore.getState().inbox.children[0].datasetPage).toBe(1);
      sinon.assert.calledOnceWithExactly(InboxActions.fetchInboxContainer, 100, 1);
    });
  });

  it('does not retain the old sorted rows when sorting also clamps to page 1', async () => {
    selectDevicePage(100, 2);
    sinon.stub(UserStore, 'getState').returns({ profile: { data: { filters: {} } } });
    const inbox = inboxPayload();
    inbox.children[0].children_count = 35;
    inbox.children[0].children = [];
    sinon.stub(InboxFetcher, 'fetchInbox').resolves({ inbox });

    InboxActions.changeInboxFilter({ name: 'inbox', sort: 'created_at' });
    await new Promise((resolve) => setImmediate(resolve));

    expect(wrapper.instance().props.device_box.children).toEqual([]);
    expect(InboxStore.getState().inbox.children[0].datasetPage).toBe(1);
    sinon.assert.calledOnceWithExactly(InboxActions.fetchInboxContainer, 100, 1);
  });

  it('fetches page 1 after deleting the only dataset on page 2', () => {
    selectDevicePage(100, 2);
    InboxActions.fetchInboxContainer.resetHistory();

    alt.dispatch(InboxActions.deleteContainer.id, { id: 102 });

    expect(wrapper.instance().props.device_box.children_count).toBe(35);
    sinon.assert.calledOnceWithExactly(InboxActions.fetchInboxContainer, 100, 1);
    alt.dispatch(fetchContainerActionId, {
      isLatestContainerRequest: true,
      inbox: {
        id: 100, inbox_count: 36, children_count: 35,
        children: Array.from({ length: 35 }, (_, index) => dataset(index + 101)),
      },
      containerId: 100,
      currentContainerPage: 1,
    });
    expect(wrapper.find(Pagination).exists()).toBe(false);
    expect(wrapper.instance().props.device_box.children).toHaveLength(35);
    expect(InboxStore.getState().inbox.children[0].datasetPage).toBe(1);
  });

  [1, 2].forEach((page) => {
    it(`refills page ${page} after deleting all its datasets from a three-page folder`, () => {
      const datasets = Array.from({ length: 35 }, (_, index) => dataset(101 + (page - 1) * 35 + index));
      alt.dispatch(fetchContainerActionId, {
        isLatestContainerRequest: true,
        inbox: { id: 100, inbox_count: 80, children_count: 80, children: datasets },
        containerId: 100,
        currentContainerPage: page,
      });
      InboxActions.fetchInboxContainer.resetHistory();

      datasets.slice(0, -1).forEach((child) => {
        alt.dispatch(InboxActions.deleteContainer.id, { id: child.id });
      });
      sinon.assert.notCalled(InboxActions.fetchInboxContainer);
      alt.dispatch(InboxActions.deleteContainer.id, { id: datasets[datasets.length - 1].id });

      expect(wrapper.instance().props.device_box.children_count).toBe(45);
      sinon.assert.calledOnceWithExactly(InboxActions.fetchInboxContainer, 100, page);
      const remainingDatasets = Array.from({ length: page === 1 ? 35 : 10 },
        (_, index) => dataset(101 + page * 35 + index));
      alt.dispatch(fetchContainerActionId, {
        isLatestContainerRequest: true,
        inbox: { id: 100, inbox_count: 45, children_count: 45, children: remainingDatasets },
        containerId: 100,
        currentContainerPage: page,
      });

      expect(wrapper.instance().props.device_box.children).toEqual(remainingDatasets);
      expect(wrapper.find(Pagination).prop('currentDataSetPage')).toBe(page);
      expect(InboxStore.getState().inbox.children[0].datasetPage).toBe(page);
    });
  });

  it('clamps a refresh to page 1 when the server now has only 35 datasets', async () => {
    selectDevicePage(100, 2);
    InboxActions.fetchInboxContainer.resetHistory();
    const inbox = inboxPayload();
    inbox.children[0].children_count = 35;
    sinon.stub(InboxFetcher, 'fetchInbox').resolves({ inbox });

    await InboxActions.fetchInbox();

    sinon.assert.calledOnceWithExactly(InboxActions.fetchInboxContainer, 100, 1);
    expect(InboxStore.getState().inbox.children[0].datasetPage).toBe(1);
  });

  it('recovers when a device response reports that the requested page no longer exists', () => {
    selectDevicePage(100, 2);
    InboxActions.fetchInboxContainer.resetHistory();

    alt.dispatch(fetchContainerActionId, {
      isLatestContainerRequest: true,
      inbox: { id: 100, inbox_count: 36, children_count: 35, children: [] },
      containerId: 100,
      currentContainerPage: 2,
    });

    sinon.assert.calledOnceWithExactly(InboxActions.fetchInboxContainer, 100, 1);
  });

  it('keeps the page selected when deleting its last dataset fails, without also deleting its files', async () => {
    wrapper.find(Pagination).prop('handleNextClick')();
    selectDevicePage(100, 2);
    InboxActions.fetchInboxContainer.resetHistory();
    sinon.stub(ContainerFetcher, 'deleteContainer').rejects(new Error('Delete failed'));
    const deleteFiles = sinon.stub(AttachmentFetcher, 'bulkDeleteAttachments');
    sinon.stub(console, 'log');
    wrapper.setState({ checkedDeviceIds: [102], checkedIds: [1102] });

    wrapper.instance().deleteCheckedDataset(wrapper.instance().props.device_box);
    await new Promise((resolve) => setImmediate(resolve));

    expect(wrapper.find(Pagination).prop('currentDataSetPage')).toBe(2);
    expect(wrapper.instance().props.device_box.children[0].id).toBe(102);
    sinon.assert.notCalled(InboxActions.fetchInboxContainer);
    sinon.assert.notCalled(deleteFiles);
  });

  it('bulk-deletes independently selected files while excluding files inside selected datasets', async () => {
    alt.dispatch(fetchContainerActionId, {
      isLatestContainerRequest: true,
      inbox: { id: 100, inbox_count: 38, children_count: 37, children: [dataset(102), dataset(103)] },
      containerId: 100,
      currentContainerPage: 2,
    });
    const deleteContainer = sinon.stub(ContainerFetcher, 'deleteContainer').resolves();
    const deleteFiles = sinon.stub(AttachmentFetcher, 'bulkDeleteAttachments').resolves({
      deleted_attachments: [{ id: 1103 }],
    });
    wrapper.setState({ checkedDeviceIds: [102], checkedIds: [1102, 1103] });

    wrapper.instance().deleteCheckedDataset(wrapper.instance().props.device_box);
    await new Promise((resolve) => setImmediate(resolve));

    sinon.assert.calledOnce(deleteContainer);
    sinon.assert.calledOnceWithExactly(deleteFiles, [1103]);
  });

  [
    ['HTTP 500 with JSON', () => Promise.resolve(new Response('{"error":"Delete failed"}', { status: 500 }))],
    ['HTTP 500 with HTML', () => Promise.resolve(new Response('<html>Delete failed</html>', { status: 500 }))],
    ['HTTP 401', () => Promise.resolve(new Response('{"error":"Unauthorized"}', { status: 401 }))],
    ['a network failure', () => Promise.reject(new TypeError('Failed to fetch'))],
  ].forEach(([failure, response]) => {
    it(`keeps both selected datasets and page 2 when their DELETE requests fail with ${failure}`, async () => {
      alt.dispatch(fetchContainerActionId, {
        isLatestContainerRequest: true,
        inbox: { id: 100, inbox_count: 38, children_count: 37, children: [dataset(102), dataset(103)] },
        containerId: 100,
        currentContainerPage: 2,
      });
      InboxActions.fetchInboxContainer.resetHistory();
      const fetch = sinon.stub(global, 'fetch').callsFake(response);
      const deleteFiles = sinon.stub(AttachmentFetcher, 'bulkDeleteAttachments');
      sinon.stub(console, 'log');
      wrapper.setState({ checkedDeviceIds: [102, 103], checkedIds: [1102, 1103] });
      const count = InboxStore.getState().numberOfAttachments;

      wrapper.instance().deleteCheckedDataset(wrapper.instance().props.device_box);
      await new Promise((resolve) => setImmediate(resolve));

      sinon.assert.calledTwice(fetch);
      expect(fetch.getCalls().map((call) => call.args[0])).toEqual([
        '/api/v1/containers/102', '/api/v1/containers/103',
      ]);
      fetch.getCalls().forEach((call) => expect(call.args[1].method).toBe('DELETE'));
      expect(wrapper.state('visible')).toBe(true);
      expect(wrapper.find(Pagination).prop('currentDataSetPage')).toBe(2);
      expect(wrapper.instance().props.device_box.children.map((child) => child.id)).toEqual([102, 103]);
      expect(wrapper.instance().props.device_box.children_count).toBe(37);
      expect(InboxStore.getState().numberOfAttachments).toBe(count);
      sinon.assert.notCalled(InboxActions.fetchInboxContainer);
      sinon.assert.notCalled(deleteFiles);
    });
  });

  [false, true].forEach((bothSucceed) => {
    const outcome = bothSucceed ? 'both datasets succeed' : 'one dataset fails';
    it(`removes only confirmed deletes when ${outcome}`, async () => {
      alt.dispatch(fetchContainerActionId, {
        isLatestContainerRequest: true,
        inbox: { id: 100, inbox_count: 38, children_count: 37, children: [dataset(102), dataset(103)] },
        containerId: 100,
        currentContainerPage: 2,
      });
      InboxActions.fetchInboxContainer.resetHistory();
      const fetch = sinon.stub(global, 'fetch').callsFake((url) => Promise.resolve(
        bothSucceed || url.endsWith('/102')
          ? new Response(null, { status: 204 })
          : new Response('{"error":"Delete failed"}', { status: 500 })
      ));
      const deleteFiles = sinon.stub(AttachmentFetcher, 'bulkDeleteAttachments');
      sinon.stub(InboxFetcher, 'fetchInboxUnsorted').resolves({
        inbox: { inbox_count: bothSucceed ? 36 : 37, unlinked_attachments: [] },
      });
      sinon.stub(console, 'log');
      wrapper.setState({ checkedDeviceIds: [102, 103], checkedIds: [1102, 1103] });

      wrapper.instance().deleteCheckedDataset(wrapper.instance().props.device_box);
      await new Promise((resolve) => setImmediate(resolve));

      sinon.assert.calledTwice(fetch);
      sinon.assert.notCalled(deleteFiles);
      expect(wrapper.instance().props.device_box.children.map((child) => child.id))
        .toEqual(bothSucceed ? [] : [103]);
      expect(wrapper.instance().props.device_box.children_count).toBe(bothSucceed ? 35 : 36);
      expect(wrapper.state('visible')).toBe(true);
      if (bothSucceed) {
        sinon.assert.calledOnceWithExactly(InboxActions.fetchInboxContainer, 100, 1);
      } else {
        sinon.assert.notCalled(InboxActions.fetchInboxContainer);
        expect(wrapper.find(Pagination).prop('currentDataSetPage')).toBe(2);
      }
    });
  });

  it('keeps a pending move excluded when deleting the last page loads page 1', async () => {
    const attachment = InboxStore.getState().inbox.children[0].children[0].attachments[0];
    const targetDataset = { attachments: [] };
    targetContainerDataField.dataTarget.drop({ datasetContainer: targetDataset, onChange: sinon.spy() }, {
      getItem: () => ({ attachment }),
      getItemType: () => DragDropItemTypes.DATA,
    });
    selectDevicePage(100, 2);
    InboxActions.fetchInboxContainer.resetHistory();
    sinon.stub(InboxFetcher, 'fetchInboxUnsorted').resolves({
      inbox: { inbox_count: 36, unlinked_attachments: [] },
    });

    alt.dispatch(InboxActions.deleteContainer.id, { id: 102 });
    sinon.assert.calledOnceWithExactly(InboxActions.fetchInboxContainer, 100, 1);
    alt.dispatch(fetchContainerActionId, {
      isLatestContainerRequest: true,
      inbox: { id: 100, inbox_count: 36, children_count: 35, children: [dataset(101)] },
      containerId: 100,
      currentContainerPage: 1,
    });
    await new Promise((resolve) => setImmediate(resolve));

    expect(wrapper.state('visible')).toBe(true);
    expect(wrapper.find(Pagination).exists()).toBe(false);
    expect(wrapper.instance().props.device_box.children[0].attachments).toEqual([]);
    expect(InboxStore.getState().cache.map((item) => item.id)).toEqual([attachment.id]);
    expect(targetDataset.attachments).toEqual([attachment]);
  });
});

describe('Inbox container request sequencing', () => {
  const response = (containerId, page, count = 80, inboxCount = count) => ({
    inbox: {
      id: containerId, inbox_count: inboxCount, children_count: count,
      children: [dataset(containerId + page)],
    },
  });
  const flushRequests = () => new Promise((resolve) => setImmediate(resolve));
  let fetchContainer;

  beforeEach(() => {
    alt.recycle(InboxStore, LoadingStore);
    InboxActions.toggleInboxModal();
    InboxActions.setInboxVisible({ inboxVisible: true });
    alt.dispatch(fetchInboxActionId, { inbox: inboxPayload() });
    InboxActions.setActiveDeviceBoxId(100);
    alt.dispatch(fetchContainerActionId, {
      isLatestContainerRequest: true,
      ...response(100, 1), containerId: 100, currentContainerPage: 1,
    });
    fetchContainer = sinon.stub(InboxFetcher, 'fetchInboxByContainer');
  });

  afterEach(() => {
    sinon.restore();
    alt.recycle(LoadingStore);
  });

  it('keeps page 3 when an older page-2 response arrives last', async () => {
    const older = sinon.promise();
    const newer = sinon.promise();
    fetchContainer.onFirstCall().returns(older);
    fetchContainer.onSecondCall().returns(newer);
    LoadingActions.start();
    InboxActions.fetchInboxContainer(100, 2);
    InboxActions.fetchInboxContainer(100, 3);

    expect(LoadingStore.getState().loading).toBe(true);
    newer.resolve(response(100, 3));
    await flushRequests();
    expect(LoadingStore.getState().loading).toBe(false);
    expect(InboxStore.getState().inbox.children[0].datasetPage).toBe(3);
    older.resolve(response(100, 2));
    await flushRequests();

    expect(InboxStore.getState().inbox.children[0].datasetPage).toBe(3);
    expect(InboxStore.getState().inbox.children[0].children).toEqual([dataset(103)]);
  });

  it('stops loading without changing folder data when a container request fails', async () => {
    const pending = sinon.promise();
    fetchContainer.returns(pending);
    sinon.stub(console, 'log');
    const before = InboxStore.getState();
    LoadingActions.start();
    InboxActions.fetchInboxContainer(100, 2);
    expect(LoadingStore.getState().loading).toBe(true);

    pending.reject(new Error('Container fetch failed'));
    await flushRequests();

    expect(LoadingStore.getState().loading).toBe(false);
    expect(InboxStore.getState()).toEqual(before);
  });

  [false, true].forEach((newerFailsFirst) => {
    it(`stops loading when the newer request fails ${newerFailsFirst ? 'before' : 'after'} the older response is dropped`, async () => {
      const older = sinon.promise();
      const newer = sinon.promise();
      fetchContainer.onFirstCall().returns(older);
      fetchContainer.onSecondCall().returns(newer);
      sinon.stub(console, 'log');
      const before = InboxStore.getState();
      LoadingActions.start();
      InboxActions.fetchInboxContainer(100, 2);
      InboxActions.fetchInboxContainer(100, 3);
      expect(LoadingStore.getState().loading).toBe(true);

      const settleOlder = () => older.resolve(response(100, 2));
      const settleNewer = () => newer.reject(new Error('Container fetch failed'));
      (newerFailsFirst ? settleNewer : settleOlder)();
      await flushRequests();
      expect(LoadingStore.getState().loading).toBe(false);
      (newerFailsFirst ? settleOlder : settleNewer)();
      await flushRequests();

      expect(LoadingStore.getState().loading).toBe(false);
      expect(InboxStore.getState()).toEqual(before);
    });
  });

  it('ignores an older response even when both requests target the same page', async () => {
    const older = sinon.promise();
    const newer = sinon.promise();
    fetchContainer.onFirstCall().returns(older);
    fetchContainer.onSecondCall().returns(newer);
    InboxActions.fetchInboxContainer(100, 2);
    InboxActions.fetchInboxContainer(100, 2);

    older.resolve(response(100, 2));
    await flushRequests();
    expect(InboxStore.getState().inbox.children[0].datasetPage).toBe(1);
    newer.resolve(response(100, 2));
    await flushRequests();

    expect(InboxStore.getState().inbox.children[0].datasetPage).toBe(2);
    expect(InboxStore.getState().inbox.children[0].children).toEqual([dataset(102)]);
  });

  [null, -1, 200].forEach((selection) => {
    it(`preserves selection ${selection} when a previous folder response arrives`, async () => {
      const pending = sinon.promise();
      fetchContainer.returns(pending);
      LoadingActions.start();
      InboxActions.fetchInboxContainer(100, 2);
      InboxActions.setActiveDeviceBoxId(selection);
      const before = InboxStore.getState();
      expect(LoadingStore.getState().loading).toBe(true);

      pending.resolve(response(100, 2));
      await flushRequests();

      expect(LoadingStore.getState().loading).toBe(false);
      expect(InboxStore.getState()).toEqual(before);
      expect(InboxStore.getState().activeDeviceBoxId).toBe(selection);
      expect(InboxStore.getState().inbox.children[0].datasetPage).toBe(1);
    });
  });

  it('ignores a pending response after the same loaded folder is collapsed and reopened', async () => {
    const pending = sinon.promise();
    fetchContainer.returns(pending);
    InboxActions.fetchInboxContainer(100, 2);
    InboxActions.setActiveDeviceBoxId(null);
    InboxActions.setActiveDeviceBoxId(100);

    pending.resolve(response(100, 2));
    await flushRequests();

    expect(InboxStore.getState().activeDeviceBoxId).toBe(100);
    expect(InboxStore.getState().inbox.children[0].datasetPage).toBe(1);
    expect(InboxStore.getState().inbox.children[0].children).toEqual([dataset(101)]);
  });

  it('accepts the newest response when switching to another folder', async () => {
    const older = sinon.promise();
    const newer = sinon.promise();
    fetchContainer.onFirstCall().returns(older);
    fetchContainer.onSecondCall().returns(newer);
    InboxActions.fetchInboxContainer(100, 2);
    InboxActions.setActiveDeviceBoxId(200);
    InboxActions.fetchInboxContainer(200, 1);

    newer.resolve(response(200, 1, 1));
    await flushRequests();
    older.resolve(response(100, 2));
    await flushRequests();

    expect(InboxStore.getState().activeDeviceBoxId).toBe(200);
    expect(InboxStore.getState().inbox.children[1].datasetPage).toBe(1);
    expect(InboxStore.getState().inbox.children[1].children).toEqual([dataset(201)]);
  });

  it('keeps an in-flight response for one folder when another folder is fetched', async () => {
    const folderA = sinon.promise();
    const folderB = sinon.promise();
    fetchContainer.onFirstCall().returns(folderA);
    fetchContainer.onSecondCall().returns(folderB);
    InboxActions.setActiveDeviceBoxId(200);
    InboxActions.fetchInboxContainer(100, 2);
    InboxActions.fetchInboxContainer(200, 1);

    folderB.resolve(response(200, 1, 1, 80));
    await flushRequests();
    expect(InboxStore.getState().inbox.inbox_count).toBe(80);
    folderA.resolve(response(100, 2, 80, 81));
    await flushRequests();

    expect(InboxStore.getState().inbox.children[0].datasetPage).toBe(2);
    expect(InboxStore.getState().inbox.children[0].children).toEqual([dataset(102)]);
    expect(InboxStore.getState().activeDeviceBoxId).toBe(200);
    expect(InboxStore.getState().inbox.children[1].datasetPage).toBe(1);
    expect(InboxStore.getState().inbox.inbox_count).toBe(80);
    expect(InboxStore.getState().numberOfAttachments).toBe(80);
  });

  it('preserves the shared count when an older cross-folder response arrives first', async () => {
    const folderA = sinon.promise();
    const folderB = sinon.promise();
    fetchContainer.onFirstCall().returns(folderA);
    fetchContainer.onSecondCall().returns(folderB);
    InboxActions.setActiveDeviceBoxId(200);
    InboxActions.fetchInboxContainer(100, 2);
    InboxActions.fetchInboxContainer(200, 1);

    folderA.resolve(response(100, 2, 80, 81));
    await flushRequests();

    expect(InboxStore.getState().inbox.children[0].datasetPage).toBe(2);
    expect(InboxStore.getState().activeDeviceBoxId).toBe(200);
    expect(InboxStore.getState().inbox.children[1].datasetPage || 1).toBe(1);
    expect(InboxStore.getState().inbox.inbox_count).toBe(80);
    folderB.resolve(response(200, 1, 1, 79));
    await flushRequests();

    expect(InboxStore.getState().inbox.inbox_count).toBe(79);
    expect(InboxStore.getState().numberOfAttachments).toBe(79);
  });

  [false, true].forEach((deletionRefetchStartsLast) => {
    const order = deletionRefetchStartsLast ? 'after' : 'before';
    it(`keeps B selected when A's deletion refetch starts ${order} B's refresh`, async () => {
      alt.dispatch(fetchContainerActionId, {
        isLatestContainerRequest: true,
        ...response(100, 2, 36, 81), containerId: 100, currentContainerPage: 2,
      });
      InboxActions.setActiveDeviceBoxId(200);
      alt.dispatch(fetchContainerActionId, {
        isLatestContainerRequest: true,
        ...response(200, 2, 36, 81), containerId: 200, currentContainerPage: 2,
      });
      const folderA = sinon.promise();
      const folderB = sinon.promise();
      fetchContainer.withArgs(100, 1).returns(folderA);
      fetchContainer.withArgs(200, 2).returns(folderB);

      if (deletionRefetchStartsLast) InboxActions.fetchInboxContainer(200, 2);
      alt.dispatch(InboxActions.deleteContainer.id, { id: 102 });
      if (!deletionRefetchStartsLast) InboxActions.fetchInboxContainer(200, 2);
      sinon.assert.calledTwice(fetchContainer);
      folderB.resolve(response(200, 2, 36, deletionRefetchStartsLast ? 81 : 80));
      await flushRequests();

      expect(InboxStore.getState().activeDeviceBoxId).toBe(200);
      expect(InboxStore.getState().inbox.children[1].datasetPage).toBe(2);
      expect(InboxStore.getState().inbox.inbox_count).toBe(deletionRefetchStartsLast ? 81 : 80);
      folderA.resolve(response(100, 1, 35, deletionRefetchStartsLast ? 80 : 81));
      await flushRequests();

      expect(InboxStore.getState().inbox.children[0].children_count).toBe(35);
      expect(InboxStore.getState().inbox.children[0].datasetPage).toBe(1);
      expect(InboxStore.getState().inbox.children[0].children).toEqual([dataset(101)]);
      expect(InboxStore.getState().activeDeviceBoxId).toBe(200);
      expect(InboxStore.getState().inbox.children[1].datasetPage).toBe(2);
      expect(InboxStore.getState().inbox.inbox_count).toBe(80);
      expect(InboxStore.getState().numberOfAttachments).toBe(80);
    });
  });

  it('keeps the sort reset when an older page response arrives before the inbox refresh', async () => {
    const olderPage = sinon.promise();
    const sortedInbox = sinon.promise();
    const firstPage = sinon.promise();
    fetchContainer.onFirstCall().returns(olderPage);
    fetchContainer.onSecondCall().returns(firstPage);
    sinon.stub(UserStore, 'getState').returns({ profile: { data: { filters: {} } } });
    sinon.stub(InboxFetcher, 'fetchInbox').returns(sortedInbox);
    InboxActions.fetchInboxContainer(100, 2);
    InboxActions.changeInboxFilter({ name: 'inbox', sort: 'created_at' });

    olderPage.resolve(response(100, 2));
    await flushRequests();
    expect(InboxStore.getState().inbox.children[0].datasetPage).toBe(2);
    sortedInbox.resolve({ inbox: inboxPayload() });
    await flushRequests();

    sinon.assert.calledWithExactly(fetchContainer, 100, 1);
    firstPage.resolve(response(100, 1));
    await flushRequests();

    expect(InboxStore.getState().activeDeviceBoxId).toBe(100);
    expect(InboxStore.getState().inbox.children[0].datasetPage).toBe(1);
    expect(InboxStore.getState().inbox.children[0].children).toEqual([dataset(101)]);
  });

  it('ignores a deleted selected folder response before attempting a page clamp', async () => {
    const pending = sinon.promise();
    fetchContainer.returns(pending);
    InboxActions.fetchInboxContainer(100, 3);
    alt.dispatch(InboxActions.deleteContainer.id, { id: 100 });

    pending.resolve(response(100, 3, 35, 999));
    await flushRequests();

    expect(InboxStore.getState().activeDeviceBoxId).toBe(null);
    expect(InboxStore.getState().inbox.children.map((box) => box.id)).toEqual([200]);
    expect(InboxStore.getState().inbox.inbox_count).toBe(80);
    expect(InboxStore.getState().numberOfAttachments).toBe(80);
    sinon.assert.calledOnceWithExactly(fetchContainer, 100, 3);
  });

  it('ignores a deleted inactive folder response without changing the selected folder or count', async () => {
    InboxActions.setActiveDeviceBoxId(200);
    const pending = sinon.promise();
    fetchContainer.returns(pending);
    InboxActions.fetchInboxContainer(100, 2);
    alt.dispatch(InboxActions.deleteContainer.id, { id: 100 });

    pending.resolve(response(100, 2, 80, 999));
    await flushRequests();

    expect(InboxStore.getState().activeDeviceBoxId).toBe(200);
    expect(InboxStore.getState().inbox.children[0].datasetPage || 1).toBe(1);
    expect(InboxStore.getState().inbox.children.map((box) => box.id)).toEqual([200]);
    expect(InboxStore.getState().inbox.children[0].children).toEqual([dataset(201)]);
    expect(InboxStore.getState().inbox.inbox_count).toBe(80);
    expect(InboxStore.getState().numberOfAttachments).toBe(80);
    sinon.assert.calledOnceWithExactly(fetchContainer, 100, 2);
  });

  it('still loads the clamped page when the latest response reports a smaller folder', async () => {
    const requested = sinon.promise();
    const clamped = sinon.promise();
    fetchContainer.onFirstCall().returns(requested);
    fetchContainer.onSecondCall().returns(clamped);
    InboxActions.fetchInboxContainer(100, 3);

    requested.resolve(response(100, 3, 70));
    await flushRequests();
    sinon.assert.calledWithExactly(fetchContainer, 100, 2);
    clamped.resolve(response(100, 2, 70));
    await flushRequests();

    expect(InboxStore.getState().activeDeviceBoxId).toBe(100);
    expect(InboxStore.getState().inbox.children[0].children_count).toBe(70);
    expect(InboxStore.getState().inbox.children[0].datasetPage).toBe(2);
  });
});
