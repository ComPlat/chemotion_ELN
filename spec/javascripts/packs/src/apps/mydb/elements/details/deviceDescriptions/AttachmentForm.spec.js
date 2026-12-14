import React from 'react';
import expect from 'expect';
import { act } from 'react-dom/test-utils';
import { afterEach, describe, it } from 'mocha';
import { configure, mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { StoreContext } from 'src/stores/mobx/RootStore';
import { DeviceDescriptionsStore } from 'src/stores/mobx/DeviceDescriptionsStore';
import DeviceDescription from 'src/models/DeviceDescription';
import AttachmentForm from 'src/apps/mydb/elements/details/deviceDescriptions/attachmentsTab/AttachmentForm';
import Dropzone from 'src/components/common/Dropzone';

configure({ adapter: new Adapter() });

describe('Device description AttachmentForm image attachments', () => {
  let wrapper;
  let store;
  const image = (name = 'device.png') => new window.File(['image'], name, { type: 'image/png' });
  const document = () => new window.File(['document'], 'manual.pdf', { type: 'application/pdf' });
  const savedImage = (id, isDeleted = false) => ({
    id, identifier: `image-${id}`, filename: `${id}.png`, content_type: 'image/png', is_deleted: isDeleted,
    filesize: 100, created_at: '2026-12-11T09:00:00Z',
  });
  const render = (attachments = [], readonly = false, deviceImageIdentifier = null) => {
    const device = DeviceDescription.buildEmpty(1);
    device.attachments = attachments;
    device.device_image_identifier = deviceImageIdentifier;
    store = DeviceDescriptionsStore.create();
    store.setDeviceDescription(device, true);
    wrapper = mount(
      <StoreContext.Provider value={{ deviceDescriptions: store }}>
        <AttachmentForm readonly={readonly} />
      </StoreContext.Provider>
    );
  };
  const drop = (files) => {
    act(() => wrapper.find(Dropzone).prop('onDrop')(files));
    wrapper.update();
  };

  afterEach(() => {
    if (wrapper) wrapper.unmount();
  });

  it('allows images alongside documents without selecting a Properties image', () => {
    render();
    drop([document(), image()]);

    expect(store.device_description.attachments.length).toBe(2);
    expect(store.device_description.imageAttachment).toBeUndefined();
    expect(wrapper.find('[role="alert"]').length).toBe(0);
  });

  it('accepts a second image without changing the selected device image', () => {
    render([savedImage(1)], false, 'image-1');
    drop([image('second.png')]);

    expect(store.device_description.attachments.length).toBe(2);
    expect(store.device_description.imageAttachment.id).toBe(1);
    expect(wrapper.find('[role="alert"]').length).toBe(0);
  });

  it('accepts a batch containing multiple images and a document', () => {
    render();
    drop([image('first.png'), image('second.png'), document()]);

    expect(store.device_description.attachments.map((attachment) => attachment.filename))
      .toEqual(['first.png', 'second.png', 'manual.pdf']);
    expect(store.device_description.imageAttachment).toBeUndefined();
    expect(wrapper.find('[role="alert"]').length).toBe(0);
  });

  it('continues accepting documents when an image exists', () => {
    render([savedImage(1)], false, 'image-1');
    drop([document()]);

    expect(store.device_description.attachments.length).toBe(2);
    expect(store.device_description.imageAttachment.id).toBe(1);
  });

  it('keeps new attachments ordinary when the selected device image is marked for deletion', () => {
    render([savedImage(1, true)], false, 'image-1');
    drop([image('replacement.png')]);

    expect(store.device_description.attachments[1].filename).toBe('replacement.png');
    expect(store.device_description.imageAttachment).toBeUndefined();
    expect(store.device_description.attachments[0].is_deleted).toBe(true);
  });

  it('restores a deleted image while preserving a replacement selected in Properties', () => {
    render([savedImage(1, true), savedImage(2)], false, 'image-2');
    wrapper.find('i.fa-undo').closest('button').simulate('click');

    expect(store.device_description.attachments[0].is_deleted).toBe(false);
    expect(store.device_description.imageAttachment.id).toBe(2);
    expect(wrapper.find('[role="alert"]').length).toBe(0);
  });

  it('restores the selected device image even when other image attachments exist', () => {
    render([savedImage(1, true), savedImage(2)], false, 'image-1');
    wrapper.find('i.fa-undo').closest('button').simulate('click');

    expect(store.device_description.imageAttachment.id).toBe(1);
  });

  it('does not promote a screenshot when the selected device image is deleted', () => {
    render([savedImage(1), savedImage(2)], false, 'image-1');
    wrapper.find('.attachment-row').first().find('i.fa-trash-o').closest('button').simulate('click');

    expect(store.device_description.imageAttachment).toBeUndefined();
    expect(store.device_description.attachments[1].is_deleted).toBe(false);
    wrapper.find('i.fa-undo').closest('button').simulate('click');
    expect(store.device_description.imageAttachment.id).toBe(1);
  });

  it('does not upload files or restore deleted images in read-only mode', () => {
    render([savedImage(1, true)], true);
    drop([image()]);
    wrapper.find('i.fa-undo').closest('button').simulate('click');

    expect(store.device_description.imageAttachment).toBeUndefined();
    expect(store.device_description.attachments.length).toBe(1);
  });
});
