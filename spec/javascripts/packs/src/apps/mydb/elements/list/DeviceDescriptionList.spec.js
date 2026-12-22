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

  [
    ['data.csv', 'text/csv', false],
    ['archive.zip', 'application/zip', false],
    ['manual.pdf', 'application/pdf', true],
    ['screenshot.png', 'image/png', true],
  ].forEach(([filename, contentType, thumb]) => {
    it(`shows no thumbnail for an ordinary ${filename} attachment without a selected device image`, () => {
      const attachment = { id: 1, identifier: 'ordinary-file', filename, content_type: contentType, thumb };

      expect(renderItem([attachment]).find(ImageModal).length).toBe(0);
    });
  });

  it('shows no thumbnail when every attachment is deleted', () => {
    const item = renderItem([{ id: 1, content_type: 'image/png', is_deleted: true }]);

    expect(item.find(ImageModal).length).toBe(0);
  });

  it('shows no thumbnail when the selected image is deleted and another attachment remains', () => {
    const item = renderItem([
      { id: 1, identifier: 'device-photo', content_type: 'image/png', is_deleted: true },
      { id: 2, content_type: 'image/png', thumb: true },
    ], undefined, 'device-photo');

    expect(item.find(ImageModal).length).toBe(0);
  });

  it('keeps opening device details when the list row is clicked', () => {
    const showDetails = sinon.spy();
    renderItem([], showDetails).simulate('click');

    sinon.assert.calledOnce(showDetails);
  });
});
