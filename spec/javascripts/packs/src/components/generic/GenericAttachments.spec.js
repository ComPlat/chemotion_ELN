import React from 'react';
import expect from 'expect';
import Enzyme, { shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
// Loaded first: importing the component before the root store hits a circular import.
import 'src/stores/mobx/RootStore';
import GenericAttachments from 'src/components/generic/GenericAttachments';
import { EditButton } from 'src/apps/mydb/elements/list/AttachmentList';
import ImageAnnotationEditButton from 'src/apps/mydb/elements/details/researchPlans/ImageAnnotationEditButton';

Enzyme.configure({ adapter: new Adapter() });

const attachment = {
  id: 9,
  identifier: 'att-9',
  filename: 'spectrum.png',
  filesize: 10,
  content_type: 'image/png',
  aasm_state: 'idle',
  thumb: false,
  created_at: '2026-11-18T10:00:00Z',
  is_deleted: false,
};

const render = (readOnly) => shallow(
  <GenericAttachments
    genericEl={{ id: 5, type: 'mof' }}
    attachments={[attachment]}
    onDrop={() => {}}
    onDelete={() => {}}
    onUndoDelete={() => {}}
    onAttachmentImportComplete={() => {}}
    onEdit={() => {}}
    readOnly={readOnly}
  />,
  { disableLifecycleMethods: true }
);

describe('GenericAttachments', () => {
  it('offers no upload, editing or annotation on a read-only element', () => {
    const wrapper = render(true);

    expect(wrapper.find('.attachment-dropzone')).toHaveLength(0);
    expect(wrapper.find(EditButton)).toHaveLength(0);
    expect(wrapper.find(ImageAnnotationEditButton)).toHaveLength(0);
  });

  it('offers upload, editing and annotation on an editable element', () => {
    const wrapper = render(false);

    expect(wrapper.find('.attachment-dropzone')).toHaveLength(1);
    expect(wrapper.find(EditButton)).toHaveLength(1);
    expect(wrapper.find(ImageAnnotationEditButton)).toHaveLength(1);
  });
});
