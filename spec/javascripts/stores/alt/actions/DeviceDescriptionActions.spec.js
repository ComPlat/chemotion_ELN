import expect from 'expect';
import sinon from 'sinon';
import { afterEach, beforeEach, describe, it } from 'mocha';
import toast from 'react-hot-toast';
// Initialize the existing circular model imports before loading the actions.
import 'src/stores/mobx/RootStore';
import alt from 'src/stores/alt/alt';
import ElementActions from 'src/stores/alt/actions/ElementActions';
import DetailActions from 'src/stores/alt/actions/DetailActions';
import LoadingActions from 'src/stores/alt/actions/LoadingActions';
import ApiClient from 'src/api_clients/ChemotionApiClient';
import AttachmentFetcher from 'src/fetchers/AttachmentFetcher';
import AnnotationsFetcher from 'src/fetchers/AnnotationsFetcher';
import DeviceDescriptionFetcher from 'src/fetchers/DeviceDescriptionFetcher';
import DeviceDescription from 'src/models/DeviceDescription';

describe('Device description create recovery', () => {
  let sandbox;
  let device;
  let containerUpload;
  let post;
  let upload;
  let get;
  let dispatch;
  let close;
  let stop;
  let notify;

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    device = DeviceDescription.buildEmpty(1);
    device.attachments = [{ id: 'pending', identifier: 'pending', is_new: true, file: { type: 'image/png' } }];
    device.device_image_identifier = 'pending';
    containerUpload = sandbox.stub(AttachmentFetcher, 'uploadNewAttachmentsForContainer').resolves();
    post = sandbox.stub(ApiClient, 'postJson').resolves({
      device_description: {
        id: 200, type: 'device_description', name: 'Saved device', device_image_identifier: 'pending', attachments: [],
      },
    });
    upload = sandbox.stub(AttachmentFetcher, 'updateAttachables').resolves();
    get = sandbox.stub(ApiClient, 'getJson').resolves({
      device_description: {
        id: 200, type: 'device_description', device_image_identifier: 'pending',
        attachments: [{ id: 301, identifier: 'pending', content_type: 'image/png' }],
      },
    });
    // Capture the real action payload without running the router or refreshing lists.
    dispatch = sandbox.stub(alt, 'dispatch');
    close = sandbox.stub(DetailActions, 'close');
    stop = sandbox.stub(LoadingActions, 'stop');
    notify = sandbox.stub(toast, 'error');
    sandbox.stub(console, 'log');
  });

  afterEach(() => sandbox.restore());

  ['attachment upload', 'record refresh', 'synchronous attachment processing'].forEach((stage) => {
    it(`hands off the saved device before reporting failure during ${stage}`, async () => {
      const error = new Error(`${stage} failed`);
      if (stage === 'record refresh') get.rejects(error);
      else if (stage === 'synchronous attachment processing') upload.throws(error);
      else upload.rejects(error);

      await ElementActions.createDeviceDescription(device);

      sinon.assert.calledOnce(dispatch);
      const saved = dispatch.firstCall.args[1];
      expect(saved).toBeInstanceOf(DeviceDescription);
      expect(saved.id).toBe(200);
      expect(saved.isNew).toBe(false);
      expect(saved.name).toBe('Saved device');
      expect(saved.device_image_identifier).toBe('pending');
      sinon.assert.calledOnceWithExactly(dispatch, ElementActions.createDeviceDescription.id,
        saved, ElementActions.createDeviceDescription.data);
      sinon.assert.calledOnceWithExactly(close, device, true);
      sinon.assert.callOrder(post, upload, close, dispatch, notify);
      sinon.assert.calledOnce(notify);
      expect(notify.firstCall.args[0]).toContain('The device was saved.');
      expect(notify.firstCall.args[0]).toContain(error.message);
      expect(notify.firstCall.args[1].duration).toBe(Infinity);
      sinon.assert.calledOnce(stop);
      sinon.assert.calledOnce(post);
    });
  });

  ['container upload', 'device creation'].forEach((stage) => {
    it(`keeps the original form open when ${stage} fails before a saved ID exists`, async () => {
      const originalId = device.id;
      const pendingImage = device.imageAttachment;
      const error = new Error(`${stage} failed`);
      if (stage === 'container upload') containerUpload.rejects(error);
      else post.rejects(error);

      await ElementActions.createDeviceDescription(device);

      sinon.assert.notCalled(close);
      sinon.assert.notCalled(dispatch);
      sinon.assert.notCalled(upload);
      sinon.assert.notCalled(get);
      sinon.assert.notCalled(notify);
      sinon.assert.calledOnce(stop);
      expect(device.id).toBe(originalId);
      expect(device.isNew).toBe(true);
      expect(device.imageAttachment).toBe(pendingImage);
    });
  });

  it('still hands off the refreshed device after a successful attachment upload', async () => {
    await ElementActions.createDeviceDescription(device);

    sinon.assert.callOrder(post, upload, get, close, dispatch);
    sinon.assert.calledOnceWithExactly(close, device, true);
    const saved = dispatch.firstCall.args[1];
    expect(saved.id).toBe(200);
    expect(saved.isNew).toBe(false);
    expect(saved.imageAttachment.id).toBe(301);
    sinon.assert.notCalled(notify);
  });

  it('updates the recovered device using its server ID without creating another device', async () => {
    upload.onFirstCall().rejects(new Error('Upload failed'));
    sandbox.stub(AnnotationsFetcher, 'updateAnnotations').resolves();
    const put = sandbox.stub(ApiClient, 'putJson').resolves({
      device_description: { id: 200, type: 'device_description', name: 'Updated device', attachments: [] },
    });

    await ElementActions.createDeviceDescription(device);
    const saved = dispatch.firstCall.args[1];
    expect(saved.isNew).toBe(false);
    saved.name = 'Updated device';
    const updated = await DeviceDescriptionFetcher.updateDeviceDescription(saved);

    sinon.assert.calledOnce(post);
    sinon.assert.calledOnceWithExactly(put, '/api/v1/device_descriptions/200', {
      body: { ...saved, device_image_identifier: null },
    });
    expect(updated.id).toBe(200);
    expect(updated.name).toBe('Updated device');
  });
});
