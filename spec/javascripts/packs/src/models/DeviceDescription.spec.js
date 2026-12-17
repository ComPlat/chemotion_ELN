import expect from 'expect';
import { describe, it } from 'mocha';
import DeviceDescription from 'src/models/DeviceDescription';

describe('DeviceDescription attachment previews', () => {
  it('handles devices without attachments', () => {
    [undefined, [], null].forEach((attachments) => {
      const device = new DeviceDescription({ attachments });
      expect(device.imageAttachment).toBeUndefined();
      expect(device.previewAttachment).toBeUndefined();
    });
  });

  it('uses the explicitly selected image regardless of attachment order', () => {
    const document = { id: 1, content_type: 'application/pdf' };
    const image = { id: 2, content_type: 'image/png' };
    const laterImage = { id: 3, identifier: 'device-photo', content_type: 'image/jpeg' };
    const device = new DeviceDescription({
      attachments: [document, image, laterImage], device_image_identifier: 'device-photo',
    });

    expect(device.imageAttachment).toBe(laterImage);
    expect(device.previewAttachment).toBe(laterImage);
  });

  it('recognizes an unsaved image by its file type', () => {
    const pending = { identifier: 'pending', file: { type: 'image/png' }, is_new: true, preview: 'blob:pending' };
    const device = new DeviceDescription({ attachments: [pending], device_image_identifier: 'pending' });

    expect(device.imageAttachment).toBe(pending);
    expect(device.previewAttachment).toBe(pending);
  });

  it('ignores a deleted selected image without promoting another image', () => {
    const deleted = { id: 1, identifier: 'device-photo', content_type: 'image/png', is_deleted: true };
    const remaining = { id: 2, content_type: 'image/jpeg' };
    const device = new DeviceDescription({
      attachments: [deleted, remaining], device_image_identifier: 'device-photo',
    });

    expect(device.imageAttachment).toBeUndefined();
    expect(device.previewAttachment).toBe(remaining);
  });

  it('does not select an image from ordinary attachments or a non-image selection', () => {
    const image = { identifier: 'screenshot', content_type: 'image/png' };
    const document = { identifier: 'manual', content_type: 'application/pdf' };
    const device = new DeviceDescription({ attachments: [image, document] });

    expect(device.imageAttachment).toBeUndefined();
    device.device_image_identifier = 'manual';
    expect(device.imageAttachment).toBeUndefined();
    device.device_image_identifier = 'missing';
    expect(device.imageAttachment).toBeUndefined();
  });

  it('falls back to the first active document only for the list preview', () => {
    const deleted = { id: 1, content_type: 'image/png', is_deleted: true };
    const document = { id: 2, content_type: 'application/pdf' };
    const device = new DeviceDescription({ attachments: [deleted, document] });

    expect(device.imageAttachment).toBeUndefined();
    expect(device.previewAttachment).toBe(document);
    document.is_deleted = true;
    expect(device.previewAttachment).toBeUndefined();
  });

  it('keeps copied devices free of the source image, following the existing attachment-copy behavior', () => {
    const device = DeviceDescription.buildEmpty(1);
    device.attachments = [{ id: 1, identifier: 'device-photo', content_type: 'image/png' }];
    device.device_image_identifier = 'device-photo';
    const copy = device.buildCopy();

    expect(copy.previewAttachment).toBeUndefined();
    expect(copy.device_image_identifier).toBe(null);
    expect(device.previewAttachment.id).toBe(1);
  });
});
