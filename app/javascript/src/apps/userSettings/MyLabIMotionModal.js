import React from 'react';
import PropTypes from 'prop-types';
import { Button } from 'react-bootstrap';
import { AiModelSettings } from 'chem-generic-ui';
import AppModal from 'src/components/common/AppModal';

const MyLabIMotionModal = ({ show, onHide, onBack }) => {
  const goBack = () => {
    onHide();
    onBack();
  };

  return (
    <AppModal
      show={show}
      onHide={onHide}
      title="My LabIMotion"
      closeLabel="Close"
      extendedFooter={
        onBack ? (
          <Button variant="secondary" onClick={goBack}>
            Back
          </Button>
        ) : undefined
      }
    >
      {show && <AiModelSettings />}
    </AppModal>
  );
};

MyLabIMotionModal.propTypes = {
  show: PropTypes.bool.isRequired,
  onHide: PropTypes.func.isRequired,
  onBack: PropTypes.func,
};

MyLabIMotionModal.defaultProps = {
  onBack: null,
};

export default MyLabIMotionModal;
