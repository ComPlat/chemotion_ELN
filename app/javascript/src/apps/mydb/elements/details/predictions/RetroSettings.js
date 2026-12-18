import React from 'react';
import PropTypes from 'prop-types';
import {
  Button, Collapse, Col, Form, OverlayTrigger, Popover, Row
} from 'react-bootstrap';

export const RETRO_DEFAULT_SETTINGS = {
  max_ppg: 100, expansion_time: 60, max_depth: 4, max_branching: 25, forbidden_molecule: ''
};

const FIELDS = [
  {
    key: 'max_ppg', label: 'Price limit ($ per gram)', min: 1, max: 1000,
    details: 'The most you would pay per gram of a starting material. A higher limit allows pricier chemicals.'
  },
  {
    key: 'expansion_time', label: 'Search time (seconds)', min: 10, max: 180,
    details: 'How long the search runs. Longer can find more routes. A search at the limit can vary between runs.'
  },
  {
    key: 'max_depth', label: 'Steps', min: 1, max: 6,
    details: 'The longest route to look for, in reaction steps.'
  },
  {
    key: 'max_branching', label: 'Alternatives per step', min: 5, max: 50,
    details: 'How many reactions are tried at each step. More can find more routes but is slower.'
  },
];

const AVOID_DETAILS = 'A chemical no route may contain. Type it as a SMILES code, one molecule only. '
  + 'Example: CC(=O)OC(C)=O is acetic anhydride.';

const InfoIcon = ({ id, label, children }) => (
  <OverlayTrigger
    placement="top"
    trigger={['hover', 'focus']}
    overlay={<Popover id={id}><Popover.Body>{children}</Popover.Body></Popover>}
  >
    <i className="fa fa-info-circle ms-1 text-secondary" role="button" tabIndex={0} aria-label={`About ${label}`} />
  </OverlayTrigger>
);

InfoIcon.propTypes = {
  id: PropTypes.string.isRequired,
  label: PropTypes.string.isRequired,
  children: PropTypes.node.isRequired,
};

const numberOrText = PropTypes.oneOfType([PropTypes.number, PropTypes.string]);

const RetroSettings = ({
  open, onToggle, settings, onChange, onReset
}) => (
  <div className="mb-2">
    <Button
      variant="link"
      size="sm"
      className="p-0"
      aria-expanded={open}
      onClick={onToggle}
    >
      <i className={`fa fa-chevron-${open ? 'up' : 'down'} me-1`} aria-hidden="true" />
      Search settings
    </Button>
    <Collapse in={open}>
      <div>
        <Form className="border rounded p-2 mt-1" onSubmit={(event) => event.preventDefault()}>
          <Row className="g-2">
            {FIELDS.map(({
              key, label, min, max, details
            }) => (
              <Col key={key} xs={6} lg={3}>
                <Form.Group controlId={`retro-setting-${key}`}>
                  <Form.Label className="small mb-0">
                    {label}
                    <InfoIcon id={`retro-info-${key}`} label={label}>{details}</InfoIcon>
                  </Form.Label>
                  <Form.Control
                    size="sm"
                    type="number"
                    min={min}
                    max={max}
                    value={settings[key]}
                    onChange={(event) => onChange({ [key]: event.target.value })}
                  />
                </Form.Group>
              </Col>
            ))}
            <Col xs={12} lg={9}>
              <Form.Group controlId="retro-setting-forbidden_molecule">
                <Form.Label className="small mb-0">
                  Molecule to avoid (SMILES)
                  <InfoIcon id="retro-info-forbidden_molecule" label="molecule to avoid">{AVOID_DETAILS}</InfoIcon>
                </Form.Label>
                <Form.Control
                  size="sm"
                  type="text"
                  placeholder="e.g. CC(=O)OC(C)=O"
                  value={settings.forbidden_molecule}
                  onChange={(event) => onChange({ forbidden_molecule: event.target.value })}
                />
              </Form.Group>
            </Col>
            <Col xs={12} lg={3} className="d-flex align-items-end justify-content-end">
              <Button variant="outline-secondary" size="sm" onClick={onReset}>
                Reset to defaults
              </Button>
            </Col>
          </Row>
        </Form>
      </div>
    </Collapse>
  </div>
);

RetroSettings.propTypes = {
  open: PropTypes.bool.isRequired,
  onToggle: PropTypes.func.isRequired,
  settings: PropTypes.shape({
    max_ppg: numberOrText,
    expansion_time: numberOrText,
    max_depth: numberOrText,
    max_branching: numberOrText,
    forbidden_molecule: PropTypes.string,
  }).isRequired,
  onChange: PropTypes.func.isRequired,
  onReset: PropTypes.func.isRequired,
};

export default RetroSettings;
