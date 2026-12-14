import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { describe, it } from 'mocha';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import DeviceDescriptionList from 'src/apps/mydb/elements/list/deviceDescriptions/DeviceDescriptionList';
import ElementGroupsRenderer from 'src/apps/mydb/elements/list/renderers/ElementGroupsRenderer';
import ImageModal from 'src/components/common/ImageModal';
import DeviceDescription from 'src/models/DeviceDescription';

configure({ adapter: new Adapter() });

const renderItem = (attachments, showDetails = () => {}, deviceImageIdentifier = null) => {
  const device = DeviceDescription.buildEmpty(1);
  device.attachments = attachments;
  device.device_image_identifier = deviceImageIdentifier;
  const list = shallow(<DeviceDescriptionList elements={[device]} />);
  return shallow(list.find(ElementGroupsRenderer).prop('renderGroupItem')(device, showDetails));
};

describe('DeviceDescriptionList attachment previews', () => {
  it('uses the selected device image ahead of ordinary attachments', () => {
    const image = { id: 2, identifier: 'device-photo', content_type: 'image/png', filename: 'device.png' };
    const item = renderItem([
      { id: 1, content_type: 'application/pdf' },
      { id: 3, content_type: 'image/png', filename: 'screenshot.png' }, image,
    ], undefined, 'device-photo');

    expect(item.find(ImageModal).prop('attachment')).toBe(image);
    expect(item.find(ImageModal).prop('placement')).toBe('left');
  });

  it('falls back to a document thumbnail when no image is present', () => {
    const document = { id: 1, content_type: 'application/pdf', thumb: true };

    expect(renderItem([document]).find(ImageModal).prop('attachment')).toBe(document);
  });

  it('shows no thumbnail when every attachment is deleted', () => {
    const item = renderItem([{ id: 1, content_type: 'image/png', is_deleted: true }]);

    expect(item.find(ImageModal).length).toBe(0);
  });

  it('keeps opening device details when the list row is clicked', () => {
    const showDetails = sinon.spy();
    renderItem([], showDetails).simulate('click');

    sinon.assert.calledOnce(showDetails);
  });
});
