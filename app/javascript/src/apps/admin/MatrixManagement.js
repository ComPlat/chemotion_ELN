import React from 'react';
import {
  Table, Button, Form, Tooltip, OverlayTrigger, InputGroup
} from 'react-bootstrap';
import * as uuid from 'uuid';
import { AsyncSelect } from 'src/components/common/Select';
import AdminFetcher from 'src/fetchers/AdminFetcher';
import { StoreContext } from 'src/stores/mobx/RootStore';
import AppModal from 'src/components/common/AppModal';
import { selectUserOptionFormater } from 'src/utilities/selectHelper';

const editTooltip = <Tooltip id="edit_tooltip">Edit Permission</Tooltip>;
const jsonTooltip = <Tooltip id="edit_tooltip">Edit JSON</Tooltip>;

const loadUserByName = (input) => {
  if (!input) {
    return Promise.resolve({ options: [] });
  }
  return AdminFetcher.fetchUsersByNameType(input, 'Person,Group')
    .then((res) => selectUserOptionFormater({ data: res, withType: true }))
    .catch((errorMessage) => {
      console.log(errorMessage);
    });
};

export default class MatrixManagement extends React.Component {
  static contextType = StoreContext;
  constructor(props) {
    super(props);

    this.state = {
      matrices: [],
      matrice: {},
      showEditModal: false,
      showJsonModal: false,
      showJsonBtn: false,
      jsonText: '',
      jsonError: '',
      includeUsers: null,
      excludeUsers: null
    };

    this.edit = this.edit.bind(this);
    this.editJson = this.editJson.bind(this);
    this.handleChange = this.handleChange.bind(this);
    this.handleIncludeUser = this.handleIncludeUser.bind(this);
    this.handleExcludeUser = this.handleExcludeUser.bind(this);
    this.handleSave = this.handleSave.bind(this);
    this.handleJsonSave = this.handleJsonSave.bind(this);
    this.handleClose = this.handleClose.bind(this);
    this.handleJsonClose = this.handleJsonClose.bind(this);
    this.onChangeJson = this.onChangeJson.bind(this);
    this.notification = this.notification.bind(this);
  }

  componentDidMount() {
    this.fetchMatrices();
  }

  handleChange(val) {
    const { matrice } = this.state;
    matrice.enabled = (val === true);
    this.setState({
      matrice
    });
  }

  handleIncludeUser(val) {
    this.setState({ includeUsers: val });
  }

  handleExcludeUser(val) {
    this.setState({ excludeUsers: val });
  }

  notification({ title, message, level }) {
    this.context.notifications.add({
      title,
      message,
      level,
      position: 'tc',
      uid: uuid.v4()
    });
  }

  handleSave(matrice) {
    const { includeUsers, excludeUsers } = this.state;

    const params = {
      id: matrice.id,
      label: this.m_label.value.trim(),
      enabled: matrice.enabled,
    };

    params.include_ids = (includeUsers ?? []).map((u) => u.value);
    params.exclude_ids = (excludeUsers ?? []).map((u) => u.value);

    AdminFetcher.updateMatrice(params)
      .then((result) => {
        if (result.error) {
          this.notification({ title: `Function [${matrice.name}]`, level: 'error', message: result.error });
          return false;
        }
        this.notification({ title: `Function [${matrice.name}]`, level: 'info', message: 'Updated successfully' });
        this.setState({
          showEditModal: false, includeUsers: null, excludeUsers: null, matrice: {}
        });
        this.m_label.value = '';
        this.fetchMatrices();
        return true;
      });
  }

  handleJsonSave(matrice) {
    AdminFetcher.updateMatrice({ id: matrice.id, configs: matrice.configs })
      .then((result) => {
        if (result.error) {
          this.notification({ title: `Function [${matrice.name}]`, level: 'error', message: result.error });
          return false;
        }
        this.notification({
          title: `Function [${matrice.name}]`,
          level: 'info',
          message: 'JSON Configuration updated successfully'
        });
        this.setState({ showJsonModal: false, showJsonBtn: false, matrice: {} });
        this.fetchMatrices();
        return true;
      });
  }

  handleClose() {
    this.setState({ showEditModal: false });
  }

  handleJsonClose() {
    this.setState({ showJsonModal: false });
  }

