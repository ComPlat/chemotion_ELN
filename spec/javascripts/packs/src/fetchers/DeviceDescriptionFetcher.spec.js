import expect from 'expect';
import sinon from 'sinon';
import { afterEach, beforeEach, describe, it } from 'mocha';
import ApiClient from 'src/api_clients/ChemotionApiClient';
import AttachmentFetcher from 'src/fetchers/AttachmentFetcher';
import AnnotationsFetcher from 'src/fetchers/AnnotationsFetcher';
import DeviceDescriptionFetcher from 'src/fetchers/DeviceDescriptionFetcher';
import GenericElsFetcher from 'src/fetchers/GenericElsFetcher';
import DeviceDescription from 'src/models/DeviceDescription';

describe('DeviceDescriptionFetcher attachment saves', () => {
  let sandbox;
  let device;
  let post;
  let containerUpload;
  let upload;
  let get;
  const savedImage = {
    id: 301, identifier: 'pending', content_type: 'image/png', filename: 'device.png', thumb: true,
  };

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    device = DeviceDescription.buildEmpty(1);
    device.device_image_identifier = 'pending';
    containerUpload = sandbox.stub(AttachmentFetcher, 'uploadNewAttachmentsForContainer').resolves();
    upload = sandbox.stub(AttachmentFetcher, 'updateAttachables').resolves();
    post = sandbox.stub(ApiClient, 'postJson').resolves({
      device_description: { id: 200, type: 'device_description', device_image_identifier: 'pending', attachments: [] },
    });
    get = sandbox.stub(ApiClient, 'getJson').resolves({
      device_description: {
        id: 200, type: 'device_description', device_image_identifier: 'pending', attachments: [savedImage],
      },
    });
  });

  afterEach(() => sandbox.restore());

  it('waits for new attachments before fetching the device with its saved image', async () => {
    const pending = { id: 'pending', identifier: 'pending', is_new: true, file: { type: 'image/png' } };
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
    expect(post.firstCall.args[1].body.device_image_identifier).toBe('pending');
    expect(saved.device_image_identifier).toBe('pending');
  });

  it('uses the creation response without an extra fetch when there are no new attachments', async () => {
    const saved = await DeviceDescriptionFetcher.createDeviceDescription(device);

    sinon.assert.notCalled(get);
    expect(saved.id).toBe(200);
    expect(saved.previewAttachment).toBeUndefined();
  });

  it('clears the saved image identifier when its pending upload was deleted before the first save', async () => {
    device.attachments = [{
      id: 'pending', identifier: 'pending', is_new: true, is_deleted: true, file: { type: 'image/png' },
    }];
    await DeviceDescriptionFetcher.createDeviceDescription(device);

    sinon.assert.calledOnceWithExactly(upload, [], 'DeviceDescription', 200, []);
    sinon.assert.notCalled(get);
    expect(post.firstCall.args[1].body.device_image_identifier).toBe(null);
    expect(device.device_image_identifier).toBe('pending');
    expect(device.attachments[0].is_deleted).toBe(true);
  });

  it('includes the saved device when attachment uploads fail after creation', async () => {
    const pending = { id: 'pending', identifier: 'pending', is_new: true, file: { type: 'image/png' } };
    device.attachments = [pending];
    const uploadError = new Error('Upload failed');
    upload.rejects(uploadError);

    const error = await DeviceDescriptionFetcher.createDeviceDescription(device).catch((failure) => failure);

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe('Upload failed');
    expect(error.cause).toBe(uploadError);
    expect(error.savedDeviceDescription).toBeInstanceOf(DeviceDescription);
    expect(error.savedDeviceDescription.id).toBe(200);
    expect(error.savedDeviceDescription.isNew).toBe(false);
    sinon.assert.notCalled(get);
    expect(device.imageAttachment).toBe(pending);
  });

  it('includes the saved device when refreshing uploaded attachments fails', async () => {
    device.attachments = [{ id: 'pending', is_new: true, file: { type: 'image/png' } }];
    get.rejects(new Error('Refresh failed'));

    const error = await DeviceDescriptionFetcher.createDeviceDescription(device).catch((failure) => failure);

    expect(error.message).toBe('Refresh failed');
    expect(error.savedDeviceDescription.id).toBe(200);
    expect(error.savedDeviceDescription.isNew).toBe(false);
    sinon.assert.callOrder(post, upload, get);
  });

  it('includes the saved device when attachment processing throws synchronously', async () => {
    upload.throws(new Error('Invalid attachment'));

    const error = await DeviceDescriptionFetcher.createDeviceDescription(device).catch((failure) => failure);

    expect(error.message).toBe('Invalid attachment');
    expect(error.savedDeviceDescription.id).toBe(200);
    sinon.assert.notCalled(get);
  });

  it('keeps container upload failures distinct from failures after creation', async () => {
    const uploadError = new Error('Container upload failed');
    containerUpload.rejects(uploadError);

    const error = await DeviceDescriptionFetcher.createDeviceDescription(device).catch((failure) => failure);

    expect(error).toBe(uploadError);
    expect(error.savedDeviceDescription).toBeUndefined();
    sinon.assert.notCalled(post);
    sinon.assert.notCalled(upload);
    expect(device.isNew).toBe(true);
  });

  it('keeps rejected creation requests distinct from failures after creation', async () => {
    const createError = new Error('Create failed');
    post.rejects(createError);

    const error = await DeviceDescriptionFetcher.createDeviceDescription(device).catch((failure) => failure);

    expect(error).toBe(createError);
    expect(error.savedDeviceDescription).toBeUndefined();
    sinon.assert.notCalled(upload);
    sinon.assert.notCalled(get);
    expect(device.isNew).toBe(true);
  });

  it('uploads additions and deletions before updating an existing device and returns the new image', async () => {
    device.id = 200;
    const pending = { id: 'pending', identifier: 'pending', is_new: true, file: { type: 'image/png' } };
    const deleted = { id: 302, is_deleted: true, content_type: 'image/jpeg' };
    device.attachments = [deleted, pending];
    const annotations = sandbox.stub(AnnotationsFetcher, 'updateAnnotations').resolves();
    const put = sandbox.stub(ApiClient, 'putJson').resolves({
      device_description: {
        id: 200, type: 'device_description', device_image_identifier: 'pending', attachments: [savedImage],
      },
    });

    const saved = await DeviceDescriptionFetcher.updateDeviceDescription(device);

    sinon.assert.calledOnceWithExactly(upload, [pending], 'DeviceDescription', 200, [deleted]);
    sinon.assert.callOrder(upload, annotations, put);
    sinon.assert.notCalled(get);
    expect(saved.imageAttachment).toEqual(savedImage);
    expect(put.firstCall.args[1].body.device_image_identifier).toBe('pending');
    expect(saved.updated).toBe(true);
  });

  [true, false].forEach((deleted) => {
    it(`clears a ${deleted ? 'deleted' : 'missing'} selection without promoting a screenshot`, async () => {
      device.id = 200;
      const photo = { ...savedImage, is_deleted: true };
      const screenshot = { id: 302, identifier: 'screenshot', content_type: 'image/png' };
      device.attachments = deleted ? [photo, screenshot] : [screenshot];
      sandbox.stub(AnnotationsFetcher, 'updateAnnotations').resolves();
      const put = sandbox.stub(ApiClient, 'putJson').resolves({
        device_description: {
          id: 200, type: 'device_description', device_image_identifier: null, attachments: [screenshot],
        },
      });

      const saved = await DeviceDescriptionFetcher.updateDeviceDescription(device);

      expect(put.firstCall.args[1].body.device_image_identifier).toBe(null);
      sinon.assert.calledOnceWithExactly(upload, [], 'DeviceDescription', 200, deleted ? [photo] : []);
      expect(saved.device_image_identifier).toBe(null);
      expect(saved.imageAttachment).toBeUndefined();
      expect(saved.attachments).toEqual([screenshot]);
      expect(device.device_image_identifier).toBe('pending');
    });
  });

  it('preserves the selected image when deletion is undone before saving', async () => {
    device.id = 200;
    const photo = { ...savedImage, is_deleted: true };
    device.attachments = [photo];
    photo.is_deleted = false;
    sandbox.stub(AnnotationsFetcher, 'updateAnnotations').resolves();
    const put = sandbox.stub(ApiClient, 'putJson').resolves({
      device_description: {
        id: 200, type: 'device_description', device_image_identifier: 'pending', attachments: [savedImage],
      },
    });

    const saved = await DeviceDescriptionFetcher.updateDeviceDescription(device);

    expect(put.firstCall.args[1].body.device_image_identifier).toBe('pending');
    sinon.assert.calledOnceWithExactly(upload, [], 'DeviceDescription', 200, []);
    expect(saved.imageAttachment).toEqual(savedImage);
  });

  it('keeps a replacement selected when the old image deletion is undone', async () => {
    device.id = 200;
    const original = { id: 302, identifier: 'original', content_type: 'image/jpeg', is_deleted: false };
    const replacement = { id: 'pending', identifier: 'pending', is_new: true, file: { type: 'image/png' } };
    device.attachments = [original, replacement];
    sandbox.stub(AnnotationsFetcher, 'updateAnnotations').resolves();
    const put = sandbox.stub(ApiClient, 'putJson').resolves({
      device_description: {
        id: 200, type: 'device_description', device_image_identifier: 'pending', attachments: [original, savedImage],
      },
    });

    const saved = await DeviceDescriptionFetcher.updateDeviceDescription(device);

    expect(put.firstCall.args[1].body.device_image_identifier).toBe('pending');
    sinon.assert.calledOnceWithExactly(upload, [replacement], 'DeviceDescription', 200, []);
    expect(saved.imageAttachment).toEqual(savedImage);
  });

  it('keeps the editor selection available for undo after an update fails', async () => {
    device.id = 200;
    const photo = { ...savedImage, is_deleted: true };
    device.attachments = [photo];
    sandbox.stub(AnnotationsFetcher, 'updateAnnotations').resolves();
    const put = sandbox.stub(ApiClient, 'putJson').rejects(new Error('Save failed'));

    await expect(DeviceDescriptionFetcher.updateDeviceDescription(device)).rejects.toThrow('Save failed');

    expect(put.firstCall.args[1].body.device_image_identifier).toBe(null);
    expect(device.device_image_identifier).toBe('pending');
    expect(photo.is_deleted).toBe(true);
    photo.is_deleted = false;
    expect(device.imageAttachment).toBe(photo);
  });
});

