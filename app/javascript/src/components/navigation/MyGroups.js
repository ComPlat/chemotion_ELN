import React, { useState } from 'react';
import PropTypes from 'prop-types';
import {
  Card,
  Button,
  Table,
  Form,
  Col,
  Row,
} from 'react-bootstrap';
import UsersFetcher from 'src/fetchers/UsersFetcher';
import GroupElement from 'src/components/navigation/GroupElement';

const MyGroups = ({ currentUser, currentGroups, setCurrentGroups, refetchCurrentGroups }) => {
  const [newGroup, setNewGroup] = useState({ first_name: '', last_name: '', name_abbreviation: '' });

  const handleInputChange = (field) => (event) => {
    const { value } = event.currentTarget;
    setNewGroup((group) => ({ ...group, [field]: value }));
  };

  const createGroup = () => {
    UsersFetcher.createGroup({ ...newGroup, users: [currentUser.id] }).then((result) => {
      if (result.error) {
        // eslint-disable-next-line no-alert
        alert(result.error);
      } else {
        refetchCurrentGroups();
        setNewGroup({ first_name: '', last_name: '', name_abbreviation: '' });
      }
    });
  };

  const handleDeleteGroup = (currentGroupId) => {
    const groupsWithoutDeletionTarget = currentGroups.filter((cg) => cg.id !== currentGroupId);
    UsersFetcher.destroyGroup(currentGroupId);
    setCurrentGroups(groupsWithoutDeletionTarget);
  };

  const handleDeleteUser = (group, user) => {
    UsersFetcher.removeMember(group.id, user.id)
      .then((result) => {
        if (result.error) {
          // eslint-disable-next-line no-alert
          alert(result.error);
        } else {
          refetchCurrentGroups();
        }
      });
  };

  const tBodyGroups = currentGroups.map((group) => (
    <GroupElement
      group={group}
      key={group.id}
      currentUser={currentUser}
      onDeleteGroup={handleDeleteGroup}
      onDeleteUser={handleDeleteUser}
      onUpdateGroup={refetchCurrentGroups}
    />
  ));

  return (
    <div className="d-flex flex-column gap-3">
      <Card border="success">
        <Card.Header>
          Create new group
        </Card.Header>
        <Card.Body>
          <Form>
            <Row className="align-items-end">
              <Form.Group as={Col} controlId="formInlineFname">
                <Form.Label>Name:</Form.Label>
                <Form.Control
                  type="text"
                  placeholder="eg: AK"
                  value={newGroup.first_name}
                  onChange={handleInputChange('first_name')}
                />
              </Form.Group>
              <Form.Group as={Col} controlId="formInlineLname">
                <Form.Control
                  type="text"
                  placeholder="J. Moriarty"
                  value={newGroup.last_name}
                  onChange={handleInputChange('last_name')}
                />
              </Form.Group>
              <Form.Group as={Col} controlId="formInlineNameAbbr">
                <Form.Label>Name abbreviation:</Form.Label>
                <Form.Control
                  type="text"
                  placeholder="AK-JM"
                  value={newGroup.name_abbreviation}
                  onChange={handleInputChange('name_abbreviation')}
                />
              </Form.Group>
              <Col>
                <Button
                  variant="success"
                  onClick={createGroup}
                >
                  Create new group
                </Button>
              </Col>
            </Row>
          </Form>
        </Card.Body>
      </Card>

      <Card border="info">
        <Card.Header>
          My Groups
        </Card.Header>
        <Card.Body>
          <Table responsive hover>
            <thead>
              <tr>
                <th width="20%">Name</th>
                <th width="10%">Abbreviation</th>
                <th width="20%">Admin by</th>
                <th width="50%">&nbsp;</th>
              </tr>
            </thead>
            {tBodyGroups}
          </Table>
        </Card.Body>
      </Card>
    </div>
  );
};

MyGroups.propTypes = {
  currentUser: PropTypes.shape({ id: PropTypes.number.isRequired }).isRequired,
  currentGroups: PropTypes.arrayOf(PropTypes.shape({ id: PropTypes.number.isRequired })).isRequired,
  setCurrentGroups: PropTypes.func.isRequired,
  refetchCurrentGroups: PropTypes.func.isRequired,
};

export default MyGroups;
