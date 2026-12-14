import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { act } from 'react-dom/test-utils';
import { OverlayTrigger } from 'react-bootstrap';
import { afterEach, describe, it } from 'mocha';
import { configure, mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import DeviceDescription from 'src/models/DeviceDescription';
import { StoreContext } from 'src/stores/mobx/RootStore';
import { DeviceDescriptionsStore } from 'src/stores/mobx/DeviceDescriptionsStore';
import PropertiesForm from 'src/apps/mydb/elements/details/deviceDescriptions/propertiesTab/PropertiesForm';
import DeviceImageUpload from 'src/apps/mydb/elements/details/deviceDescriptions/propertiesTab/DeviceImageUpload';
import Dropzone from 'src/components/common/Dropzone';
import ImageModal from 'src/components/common/ImageModal';
import AttachmentFetcher from 'src/fetchers/AttachmentFetcher';

configure({ adapter: new Adapter() });

describe('Device description PropertiesForm', () => {
  let wrapper;
  let store;
  const originalFields = {
    application_name: 'Instrument control',
    application_version: '1.2',
    vendor_url: 'https://vendor.example',
  };

  const render = (attachments = [], readonly = false, fields = {}) => {
    const device = DeviceDescription.buildEmpty(1);
    Object.assign(device, originalFields, fields);
    device.attachments = attachments;
    store = DeviceDescriptionsStore.create();
    store.setDeviceDescription(device, true);
    wrapper = mount(
      <DndProvider backend={HTML5Backend} context={window}>
        <StoreContext.Provider value={{ deviceDescriptions: store }}>
          <PropertiesForm readonly={readonly} />
        </StoreContext.Provider>
      </DndProvider>
    );
  };

  const chooseImageFiles = async (files) => {
    await act(async () => {
      wrapper.find(DeviceImageUpload).find('input[type="file"]').simulate('change', { target: { files } });
      await new Promise((resolve) => setImmediate(resolve));
    });
    wrapper.update();
  };

  afterEach(() => {
    if (wrapper) wrapper.unmount();
    sinon.restore();
  });

  it('hides the legacy inputs while preserving their values and showing the software table', () => {
    render();
    Object.entries(originalFields).forEach(([field, value]) => {
      expect(wrapper.find(`input[name="${field}"]`).length).toBe(0);
      expect(store.device_description[field]).toBe(value);
    });
    expect(wrapper.find('button[aria-label="Add software entry"]').length).toBe(1);
  });

  it('keeps hidden legacy values unchanged when editing software rows', () => {
    render();
    wrapper.find('button[aria-label="Add software entry"]').simulate('click');
    wrapper.find('input[aria-label="Software name 1"]').simulate('change', { target: { value: 'Analysis tool' } });
    Object.entries(originalFields).forEach(([field, value]) => {
      expect(store.device_description[field]).toBe(value);
      expect(wrapper.find(`input[name="${field}"]`).length).toBe(0);
    });
    expect(store.device_description.software[0].name).toBe('Analysis tool');
    expect(store.device_description.changed).toBe(true);
  });

  it('passes read-only access to the software table and data fields', () => {
    render([], true, {
      software: [{ name: 'Control', installed: '2026-12-11' }], data_storage_locations: [{ location: '/archive' }],
    });

    ['Add software entry', 'Remove software entry 1', 'Move software entry 1',
      'Add storage location', 'Remove storage location 1', 'Move storage location 1'].forEach((label) => {
      expect(wrapper.find(`button[aria-label="${label}"]`).prop('disabled')).toBe(true);
    });
    ['Software name 1', 'Software installed 1', 'Software deactivated 1', 'Storage valid from 1'].forEach((label) => {
      expect(wrapper.find(`input[aria-label="${label}"]`).prop('disabled')).toBe(true);
    });
    expect(wrapper.find('input[aria-label="Software name 1"]').prop('value')).toBe('Control');
    expect(wrapper.find('input[aria-label="Data storage location 1"]').prop('disabled')).toBe(true);
    expect(wrapper.find('input[aria-label="Link to location 1"]').prop('disabled')).toBe(true);
  });

  it('adds an image alongside existing attachments and previews it immediately in Properties', () => {
    const document = { id: 10, filename: 'manual.pdf', content_type: 'application/pdf' };
    render([document]);
    const file = new window.File(['image'], 'device.png', { type: 'image/png' });
    const dropzone = wrapper.find(DeviceImageUpload).find(Dropzone);
    expect(dropzone.prop('accept')).toEqual({ 'image/*': [] });
    expect(dropzone.prop('multiple')).toBe(false);

    act(() => dropzone.prop('onDrop')([file]));
    wrapper.update();

    const image = store.device_description.imageAttachment;
    expect(store.device_description.attachments[0]).toBe(document);
    expect(image.file).toBe(file);
    expect(store.device_description.device_image_identifier).toBe(image.identifier);
    expect(store.filteredAttachments).toEqual(store.device_description.attachments);
    expect(wrapper.find(ImageModal).prop('attachment')).toBe(image);
    expect(wrapper.find(ImageModal).prop('useOriginalImage')).toBe(false);
    expect(wrapper.find(ImageModal).find(OverlayTrigger).length).toBe(0);
    expect(wrapper.find('img[src="blob:mock-url"]').length).toBe(1);
    expect(wrapper.find(DeviceImageUpload).find(Dropzone).length).toBe(0);
    expect(wrapper.find(DeviceImageUpload).text()).not.toContain('The first uploaded image');
    expect(store.device_description.application_name).toBe(originalFields.application_name);
  });

  [true, false].forEach((thumb) => {
    it(`loads a saved TIFF only on click when its thumbnail is ${thumb ? 'available' : 'missing'}`, async () => {
      const thumbnail = sinon.stub(AttachmentFetcher, 'fetchThumbnail').resolves('dGh1bWI=');
      const fullImage = sinon.stub(AttachmentFetcher, 'fetchImageAttachment').resolves({
        type: 'image/png', data: 'blob:converted-tiff',
      });
      const image = {
        id: 11, identifier: 'device-photo', filename: 'microscope.tiff', content_type: 'image/tiff', thumb,
      };

      await act(async () => {
        render([image], false, { device_image_identifier: 'device-photo' });
        await new Promise((resolve) => setImmediate(resolve));
      });
      wrapper.update();

      const preview = wrapper.find(ImageModal).find('.preview-table');
      expect(preview.find('img').prop('src')).toBe(thumb
        ? 'data:image/png;base64,dGh1bWI=' : '/images/wild_card/no_attachment.svg');
      if (thumb) sinon.assert.calledOnceWithExactly(thumbnail, { id: 11 });
      else sinon.assert.notCalled(thumbnail);
      sinon.assert.notCalled(fullImage);

      await act(async () => {
        preview.simulate('click');
        await new Promise((resolve) => setImmediate(resolve));
      });
      wrapper.update();

      sinon.assert.calledOnceWithExactly(fullImage, { id: 11 });
      expect(wrapper.find(ImageModal).state('modalPreviewSrc')).toBe('blob:converted-tiff');
    });
  });

  it('explains a rejected non-image selection without changing existing attachments', async () => {
    const document = { id: 10, filename: 'existing.pdf', content_type: 'application/pdf' };
    render([document]);
    const original = store.device_description;

    await chooseImageFiles([new window.File(['document'], 'manual.pdf', { type: 'application/pdf' })]);

    expect(store.device_description).toBe(original);
    expect(store.device_description.attachments).toEqual([document]);
    expect(wrapper.find('[role="alert"]').text()).toContain(
      'Choose one image file. Use Attachments for other files or multiple images.'
    );
  });

  it('keeps an empty selection silent and leaves attachments unchanged', async () => {
    render();
    const original = store.device_description;

    await chooseImageFiles([]);

    expect(store.device_description).toBe(original);
    expect(store.device_description.attachments).toEqual([]);
    expect(wrapper.find('[role="alert"]').length).toBe(0);
  });

  it('hides image upload controls for read-only Properties', () => {
    render([{ id: 11, identifier: 'device-photo', filename: 'device.png', content_type: 'image/png' }],
      true, { device_image_identifier: 'device-photo' });

    expect(wrapper.find(DeviceImageUpload).find(Dropzone).length).toBe(0);
    expect(wrapper.find('button[aria-label="Delete device image"]').length).toBe(0);
    expect(wrapper.find(ImageModal).length).toBe(1);
  });

  it('explains why multiple images are rejected in one Properties selection', async () => {
    render();
    const original = store.device_description;
    const files = ['first.png', 'second.png'].map((name) => new window.File(['image'], name, { type: 'image/png' }));
    await chooseImageFiles(files);

    expect(store.device_description).toBe(original);
    expect(wrapper.find('[role="alert"]').text()).toContain('Choose one image file.');
  });

  it('rejects a mixed image and document selection without partially attaching the image', async () => {
    render();
    const original = store.device_description;

    await chooseImageFiles([
      new window.File(['image'], 'device.png', { type: 'image/png' }),
      new window.File(['document'], 'manual.pdf', { type: 'application/pdf' }),
    ]);

    expect(store.device_description).toBe(original);
    expect(store.device_description.attachments).toEqual([]);
    expect(wrapper.find('[role="alert"]').text()).toContain('Use Attachments for other files or multiple images.');
  });

  it('clears the rejection alert when a valid image is subsequently selected', async () => {
    render();
    await chooseImageFiles([new window.File(['document'], 'manual.pdf', { type: 'application/pdf' })]);
    expect(wrapper.find('[role="alert"]').length).toBe(1);
    const photo = new window.File(['image'], 'device.png', { type: 'image/png' });

    await chooseImageFiles([photo]);

    expect(wrapper.find('[role="alert"]').length).toBe(0);
    expect(store.device_description.imageAttachment.file).toBe(photo);
    expect(store.device_description.attachments.length).toBe(1);
  });

  it('allows dismissing the rejection alert without changing the device', async () => {
    render();
    const original = store.device_description;
    await chooseImageFiles([new window.File(['document'], 'manual.pdf', { type: 'application/pdf' })]);

    wrapper.find('[role="alert"]').find('button').simulate('click');

    expect(wrapper.find('[role="alert"]').length).toBe(0);
    expect(store.device_description).toBe(original);
  });

  it('marks a saved image for deletion and permits a replacement while preserving documents', () => {
    const document = { id: 10, filename: 'manual.pdf', content_type: 'application/pdf' };
    const image = { id: 11, identifier: 'device-photo', filename: 'old.png', content_type: 'image/png' };
    render([document, image], false, { device_image_identifier: 'device-photo' });

    wrapper.find('button[aria-label="Delete device image"]').simulate('click');

    expect(store.device_description.attachments[1].is_deleted).toBe(true);
    expect(store.device_description.imageAttachment).toBeUndefined();
    expect(store.device_description.previewAttachment).toBe(document);
    expect(wrapper.find(ImageModal).length).toBe(0);
    const replacement = new window.File(['image'], 'replacement.png', { type: 'image/png' });
    act(() => wrapper.find(DeviceImageUpload).find(Dropzone).prop('onDrop')([replacement]));
    wrapper.update();

    expect(store.device_description.attachments[0]).toBe(document);
    expect(store.device_description.imageAttachment.file).toBe(replacement);
    expect(store.device_description.attachments[1].is_deleted).toBe(true);
    expect(wrapper.find(DeviceImageUpload).find(Dropzone).length).toBe(0);
  });

  it('allows a Properties image when screenshots already exist and keeps the single-image limit', () => {
    const screenshot = { id: 10, identifier: 'screenshot', filename: 'plot.png', content_type: 'image/png' };
    render([screenshot]);
    const photo = new window.File(['photo'], 'device.png', { type: 'image/png' });
    act(() => wrapper.find(DeviceImageUpload).find(Dropzone).prop('onDrop')([photo]));
    wrapper.update();

    expect(store.device_description.attachments[0]).toBe(screenshot);
    expect(store.device_description.imageAttachment.file).toBe(photo);
    expect(wrapper.find(DeviceImageUpload).find(Dropzone).length).toBe(0);

    wrapper.find('button[aria-label="Delete device image"]').simulate('click');
    expect(store.device_description.attachments[0].is_deleted).not.toBe(true);
    expect(store.device_description.imageAttachment).toBeUndefined();
    expect(wrapper.find(DeviceImageUpload).find(Dropzone).length).toBe(1);
  });

  it('deletes an unsaved image locally so it will be excluded from uploads', () => {
    render();
    const file = new window.File(['image'], 'pending.png', { type: 'image/png' });
    act(() => wrapper.find(DeviceImageUpload).find(Dropzone).prop('onDrop')([file]));
    wrapper.update();
    wrapper.find('button[aria-label="Delete device image"]').simulate('click');

    expect(store.device_description.attachments[0]).toMatchObject({ is_new: true, is_deleted: true });
    expect(store.device_description.previewAttachment).toBeUndefined();
    expect(wrapper.find(DeviceImageUpload).find(Dropzone).length).toBe(1);
  });
});
