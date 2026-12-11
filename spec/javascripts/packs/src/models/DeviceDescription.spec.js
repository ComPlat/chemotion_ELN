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

  it('prefers the first image over an earlier document for both views', () => {
    const document = { id: 1, content_type: 'application/pdf' };
    const image = { id: 2, content_type: 'image/png' };
    const laterImage = { id: 3, content_type: 'image/jpeg' };
    const device = new DeviceDescription({ attachments: [document, image, laterImage] });

    expect(device.imageAttachment).toBe(image);
    expect(device.previewAttachment).toBe(image);
  });

  it('recognizes an unsaved image by its file type', () => {
    const pending = { id: 'pending', file: { type: 'image/png' }, is_new: true, preview: 'blob:pending' };
    const device = new DeviceDescription({ attachments: [pending] });

    expect(device.imageAttachment).toBe(pending);
    expect(device.previewAttachment).toBe(pending);
  });

  it('ignores deleted images and falls back to the next active image', () => {
    const deleted = { id: 1, content_type: 'image/png', is_deleted: true };
    const remaining = { id: 2, content_type: 'image/jpeg' };
    const device = new DeviceDescription({ attachments: [deleted, remaining] });

    expect(device.imageAttachment).toBe(remaining);
    expect(device.previewAttachment).toBe(remaining);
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
    device.attachments = [{ id: 1, content_type: 'image/png' }];
    const copy = device.buildCopy();

    expect(copy.previewAttachment).toBeUndefined();
    expect(device.previewAttachment.id).toBe(1);
  });
});
