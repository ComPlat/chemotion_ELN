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

describe('Device description AttachmentForm single-image limit', () => {
  let wrapper;
  let store;
  const image = (name = 'device.png') => new window.File(['image'], name, { type: 'image/png' });
  const document = () => new window.File(['document'], 'manual.pdf', { type: 'application/pdf' });
  const savedImage = (id, isDeleted = false) => ({
    id, filename: `${id}.png`, content_type: 'image/png', is_deleted: isDeleted,
    filesize: 100, created_at: '2026-12-11T09:00:00Z',
  });
  const render = (attachments = [], readonly = false) => {
    const device = DeviceDescription.buildEmpty(1);
    device.attachments = attachments;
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

  it('allows one image alongside documents', () => {
    render();
    drop([document(), image()]);

    expect(store.device_description.attachments.length).toBe(2);
    expect(store.device_description.imageAttachment.filename).toBe('device.png');
    expect(wrapper.find('[role="alert"]').length).toBe(0);
  });

  it('rejects a second image without changing existing attachments', () => {
    render([savedImage(1)]);
    drop([image('second.png')]);

    expect(store.device_description.attachments.length).toBe(1);
    expect(store.device_description.imageAttachment.id).toBe(1);
    expect(wrapper.find('[role="alert"]').text()).toContain('Only one device image is allowed');
  });

  it('rejects a batch containing more than one image', () => {
    render();
    drop([image('first.png'), image('second.png')]);

    expect(store.device_description.attachments).toEqual([]);
    expect(wrapper.find('[role="alert"]').length).toBe(1);
  });

  it('continues accepting documents when an image exists', () => {
    render([savedImage(1)]);
    drop([document()]);

    expect(store.device_description.attachments.length).toBe(2);
    expect(store.device_description.imageAttachment.id).toBe(1);
  });

  it('permits a replacement when the previous image is marked for deletion', () => {
    render([savedImage(1, true)]);
    drop([image('replacement.png')]);

    expect(store.device_description.imageAttachment.filename).toBe('replacement.png');
    expect(store.device_description.attachments[0].is_deleted).toBe(true);
  });

  it('prevents undo from restoring a second image after a replacement was added', () => {
    render([savedImage(1, true), savedImage(2)]);
    wrapper.find('i.fa-undo').closest('button').simulate('click');

    expect(store.device_description.attachments[0].is_deleted).toBe(true);
    expect(store.device_description.imageAttachment.id).toBe(2);
    expect(wrapper.find('[role="alert"]').text()).toContain('before restoring another');
  });

  it('allows undo when no other image exists', () => {
    render([savedImage(1, true)]);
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
