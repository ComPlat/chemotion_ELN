import React, { useState, useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { Alert, Button, OverlayTrigger, Tooltip } from 'react-bootstrap';
import { copyToClipboard } from 'src/utilities/clipboard';

// Status alerts often carry the one thing a user needs to pass on verbatim — a
// provider error body, an endpoint, a stack-ish message. Selecting it by hand
// inside a dismissible alert is fiddly, so every alert gets a copy button next
// to its close button.
//
// Both buttons are rendered here rather than using Alert's own `dismissible`
// close button: that one is a bare glyph on the alert's own background, and the
// two would not look like a pair. `variant="light"` plus an explicit border
// keeps them legible against the tinted background of any alert variant.

const COPY_ICONS = {
  idle:   'fa fa-clipboard',
  copied: 'fa fa-check',
  failed: 'fa fa-exclamation-triangle',
};

const COPY_LABELS = {
  idle:   'Copy message',
  copied: 'Copied',
  failed: 'Copy failed — press Ctrl+C',
};

const CopyableAlert = ({
  variant, onClose, className, children
}) => {
  const [copyState, setCopyState] = useState('idle');
  const resetTimer = useRef(null);
  useEffect(() => () => clearTimeout(resetTimer.current), []);

  const handleCopy = async () => {
    const ok = await copyToClipboard(children);
    setCopyState(ok ? 'copied' : 'failed');
    clearTimeout(resetTimer.current);
    resetTimer.current = setTimeout(() => setCopyState('idle'), 2000);
  };

  const buttonClass = 'border border-secondary-subtle d-inline-flex align-items-center justify-content-center';

  return (
    <Alert
      variant={variant}
      className={`d-flex align-items-start gap-2 ${className}`}
    >
      {/* minWidth:0 lets a long, unbroken error string wrap instead of pushing
          the buttons out of the alert. */}
      <div className="flex-grow-1 text-break" style={{ minWidth: 0 }}>{children}</div>
      <div className="d-flex gap-1 flex-shrink-0">
        <OverlayTrigger
          placement="top"
          overlay={<Tooltip id="copyable-alert-copy">{COPY_LABELS[copyState]}</Tooltip>}
        >
          <Button
            size="sm"
            variant="light"
            className={buttonClass}
            onClick={handleCopy}
            aria-label={COPY_LABELS[copyState]}
          >
            <i className={COPY_ICONS[copyState]} />
          </Button>
        </OverlayTrigger>
        <Button
          size="sm"
          variant="light"
          className={buttonClass}
          onClick={onClose}
          aria-label="Close"
        >
          <i className="fa fa-times" />
        </Button>
      </div>
    </Alert>
  );
};

CopyableAlert.propTypes = {
  variant:   PropTypes.string,
  onClose:   PropTypes.func.isRequired,
  className: PropTypes.string,
  // The message, also what the copy button puts on the clipboard.
  children:  PropTypes.string.isRequired,
};

CopyableAlert.defaultProps = {
  variant:   'info',
  className: '',
};

export default CopyableAlert;
