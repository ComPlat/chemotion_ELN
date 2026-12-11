import React, { useState } from 'react';
import PropTypes from 'prop-types';
import {
  Button, Card, Col, Form, Row
} from 'react-bootstrap';
import { omit } from 'lodash';
import { observer } from 'mobx-react';

import TenantConfigField, {
  initialDraft, parseDraft, valueKind
} from 'src/apps/admin/tenantConfigs/TenantConfigField';

const pristineDraft = (entry) => initialDraft(valueKind(entry), entry.value);

// Display grouping only: a nested key sits under its parent path as headline, labelled with its last segment;
// saving still uses the full key.
export const groupEntries = (entries) => {
  const paths = entries.map((entry) => entry.key.split('.'));
  const first = paths.length > 0 ? paths[0][0] : null;
  const shared = paths.length > 0 && paths.every((path) => path.length > 1 && path[0] === first);

  const groups = [];
  entries.forEach((entry, index) => {
    const segments = shared ? paths[index].slice(1) : paths[index];
    const heading = segments.slice(0, -1).join('.').replaceAll('_', ' ');
    let group = groups.find((g) => g.heading === heading);
    if (!group) {
      group = { heading, items: [] };
      groups.push(group);
    }
    group.items.push({ entry, label: segments[segments.length - 1].replaceAll('_', ' ') });
  });
  return groups.sort((a, b) => Number(a.heading !== '') - Number(b.heading !== ''));
};

const TenantConfigSectionPane = ({
  sectionName, entries, onSave
}) => {
  const [drafts, setDrafts] = useState({});
  const [errors, setErrors] = useState({});
  // locked while the PUT runs, so there is no second save
  const [saving, setSaving] = useState(false);

  const draftFor = (entry) => (entry.key in drafts ? drafts[entry.key] : pristineDraft(entry));
  const dirtyEntries = entries.filter((entry) => !entry.read_only && entry.key in drafts);
  const dirty = dirtyEntries.length > 0;

  const handleChange = (key, next) => {
    const entry = entries.find((e) => e.key === key);
    setErrors((previous) => omit(previous, [key]));
    if (next === pristineDraft(entry)) {
      setDrafts((previous) => omit(previous, [key]));
    } else {
      setDrafts((previous) => ({ ...previous, [key]: next }));
    }
  };

  const reset = () => {
    setDrafts({});
    setErrors({});
  };

  const handleSave = async () => {
    const values = {};
    const parseErrors = {};
    dirtyEntries.forEach((entry) => {
      const { value, error } = parseDraft(valueKind(entry), draftFor(entry));
      if (error) {
        parseErrors[entry.key] = error;
      } else {
        values[entry.key] = value;
      }
    });
    if (Object.keys(parseErrors).length > 0) {
      setErrors(parseErrors);
      return;
    }

    setSaving(true);
    const result = await onSave(values);
    setSaving(false);
    if (!result.saved) {
      setErrors(result.errors || {});
      return;
    }
    // dropping the drafts shows the store's saved entries again, so a saved secret returns to the empty field
    setDrafts((previous) => omit(previous, Object.keys(values)));
    setErrors({});
  };

  return (
    <Card className="detail-card card">
      <Card.Header>
        <h4 className="m-0 mb-3">{sectionName.replaceAll('_', ' ')}</h4>
      </Card.Header>
      <div className="detail-card__scroll-container h-100 overflow-hidden mt-2">
        <Card.Body className="mx-3">
          {/* Enter never saves (a section with one text field would submit the form): only the Save button */}
          <Form noValidate onSubmit={(event) => event.preventDefault()}>
            {groupEntries(entries).map((group, index) => (
              <div key={group.heading || '-'}>
                {group.heading &&
                  (<h5 className={`mb-3 ${index !== 0 ? 'border-top pt-4' : ''}`}>{group.heading}</h5>)
                }
                <Row>
                  {group.items.map(({ entry, label }) => (
                    <Col key={entry.key} md={6} className="mb-4">
                      <TenantConfigField
                        entry={entry}
                        label={label}
                        draft={draftFor(entry)}
                        error={errors[entry.key] || null}
                        disabled={saving}
                        onChange={handleChange}
                      />
                    </Col>
                  ))}
                </Row>
              </div>
            ))}
          </Form>
        </Card.Body>
        <Card.Footer>
          <Button variant="ghost" disabled={!dirty || saving} onClick={reset}>
            Reset
          </Button>
          <Button variant="primary" disabled={!dirty || saving} onClick={handleSave}>
            <i className="fa fa-floppy-o me-1" />
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </Card.Footer>
      </div>
    </Card>
  );
};

TenantConfigSectionPane.propTypes = {
  sectionName: PropTypes.string.isRequired,
  entries: PropTypes.arrayOf(PropTypes.shape({ key: PropTypes.string.isRequired })).isRequired,
  onSave: PropTypes.func,
};

TenantConfigSectionPane.defaultProps = {
  onSave: () => Promise.resolve({ saved: false, errors: {} }),
};

export default observer(TenantConfigSectionPane);
