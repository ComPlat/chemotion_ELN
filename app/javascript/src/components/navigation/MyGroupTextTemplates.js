import React, { useContext, useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { Container, Button, Col, Form, Row } from 'react-bootstrap';
import { Select } from 'src/components/common/Select';
import { StoreContext } from 'src/stores/mobx/RootStore';
import TextTemplatesFetcher from 'src/fetchers/TextTemplatesFetcher';
import TextTemplateActions from 'src/stores/alt/actions/TextTemplateActions';
import { TemplateEditPanel, TemplateListItem } from 'src/components/userSettings/TextTemplates';

const NEW_TEMPLATE = { name: '', data: {} };

const MyGroupTextTemplates = ({ groups }) => {
  const { notifications } = useContext(StoreContext);
  const [templates, setTemplates] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [isNew, setIsNew] = useState(false);
  const [newGroupId, setNewGroupId] = useState(null);

  const groupOptions = groups.map((group) => ({ value: group.id, label: group.name }));
  const selectedGroupOption = groupOptions.find((option) => option.value === newGroupId) ?? null;
  const selectedTemplate = isNew ? NEW_TEMPLATE : templates.find((t) => t.id === selectedId);

  const fetchTemplates = () => TextTemplatesFetcher.fetchGroupTemplates().then((result) => {
    setTemplates((result ?? []).filter((template) => template.editable));
  });

  useEffect(() => { fetchTemplates(); }, []);

  const notifyError = (result, fallback) => {
    notifications.add({ message: result?.error ?? fallback, level: 'error' });
  };

  const afterChange = () => {
    TextTemplateActions.fetchGroupTemplates();
    return fetchTemplates();
  };

  const startNew = () => {
    setIsNew(true);
    setSelectedId(null);
    setNewGroupId(groups.length === 1 ? groups[0].id : null);
  };

  const selectTemplate = (id) => {
    setIsNew(false);
    setSelectedId(id);
  };

  const saveTemplate = (template) => {
    if (!template.name) {
      notifications.add({ message: 'Please enter a name.', level: 'warning' });
      return;
    }
    if (isNew && !newGroupId) {
      notifications.add({ message: 'Please select a group.', level: 'warning' });
      return;
    }

    const request = isNew
      ? TextTemplatesFetcher.createGroupTemplate({ ...template, group_id: newGroupId })
      : TextTemplatesFetcher.updateGroupTemplate(template);
    request.then((result) => {
      if (!result || result.error) {
        notifyError(result, 'The template could not be saved.');
        return;
      }
      afterChange().then(() => selectTemplate(result.id));
    });
  };

  const removeTemplate = (template) => {
    TextTemplatesFetcher.deleteGroupTemplate(template.id).then((result) => {
      if (!result || result.error) {
        notifyError(result, 'The template could not be deleted.');
        return;
      }
      if (template.id === selectedId) setSelectedId(null);
      afterChange();
    });
  };

  return (
    <Container fluid className="d-flex flex-column py-3 px-4" style={{ height: '100%', overflow: 'hidden' }}>
      <div className="d-flex align-items-baseline mb-3">
        <h4 className="fw-bold mb-0">Text Templates for Groups</h4>
      </div>

      <Row className="h-100">
        <Col md={3} className="border-end">
          <div className="border-bottom pb-2 mb-2 text-end">
            <Button size="sm" variant="primary" onClick={startNew}>
              <i className="fa fa-plus me-1" />
              New
            </Button>
          </div>
          {templates.length === 0 && !isNew && (
            <p className="text-muted text-center small mt-3">No group templates yet.</p>
          )}
          {templates.map((template) => (
            <TemplateListItem
              key={template.id}
              name={template.name}
              subtitle={template.group_name}
              selected={!isNew && template.id === selectedId}
              onSelect={() => selectTemplate(template.id)}
              onRemove={() => removeTemplate(template)}
              readOnly={false}
            />
          ))}
        </Col>
        <Col md={9}>
          {selectedTemplate ? (
            <TemplateEditPanel
              key={isNew ? 'new' : selectedId}
              template={selectedTemplate}
              readOnly={false}
              onSave={saveTemplate}
            >
              {isNew && groups.length > 1 && (
                <Col md={6} className="pe-2">
                  <Form.Group className="mb-3">
                    <Form.Label className="fw-medium text-muted small text-uppercase mb-1">Group</Form.Label>
                    <Select
                      value={selectedGroupOption}
                      onChange={(option) => setNewGroupId(option?.value ?? null)}
                      options={groupOptions}
                      placeholder="Select your group"
                    />
                  </Form.Group>
                </Col>
              )}
            </TemplateEditPanel>
          ) : (
            <p className="text-muted text-center mt-5">
              Select a template or click <strong>New</strong> to create one.
            </p>
          )}
        </Col>
      </Row>
    </Container>
  );
};

MyGroupTextTemplates.propTypes = {
  groups: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.number.isRequired,
    name: PropTypes.string,
  })).isRequired,
};

export default MyGroupTextTemplates;
