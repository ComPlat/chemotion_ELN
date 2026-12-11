import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { OverlayTrigger } from 'react-bootstrap';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { describe, it, beforeEach, afterEach } from 'mocha';
import ImageModal from 'src/components/common/ImageModal';
import AttachmentFetcher from 'src/fetchers/AttachmentFetcher';

configure({ adapter: new Adapter() });

const docx = {
  id: 7, filename: 'report.docx', thumb: true, previewable: false,
};
const png = {
  id: 8, filename: 'photo.png', thumb: true, previewable: true,
};

const render = (props) => shallow(<ImageModal popObject={{ title: 't' }} {...props} />);
const previewBox = (wrapper) => wrapper.find('.preview-table').first();

describe('ImageModal', () => {
  let sandbox;

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    sandbox.stub(AttachmentFetcher, 'fetchThumbnail').resolves('dGh1bWI=');
    sandbox.stub(AttachmentFetcher, 'fetchThumbnails').resolves({ thumbnails: [] });
    sandbox.stub(AttachmentFetcher, 'fetchImageAttachment').resolves({ type: 'image/png', data: 'blob:x' });
  });

  afterEach(() => sandbox.restore());

  describe('with a single attachment the server marked as not previewable', () => {
    it('keeps the thumbnail but is not clickable', () => {
      const wrapper = render({ attachment: docx });

      expect(AttachmentFetcher.fetchThumbnail.calledWith({ id: 7 })).toBe(true);
      expect(previewBox(wrapper).prop('role')).toBeUndefined();
      expect(previewBox(wrapper).prop('onClick')).toBeUndefined();
    });

    it('does not open the modal or call GET image/:id', () => {
      const wrapper = render({ attachment: docx });
      wrapper.instance().handleModalShow({ preventDefault() {}, stopPropagation() {} });

      expect(wrapper.state('showModal')).toBe(false);
      expect(AttachmentFetcher.fetchImageAttachment.called).toBe(false);
    });
  });

  it('opens the modal on click for a previewable attachment', () => {
    const wrapper = render({ attachment: png });
    expect(previewBox(wrapper).prop('role')).toBe('button');

    previewBox(wrapper).simulate('click', { preventDefault() {}, stopPropagation() {} });

    expect(wrapper.state('showModal')).toBe(true);
    expect(wrapper.state('selectedId')).toBe(8);
    expect(AttachmentFetcher.fetchImageAttachment.calledWith({ id: 8 })).toBe(true);
  });

  it('stays clickable for an attachment without the flag (unsaved or raw-serialized)', () => {
    const wrapper = render({ attachment: { id: 9, filename: 'x.png', thumb: true } });
    expect(previewBox(wrapper).prop('role')).toBe('button');
  });

  it('respects disableClick', () => {
    const wrapper = render({ attachment: png, disableClick: true });
    expect(previewBox(wrapper).prop('onClick')).toBeUndefined();
  });

  it('keeps hover previews enabled by default', () => {
    const wrapper = render({ attachment: png });

    expect(wrapper.find(OverlayTrigger).length).toBe(1);
  });

  it('can disable the hover preview while keeping click-to-open available', () => {
    const wrapper = render({ attachment: png, disableHover: true });

    expect(wrapper.find(OverlayTrigger).length).toBe(0);
    previewBox(wrapper).simulate('click', { preventDefault() {}, stopPropagation() {} });
    expect(wrapper.state('showModal')).toBe(true);
    expect(AttachmentFetcher.fetchImageAttachment.calledWith({ id: 8 })).toBe(true);
  });

  describe('with the original image preview enabled', () => {
    it('switches from a local upload to the original saved image without requesting a padded thumbnail', () => {
      const wrapper = render({
        attachment: {
          id: 'local-image', is_new: true, file: { type: 'image/png' }, preview: 'blob:local-image',
        },
        useOriginalImage: true,
        disableHover: true,
      });
      expect(previewBox(wrapper).find('img').prop('src')).toBe('blob:local-image');

      wrapper.setProps({ attachment: png });

      expect(previewBox(wrapper).find('img').prop('src')).toBe('/api/v1/attachments/image/8');
      expect(AttachmentFetcher.fetchThumbnail.called).toBe(false);
      expect(wrapper.find(OverlayTrigger).length).toBe(0);
      previewBox(wrapper).simulate('click', { preventDefault() {}, stopPropagation() {} });
      expect(wrapper.state('showModal')).toBe(true);
      expect(AttachmentFetcher.fetchImageAttachment.calledWith({ id: 8 })).toBe(true);
    });

    it('shows the original saved image even before a thumbnail is available', () => {
      const wrapper = render({ attachment: { ...png, thumb: false }, useOriginalImage: true });

      expect(previewBox(wrapper).find('img').prop('src')).toBe('/api/v1/attachments/image/8');
      expect(AttachmentFetcher.fetchThumbnail.called).toBe(false);
    });

    it('shows the unavailable placeholder when the saved image cannot load', () => {
      const wrapper = render({ attachment: png, useOriginalImage: true });
      previewBox(wrapper).find('img').simulate('error');

      expect(previewBox(wrapper).find('img').prop('src')).toBe('/images/wild_card/not_available.svg');
    });

    it('keeps thumbnail loading for attachments the server cannot preview', async () => {
      const wrapper = render({ attachment: docx, useOriginalImage: true });
      await new Promise((resolve) => setTimeout(resolve, 0));
      wrapper.update();

      expect(AttachmentFetcher.fetchThumbnail.calledWith({ id: 7 })).toBe(true);
      expect(previewBox(wrapper).find('img').prop('src')).toBe('data:image/png;base64,dGh1bWI=');
      expect(previewBox(wrapper).prop('role')).toBeUndefined();
    });
  });

  describe('in analysis mode', () => {
    const container = (attachments) => ({
      children: [{ container_type: 'dataset', attachments }],
      extended_metadata: {},
    });
    const pdf = {
      id: 11, filename: 'spectrum.pdf', thumb: false, previewable: true, updated_at: '01.01.2026, 10:00:00 +0000',
    };
    const pptx = {
      id: 12, filename: 'slides.pptx', thumb: true, previewable: false, updated_at: '02.01.2026, 10:00:00 +0000',
    };

    it('shows the default thumbnail when the preferred file has none, but opens on the preferred', () => {
      const png = {
        id: 13, filename: 'plot.png', thumb: true, previewable: true, updated_at: '03.01.2026, 10:00:00 +0000',
      };
      const analysis = { ...container([pdf, png]), extended_metadata: { preferred_thumbnail: '11' } };
      const wrapper = render({ container: analysis });

      expect(AttachmentFetcher.fetchThumbnail.calledWith({ id: 13 })).toBe(true);
      expect(AttachmentFetcher.fetchThumbnail.calledWith({ id: 11 })).toBe(false);

      wrapper.instance().handleModalShow({ preventDefault() {}, stopPropagation() {} });
      expect(wrapper.state('selectedId')).toBe(11);
    });

    it('falls back to the first candidate when no default can be previewed', () => {
      const wrapper = render({ container: container([pptx, pdf]) });
      wrapper.instance().handleModalShow({ preventDefault() {}, stopPropagation() {} });

      expect(wrapper.state('showModal')).toBe(true);
      expect(wrapper.state('selectedId')).toBe(11);
    });

    it('"Use default" clears the preferred image and is only offered while one is set', () => {
      const onPreferredThumbnailChange = sinon.spy();
      const analysis = { ...container([pdf, png]), extended_metadata: { preferred_thumbnail: '8' } };
      const wrapper = render({ container: analysis, onPreferredThumbnailChange });
      wrapper.setState({ thumbnails: [{ id: 8, filename: 'photo.png' }], selectedId: 8 });
      const useDefault = () => wrapper.find('Button').filterWhere((b) => b.text() === 'Use default');

      expect(useDefault().length).toBe(1);
      useDefault().simulate('click');
      expect(onPreferredThumbnailChange.calledOnceWith(null)).toBe(true);
      expect(wrapper.state('preferredId')).toBe(null);
      expect(useDefault().length).toBe(0);
    });
  });
});
