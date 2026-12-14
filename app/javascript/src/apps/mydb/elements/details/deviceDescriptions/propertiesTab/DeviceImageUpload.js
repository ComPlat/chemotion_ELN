import React from 'react';
import PropTypes from 'prop-types';
import { Button, Form } from 'react-bootstrap';
import Dropzone from 'src/components/common/Dropzone';
import ImageModal from 'src/components/common/ImageModal';
import Attachment from 'src/models/Attachment';
import DeviceDescription from 'src/models/DeviceDescription';

const DeviceImageUpload = ({ deviceDescription, store, readonly = false }) => {
  const image = deviceDescription.imageAttachment;
  const handleDrop = (files) => {
    if (readonly || image) return;
    const images = files.filter((file) => file.type.startsWith('image/'));
    if (images.length !== 1) return;
    const attachment = Attachment.fromFile(images[0]);
    const attachments = (deviceDescription.attachments || []).concat(attachment);
    store.changeDeviceDescription('attachments', attachments);
    store.changeDeviceDescription('device_image_identifier', attachment.identifier);
    store.setFilteredAttachments(attachments);
  };

  return (
    <Form.Group className="mb-4">
      <Form.Label>Image</Form.Label>
      {image && (
        <div className="d-flex align-items-start gap-3">
          <div className="flex-grow-1" style={{ minWidth: 0 }}>
            <ImageModal
              attachment={image}
              disableHover
              useOriginalImage
              popObject={{ title: deviceDescription.name }}
              imageStyle={{ width: '100%', maxHeight: 200, objectFit: 'contain' }}
            />
          </div>
          {!readonly && (
            <Button
              variant="outline-danger"
              size="sm"
              className="flex-shrink-0"
              aria-label="Delete device image"
              title="Delete device image"
              onClick={() => store.changeAttachment(deviceDescription.attachments.indexOf(image), 'is_deleted', true)}
            >
              <i className="fa fa-trash-o" aria-hidden="true" />
            </Button>
          )}
        </div>
      )}
      {!readonly && !image && (
        <Dropzone accept={{ 'image/*': [] }} multiple={false} onDrop={handleDrop} className="attachment-dropzone">
          Drop an image here, or click to upload.
        </Dropzone>
      )}
    </Form.Group>
  );
};

DeviceImageUpload.propTypes = {
  deviceDescription: PropTypes.instanceOf(DeviceDescription).isRequired,
  store: PropTypes.object.isRequired,
  readonly: PropTypes.bool,
};

export default DeviceImageUpload;
