import expect from 'expect';
import sinon from 'sinon';
import { afterEach, beforeEach, describe, it } from 'mocha';
import ApiClient from 'src/api_clients/ChemotionApiClient';
import AttachmentFetcher from 'src/fetchers/AttachmentFetcher';
import AnnotationsFetcher from 'src/fetchers/AnnotationsFetcher';
import DeviceDescriptionFetcher from 'src/fetchers/DeviceDescriptionFetcher';
import DeviceDescription from 'src/models/DeviceDescription';

describe('DeviceDescriptionFetcher attachment saves', () => {
  let sandbox;
  let device;
  let post;
  let upload;
  let get;
  const savedImage = { id: 301, content_type: 'image/png', filename: 'device.png', thumb: true };

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    device = DeviceDescription.buildEmpty(1);
    sandbox.stub(AttachmentFetcher, 'uploadNewAttachmentsForContainer').resolves();
    upload = sandbox.stub(AttachmentFetcher, 'updateAttachables').resolves();
    post = sandbox.stub(ApiClient, 'postJson').resolves({
      device_description: { id: 200, type: 'device_description', attachments: [] },
    });
    get = sandbox.stub(ApiClient, 'getJson').resolves({
      device_description: { id: 200, type: 'device_description', attachments: [savedImage] },
    });
  });

  afterEach(() => sandbox.restore());

  it('waits for new attachments before fetching the device with its saved image', async () => {
    const pending = { id: 'pending', is_new: true, file: { type: 'image/png' } };
    device.attachments = [pending];
    let finishUpload;
    upload.callsFake(() => new Promise((resolve) => { finishUpload = resolve; }));
    const creating = DeviceDescriptionFetcher.createDeviceDescription(device);
    await new Promise((resolve) => setTimeout(resolve, 0));

    sinon.assert.notCalled(get);
    finishUpload();
    const saved = await creating;

    sinon.assert.calledOnceWithExactly(upload, [pending], 'DeviceDescription', 200, []);
    sinon.assert.calledOnceWithExactly(get, '/api/v1/device_descriptions/200');
    sinon.assert.callOrder(post, upload, get);
    expect(saved).toBeInstanceOf(DeviceDescription);
    expect(saved.imageAttachment).toEqual(savedImage);
  });

  it('uses the creation response without an extra fetch when there are no new attachments', async () => {
    const saved = await DeviceDescriptionFetcher.createDeviceDescription(device);

    sinon.assert.notCalled(get);
    expect(saved.id).toBe(200);
    expect(saved.previewAttachment).toBeUndefined();
  });

  it('does not upload or refetch an image deleted before the first save', async () => {
    device.attachments = [{ id: 'deleted', is_new: true, is_deleted: true, file: { type: 'image/png' } }];
    await DeviceDescriptionFetcher.createDeviceDescription(device);

    sinon.assert.calledOnceWithExactly(upload, [], 'DeviceDescription', 200, []);
    sinon.assert.notCalled(get);
  });

  it('propagates rejected uploads without fetching stale preview data or dropping the local image', async () => {
    const pending = { id: 'pending', is_new: true, file: { type: 'image/png' } };
    device.attachments = [pending];
    upload.rejects(new Error('Upload failed'));

    await expect(DeviceDescriptionFetcher.createDeviceDescription(device)).rejects.toThrow('Upload failed');

    sinon.assert.notCalled(get);
    expect(device.imageAttachment).toBe(pending);
  });

  it('uploads additions and deletions before updating an existing device and returns the new image', async () => {
    device.id = 200;
    const pending = { id: 'pending', is_new: true, file: { type: 'image/png' } };
    const deleted = { id: 302, is_deleted: true, content_type: 'image/jpeg' };
    device.attachments = [deleted, pending];
    const annotations = sandbox.stub(AnnotationsFetcher, 'updateAnnotations').resolves();
    const put = sandbox.stub(ApiClient, 'putJson').resolves({
      device_description: { id: 200, type: 'device_description', attachments: [savedImage] },
    });

    const saved = await DeviceDescriptionFetcher.updateDeviceDescription(device);

    sinon.assert.calledOnceWithExactly(upload, [pending], 'DeviceDescription', 200, [deleted]);
    sinon.assert.callOrder(upload, annotations, put);
    sinon.assert.notCalled(get);
    expect(saved.imageAttachment).toEqual(savedImage);
    expect(saved.updated).toBe(true);
  });
});
