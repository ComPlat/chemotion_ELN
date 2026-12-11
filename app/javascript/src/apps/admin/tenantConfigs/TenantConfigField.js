import React from 'react';
import PropTypes from 'prop-types';
import {
  Button, Form, InputGroup
} from 'react-bootstrap';

// Editor kind per declared type in config/app_config.yml (see AppConfigTypecaster); other types get the text field.
const KINDS = {
  Boolean: 'boolean', Integer: 'integer', Array: 'json', JSON: 'json',
};

// Kinds whose empty field means "no value": submitted as null, which removes the tenant value
// (the default applies again) instead of storing an empty string.
const BLANK_IS_UNSET = ['integer', 'json', 'text'];

export const valueKind = (entry) => {
  if (entry.secret) return 'secret';
  return KINDS[entry.type] || 'text';
};

// A secret's value never reaches the browser, so its draft starts empty:
// empty = keep, typed text = replace, null = clear.
export const initialDraft = (kind, value) => {
  switch (kind) {
    case 'secret': return '';
    case 'boolean': return value === true;
    case 'json': return value == null ? '' : JSON.stringify(value, null, 2);
    default: return value == null ? '' : String(value);
  }
};

// An empty integer / JSON / text field submits null (see BLANK_IS_UNSET).
export const parseDraft = (kind, draft) => {
  if (BLANK_IS_UNSET.includes(kind) && String(draft).trim() === '') return { value: null };

  switch (kind) {
    case 'integer': {
      const parsed = Number(draft);
      if (Number.isNaN(parsed)) return { error: 'not a number' };
      if (!Number.isInteger(parsed)) return { error: 'must be a whole number' };
      return { value: parsed };
    }
    case 'json': {
      try {
        return { value: JSON.parse(draft) };
      } catch (error) {
        return { error: `invalid JSON: ${error.message}` };
      }
    }
    default: return { value: draft }; // boolean, secret, text
  }
};

const SECRET_STATES = {
  set: { icon: 'fa-info-circle text-success', text: 'Set — leave empty to keep it, type to replace it' },
  unset: { icon: 'fa-info-circle text-muted', text: 'Not set' },
  clearing: { icon: 'fa-trash text-danger', text: 'Will be removed when you save' },
};

const TenantConfigField = ({
  entry, label, draft, error, disabled, onChange
}) => {
  const kind = valueKind(entry);
  const readOnly = entry.read_only;
  const locked = readOnly || disabled;
  const change = (next) => onChange(entry.key, next);

  const labelContent = (
    <span className="d-inline-flex flex-wrap align-items-center gap-2">
      {readOnly && <i className="fa fa-lock" aria-hidden="true" />}
      <span className="tenant-config-field__key">{label || entry.key}</span>
    </span>
  );

  // Clear only for a tenant value (secret_clearable): an operator value (ENV) or a default would keep the secret set.
  const secretEditor = () => {
    const isSet = entry.value != null;
    const clearing = draft === null;
    let state = isSet ? SECRET_STATES.set : SECRET_STATES.unset;
    if (clearing) state = SECRET_STATES.clearing;
    const canClear = entry.secret_clearable && !readOnly;

    return (
      <>
        <InputGroup hasValidation>
          <Form.Control
            type="password"
            autoComplete="new-password"
            placeholder={isSet && !clearing ? '••••••••' : ''}
            value={clearing ? '' : draft}
            disabled={locked || clearing}
            isInvalid={Boolean(error)}
            onChange={(event) => change(event.target.value)}
          />
          {canClear && (
            <Button
              variant={clearing ? 'outline-secondary' : 'outline-danger'}
              disabled={disabled}
              onClick={() => change(clearing ? '' : null)}
            >
              {clearing ? 'Undo' : 'Clear'}
            </Button>
          )}
          <Form.Control.Feedback type="invalid">{error}</Form.Control.Feedback>
        </InputGroup>
        {!readOnly && (
          <Form.Text className="tenant-config-field__secret-state d-block">
            <i className={`fa ${state.icon} me-1`} aria-hidden="true" />
            {state.text}
          </Form.Text>
        )}
      </>
    );
  };

  const editor = () => {
    if (kind === 'secret') return secretEditor();
    if (kind === 'boolean') {
      return (
        <Form.Check
          type="checkbox"
          label={labelContent}
          checked={draft === true}
          disabled={locked}
          isInvalid={Boolean(error)}
          feedback={error}
          feedbackType="invalid"
          className="mt-4 pt-1"
          onChange={(event) => change(event.target.checked)}
        />
      );
    }
    if (kind === 'json') {
      return (
        <>
          <Form.Control
            as="textarea"
            size="sm"
            rows={4}
            className="font-monospace"
            value={draft}
            disabled={locked}
            isInvalid={Boolean(error)}
            onChange={(event) => change(event.target.value)}
          />
          <Form.Control.Feedback type="invalid">{error}</Form.Control.Feedback>
        </>
      );
    }
    return (
      <>
        <Form.Control
          type={kind === 'integer' ? 'number' : 'text'}
          step={kind === 'integer' ? 1 : undefined}
          value={draft}
          disabled={locked}
          isInvalid={Boolean(error)}
          onChange={(event) => change(event.target.value)}
        />
        <Form.Control.Feedback type="invalid">{error}</Form.Control.Feedback>
      </>
    );
  };

  return (
    <Form.Group controlId={`tenant-config-${entry.key}`} className="tenant-config-field">
      {kind !== 'boolean' && <Form.Label className="d-block">{labelContent}</Form.Label>}
      {editor()}
      {readOnly && (
        <Form.Text className="d-block">
          Managed by the operator — read-only
        </Form.Text>
      )}
      {entry.description && (
        <Form.Text className="d-block">
          {entry.description}
        </Form.Text>
      )}
    </Form.Group>
  );
};

TenantConfigField.propTypes = {
  entry: PropTypes.shape({
    key: PropTypes.string.isRequired,
    // eslint-disable-next-line react/forbid-prop-types
    value: PropTypes.any,
    description: PropTypes.string,
    read_only: PropTypes.bool,
    secret: PropTypes.bool,
    secret_clearable: PropTypes.bool,
    type: PropTypes.string,
  }).isRequired,
  label: PropTypes.string,
  // string / boolean; null only for a secret marked to be cleared
  draft: PropTypes.oneOfType([PropTypes.string, PropTypes.bool]),
  error: PropTypes.string,
  disabled: PropTypes.bool,
  onChange: PropTypes.func,
};

TenantConfigField.defaultProps = {
  label: null,
  draft: null,
  error: null,
  disabled: false,
  onChange: () => {},
};

export default TenantConfigField;