describe('DeviceDescriptionFetcher segment upload fields', () => {
  let sandbox;
  let device;
  let genericUpload;
  let get;
  const segmentWithFile = { segment_klass_id: 7, files: [{ uid: 'u1', file: { name: 'spec.pdf' } }] };
  const savedJson = { device_description: { id: 200, type: 'device_description', attachments: [] } };

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    device = DeviceDescription.buildEmpty(1);
    sandbox.stub(AttachmentFetcher, 'uploadNewAttachmentsForContainer').resolves();
    sandbox.stub(AttachmentFetcher, 'updateAttachables').resolves();
    sandbox.stub(AnnotationsFetcher, 'updateAnnotations').resolves();
    genericUpload = sandbox.stub(GenericElsFetcher, 'uploadGenericFiles').resolves(true);
    get = sandbox.stub(ApiClient, 'getJson').resolves(savedJson);
  });

  afterEach(() => sandbox.restore());

  it('uploads segment files after creating the device and reloads it', async () => {
    device.segments = [segmentWithFile];
    const post = sandbox.stub(ApiClient, 'postJson').resolves(savedJson);

    await DeviceDescriptionFetcher.createDeviceDescription(device);

    sinon.assert.calledOnceWithExactly(genericUpload, device, 200, 'DeviceDescription');
    sinon.assert.calledOnceWithExactly(get, '/api/v1/device_descriptions/200');
    sinon.assert.callOrder(post, genericUpload, get);
  });

  it('uploads segment files after updating the device and reloads it as updated', async () => {
    device.id = 200;
    device.segments = [segmentWithFile];
    const put = sandbox.stub(ApiClient, 'putJson').resolves(savedJson);

    const saved = await DeviceDescriptionFetcher.updateDeviceDescription(device);

    sinon.assert.calledOnceWithExactly(genericUpload, device, 200, 'DeviceDescription');
    sinon.assert.calledOnceWithExactly(get, '/api/v1/device_descriptions/200');
    sinon.assert.callOrder(put, genericUpload, get);
    expect(saved.updated).toBe(true);
  });

  it('skips the reload when no segment holds a file', async () => {
    device.id = 200;
    sandbox.stub(ApiClient, 'putJson').resolves(savedJson);

    await DeviceDescriptionFetcher.updateDeviceDescription(device);

    sinon.assert.notCalled(get);
  });

  it('does not upload when the update is rejected', async () => {
    device.id = 200;
    device.segments = [segmentWithFile];
    sandbox.stub(ApiClient, 'putJson').resolves({ error: 'not allowed' });

    await DeviceDescriptionFetcher.updateDeviceDescription(device);

    sinon.assert.notCalled(genericUpload);
  });
});