  onChangeJson(text) {
    const { matrice } = this.state;
    if (!text.trim()) {
      this.setState({ jsonText: text, jsonError: '', showJsonBtn: false });
      return;
    }
    try {
      const parsed = JSON.parse(text);
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Configurations must be a JSON object, e.g. { "ai_uids": [109] }');
      }
      matrice.configs = parsed;
      this.setState({
        matrice, jsonText: text, jsonError: '', showJsonBtn: true
      });
    } catch (err) {
      this.setState({ jsonText: text, jsonError: err.message, showJsonBtn: false });
    }
  }

  editJson(matrice) {
    this.setState({
      showJsonModal: true,
      showEditModal: false,
      matrice,
      jsonText: JSON.stringify(matrice.configs || {}, null, 2),
      jsonError: '',
      showJsonBtn: false,
    });
  }

  edit(matrice) {
    this.setState({
      showEditModal: true,
      showJsonModal: false,
      matrice,
      includeUsers: matrice.include_users,
      excludeUsers: matrice.exclude_users,
    });
  }

  fetchMatrices() {
    AdminFetcher.fetchMatrices()
      .then((result) => {
        this.setState({ matrices: result.matrices });
      });
  }

  renderList() {
    const { matrices } = this.state;
    const tbody = matrices && matrices.map((e, idx) => (
      <tbody key={`tbody_${e.id}`}>
        <tr
          key={`row_${e.id}`}
          id={`row_${e.id}`}
        >
          <td>{idx + 1}</td>
          <td>
            <OverlayTrigger placement="bottom" overlay={editTooltip}>
              <Button
                size="sm"
                variant="info"
                onClick={() => this.edit(e)}
                className="me-1"
                aria-label="Edit permission"
              >
                <i className="fa fa-pencil-square-o" />
              </Button>
            </OverlayTrigger>

            <OverlayTrigger placement="bottom" overlay={jsonTooltip}>
              <Button
                size="sm"
                variant="warning"
                onClick={() => this.editJson(e)}
                className="me-1"
                aria-label="Edit JSON configuration"
              >
                <i className="fa fa-cog" />
              </Button>
            </OverlayTrigger>
          </td>
          <td>{e.id}</td>
          <td>{e.name}</td>
          <td>{e.label}</td>
          <td>{e.enabled === true ? 'true' : 'false'}</td>
          <td>{e.include_users.map((u) => u.label).join(', ')}</td>
          <td>{e.exclude_users.map((u) => u.label).join(', ')}</td>
        </tr>
      </tbody>
    ));

    return (
      <div>
        <Table responsive condensed hover className="border">
          <thead>
            <tr className="bg-gray-200">
              <th>#</th>
              <th>Actions</th>
              <th>ID</th>
              <th>Function name</th>
              <th>Description</th>
              <th>Set globally</th>
              <th>Enabled for</th>
              <th>Disabled for</th>
            </tr>
          </thead>
          {tbody}
        </Table>
      </div>
    );
  }

  renderEditModal() {
    const {
      matrice, includeUsers, excludeUsers, showEditModal
    } = this.state;

    return (
      <AppModal
        show={showEditModal}
        onHide={this.handleClose}
        title="Edit Permisson"
        primaryActionLabel="Update"
        onPrimaryAction={() => this.handleSave(matrice)}
      >
        <Form className="row g-3">
          <Form.Group controlId="formControlId">
            <InputGroup>
              <InputGroup.Text>ID</InputGroup.Text>
              <Form.Control type="text" defaultValue={matrice.id} readOnly />
            </InputGroup>
          </Form.Group>
          <Form.Group controlId="formControlName">
            <InputGroup>
              <InputGroup.Text>Function name</InputGroup.Text>
              <Form.Control type="text" defaultValue={matrice.name} readOnly />
            </InputGroup>
          </Form.Group>
          <Form.Group controlId="formControlLabel">
            <InputGroup>
              <InputGroup.Text>Description</InputGroup.Text>
              <Form.Control type="text" defaultValue={matrice.label} ref={(ref) => { this.m_label = ref; }} />
            </InputGroup>
          </Form.Group>
          <Form.Group controlId="formControlLabel">
            <Form.Check
              inline
              type="checkbox"
              checked={matrice.enabled}
              onChange={(e) => this.handleChange(!matrice.enabled, e)}
              label="Enable globally"
              className="fs-5"
            />
            <p className="ms-3 fs-6">
              (When [checked], all users can see/use this feature,
              when [unchecked], only allowed users can see/use this function)
            </p>
          </Form.Group>
          <Form.Group>
            <Form.Label>Include Users</Form.Label>
            <AsyncSelect
              isMulti
              value={includeUsers}
              matchProp="name"
              placeholder="Select..."
              loadOptions={loadUserByName}
              onChange={this.handleIncludeUser}
              menuPosition="fixed"
            />
          </Form.Group>
          <Form.Group>
            <Form.Label>Exclude Users</Form.Label>
            <AsyncSelect
              isMulti
              value={excludeUsers}
              matchProp="name"
              placeholder="Select..."
              loadOptions={loadUserByName}
              onChange={this.handleExcludeUser}
              menuPosition="fixed"
            />
          </Form.Group>
        </Form>
      </AppModal>
    );
  }

  renderJsonModal() {
    const {
      matrice, showJsonBtn, showJsonModal, jsonText, jsonError
    } = this.state;

    return (
      <AppModal
        show={showJsonModal}
        onHide={this.handleJsonClose}
        title="JSON Configurations"
        primaryActionLabel="Update"
        onPrimaryAction={() => this.handleJsonSave(matrice)}
        primaryActionDisabled={!showJsonBtn}
      >
        <Form className="row g-3">
          <Form.Group controlId="formControlId">
            <InputGroup>
              <InputGroup.Text>ID</InputGroup.Text>
              <Form.Control type="text" defaultValue={matrice.id} readOnly />
            </InputGroup>
          </Form.Group>
          <Form.Group controlId="formControlName">
            <InputGroup>
              <InputGroup.Text>Function name</InputGroup.Text>
              <Form.Control type="text" defaultValue={matrice.name} readOnly />
            </InputGroup>
          </Form.Group>
          <Form.Group controlId="formControlJson">
            <Form.Label>Configurations (JSON)</Form.Label>
            <Form.Control
              as="textarea"
              rows={12}
              className="font-monospace"
              value={jsonText}
              isInvalid={Boolean(jsonError)}
              spellCheck={false}
              onChange={(e) => this.onChangeJson(e.target.value)}
            />
            <Form.Control.Feedback type="invalid">
              {jsonError}
            </Form.Control.Feedback>
            <Form.Text muted>
              A JSON object. Update stays disabled until it parses.
            </Form.Text>
          </Form.Group>
        </Form>
      </AppModal>
    );
  }

  render() {
    return (
      <div>
        {this.renderList()}
        {this.renderEditModal()}
        {this.renderJsonModal()}
      </div>
    );
  }
}
