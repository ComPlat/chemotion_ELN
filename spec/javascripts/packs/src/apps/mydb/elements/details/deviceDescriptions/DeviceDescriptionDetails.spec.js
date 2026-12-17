import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { afterEach, beforeEach, describe, it } from 'mocha';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { applySnapshot, getSnapshot } from 'mobx-state-tree';
// Initialize the root store before the model/component graph's circular imports.
import { rootStore } from 'src/stores/mobx/RootStore';
import DeviceDescriptionDetails from 'src/apps/mydb/elements/details/deviceDescriptions/DeviceDescriptionDetails';
import DeviceDescription from 'src/models/DeviceDescription';
import ApiClient from 'src/api_clients/ChemotionApiClient';
import AttachmentFetcher from 'src/fetchers/AttachmentFetcher';
import DetailActions from 'src/stores/alt/actions/DetailActions';
import ElementActions from 'src/stores/alt/actions/ElementActions';
import LoadingActions from 'src/stores/alt/actions/LoadingActions';
import ElementStore from 'src/stores/alt/stores/ElementStore';
import UIStore from 'src/stores/alt/stores/UIStore';
import UserStore from 'src/stores/alt/stores/UserStore';

configure({ adapter: new Adapter() });

describe('DeviceDescriptionDetails saves', () => {
  const store = rootStore.deviceDescriptions;
  let previousStore;
  let device;
  let wrapper;
  let post;
  let close;
  let navigate;

  beforeEach(() => {
    previousStore = getSnapshot(store);
    device = DeviceDescription.buildEmpty(1);
    device.name = 'Unsaved instrument';
    device.software = [{ name: 'Control software', installed: '2026-12-11', deactivated: null }];
    store.setDeviceDescription(device, true);
    device = store.device_description;
    sinon.stub(UIStore, 'getState').returns({ currentCollection: { id: 1 } });
    sinon.stub(UserStore, 'getState').returns({ currentUser: { matrix: {} } });
    sinon.stub(LoadingActions, 'start');
    sinon.stub(LoadingActions, 'stop');
    close = sinon.stub(DetailActions, 'close');
    sinon.stub(ElementStore.StoreModel.prototype, 'handleRefreshElements');
    navigate = sinon.stub(ElementStore.StoreModel.prototype, 'navigateToNewElement');
    sinon.stub(AttachmentFetcher, 'uploadNewAttachmentsForContainer').resolves();
    sinon.stub(AttachmentFetcher, 'updateAttachables').resolves();
    post = sinon.stub(ApiClient, 'postJson');
    sinon.stub(console, 'log');
    wrapper = shallow(<DeviceDescriptionDetails />);
  });

  afterEach(() => {
    if (wrapper) wrapper.unmount();
    applySnapshot(store, previousStore);
    sinon.restore();
  });

  it('keeps the draft open until creation succeeds, then closes it before navigating to the saved device', async () => {
    let finishCreate;
    post.returns(new Promise((resolve) => { finishCreate = resolve; }));

    wrapper.prop('onSave')();
    await new Promise((resolve) => setTimeout(resolve, 0));

    sinon.assert.calledOnceWithExactly(post, '/api/v1/device_descriptions', {
      body: { ...device, device_image_identifier: null },
    });
    sinon.assert.notCalled(close);
    sinon.assert.notCalled(navigate);

    finishCreate({ device_description: { id: 42, type: 'device_description', name: device.name } });
    await new Promise((resolve) => setTimeout(resolve, 0));

    sinon.assert.calledOnceWithExactly(close, device, true);
    sinon.assert.calledOnce(navigate);
    expect(navigate.firstCall.args[0].id).toBe(42);
    sinon.assert.callOrder(post, close, navigate);
  });

  [
    ['a date validation response', () => post.resolves({ error: 'software[0][installed] is invalid' })],
    ['a rejected request', () => post.rejects(new Error('Network failed'))],
  ].forEach(([failure, failRequest]) => {
    it(`preserves the new device's input after ${failure}`, async () => {
      failRequest();
      const originalSoftware = device.software;

      wrapper.prop('onSave')();
      await new Promise((resolve) => setTimeout(resolve, 0));

      sinon.assert.calledOnce(post);
      sinon.assert.notCalled(close);
      sinon.assert.notCalled(navigate);
      sinon.assert.calledOnce(LoadingActions.stop);
      expect(store.device_description).toBe(device);
      expect(store.device_description.name).toBe('Unsaved instrument');
      expect(store.device_description.software).toBe(originalSoftware);
      expect(store.device_description.isNew).toBe(true);
    });
  });

  it('sends an existing device to the update action without closing it', () => {
    store.setDeviceDescription(new DeviceDescription({ ...device, id: 42, is_new: false }), true);
    device = store.device_description;
    wrapper.unmount();
    wrapper = shallow(<DeviceDescriptionDetails />);
    const update = sinon.stub(ElementActions, 'updateDeviceDescription');

    wrapper.prop('onSave')();

    sinon.assert.calledOnceWithExactly(update, device);
    sinon.assert.notCalled(post);
    sinon.assert.notCalled(close);
    expect(store.saved_current_device_description_id).toBe('42');
  });
});
