import React, { useContext, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Form } from 'react-bootstrap';
import AppModal from 'src/components/common/AppModal';
import { StoreContext } from 'src/stores/mobx/RootStore';

const RenameCollectionModal = ({ collection, onHide }) => {
  const collectionsStore = useContext(StoreContext).collections;
  const [label, setLabel] = useState(collection.label || '');
  const [saving, setSaving] = useState(false);
  const inputRef = useRef(null);

  const trimmedLabel = label.trim();
  const canSave = !saving && trimmedLabel !== '' && trimmedLabel !== collection.label;

  const handleSave = async () => {
    if (!canSave) return;

    setSaving(true);
    const renamed = await collectionsStore.renameCollection(collection.id, trimmedLabel);
    if (renamed) {
      onHide();
    } else {
      setSaving(false);
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    handleSave();
  };

  return (
    <AppModal
      show
      onHide={onHide}
      dismissDisabled={saving}
      onEntered={() => inputRef.current?.select()}
      title="Rename collection"
      primaryActionLabel={saving ? 'Saving…' : 'Rename'}
      onPrimaryAction={handleSave}
      primaryActionDisabled={!canSave}
    >
      <Form onSubmit={handleSubmit}>
        <Form.Group controlId={`rename-collection-${collection.id}`}>
          <Form.Label>Collection name</Form.Label>
          <Form.Control
            type="text"
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            disabled={saving}
            ref={inputRef}
          />
        </Form.Group>
      </Form>
    </AppModal>
  );
};

RenameCollectionModal.propTypes = {
  collection: PropTypes.shape({
    id: PropTypes.number.isRequired,
    label: PropTypes.string,
  }).isRequired,
  onHide: PropTypes.func.isRequired,
};

export default RenameCollectionModal;
