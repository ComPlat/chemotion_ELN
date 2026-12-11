import React from 'react';
import expect from 'expect';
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

  afterEach(() => {
    if (wrapper) wrapper.unmount();
  });

  it('shows each original field once in a three-column row alongside the new software table', () => {
    render();
    Object.entries(originalFields).forEach(([field, value]) => {
      const input = wrapper.find(`input[name="${field}"]`);
      expect(input.length).toBe(1);
      expect(input.prop('value')).toBe(value);
    });
    const row = wrapper.find('input[name="application_name"]').parents('.row').first();
    expect(row.find('input').map((input) => input.prop('name'))).toEqual(Object.keys(originalFields));
    expect(wrapper.find('button[aria-label="Add software entry"]').length).toBe(1);
  });

  it('updates the original fields through the existing store independently of software rows', () => {
    render();
    wrapper.find('button[aria-label="Add software entry"]').simulate('click');
    wrapper.find('input[aria-label="Software name 1"]').simulate('change', { target: { value: 'Analysis tool' } });
    Object.keys(originalFields).forEach((field) => {
      wrapper.find(`input[name="${field}"]`).simulate('change', { target: { value: `Updated ${field}` } });
      expect(store.device_description[field]).toBe(`Updated ${field}`);
      expect(wrapper.find(`input[name="${field}"]`).prop('value')).toBe(`Updated ${field}`);
    });
    expect(store.device_description.software[0].name).toBe('Analysis tool');
    expect(store.device_description.changed).toBe(true);
  });

  it('passes read-only access to the software table and data fields', () => {
    render([], true, { software: [{ name: 'Control', installed: '2026-12-11' }] });

    ['Add software entry', 'Remove software entry 1', 'Move software entry 1', 'Record time'].forEach((label) => {
      expect(wrapper.find(`button[aria-label="${label}"]`).prop('disabled')).toBe(true);
    });
    ['Software name 1', 'Software installed 1', 'Software deactivated 1'].forEach((label) => {
      expect(wrapper.find(`input[aria-label="${label}"]`).prop('disabled')).toBe(true);
    });
    expect(wrapper.find('input[aria-label="Software name 1"]').prop('value')).toBe('Control');
    expect(wrapper.find('input[name="data_storage_location"]').prop('disabled')).toBe(true);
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
    expect(store.filteredAttachments).toEqual(store.device_description.attachments);
    expect(wrapper.find(ImageModal).prop('attachment')).toBe(image);
    expect(wrapper.find(ImageModal).prop('useOriginalImage')).toBe(true);
    expect(wrapper.find(ImageModal).find(OverlayTrigger).length).toBe(0);
    expect(wrapper.find('img[src="blob:mock-url"]').length).toBe(1);
    expect(wrapper.find(DeviceImageUpload).find(Dropzone).length).toBe(0);
    expect(wrapper.find(DeviceImageUpload).text()).not.toContain('The first uploaded image');
    expect(wrapper.find('input[name="application_name"]').prop('value')).toBe(originalFields.application_name);
  });

  it('ignores rejected or non-image files without changing the existing attachments', () => {
    render();
    const original = store.device_description;
    const onDrop = wrapper.find(DeviceImageUpload).find(Dropzone).prop('onDrop');
    onDrop([]);
    onDrop([new window.File(['document'], 'manual.pdf', { type: 'application/pdf' })]);

    expect(store.device_description).toBe(original);
    expect(store.device_description.attachments).toEqual([]);
  });

  it('hides image upload controls for read-only Properties', () => {
    render([{ id: 11, filename: 'device.png', content_type: 'image/png' }], true);

    expect(wrapper.find(DeviceImageUpload).find(Dropzone).length).toBe(0);
    expect(wrapper.find('button[aria-label="Delete device image"]').length).toBe(0);
    expect(wrapper.find(ImageModal).length).toBe(1);
  });

  it('rejects multiple images in one Properties drop', () => {
    render();
    const original = store.device_description;
    const files = ['first.png', 'second.png'].map((name) => new window.File(['image'], name, { type: 'image/png' }));
    act(() => wrapper.find(DeviceImageUpload).find(Dropzone).prop('onDrop')(files));

    expect(store.device_description).toBe(original);
  });

  it('marks a saved image for deletion and permits a replacement while preserving documents', () => {
    const document = { id: 10, filename: 'manual.pdf', content_type: 'application/pdf' };
    const image = { id: 11, filename: 'old.png', content_type: 'image/png' };
    render([document, image]);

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
