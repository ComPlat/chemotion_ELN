import React, { useContext, useState } from 'react';
import PropTypes from 'prop-types';
import { Card, Button, Form } from 'react-bootstrap';
import { Select } from 'src/components/common/Select';
import MessagesFetcher from 'src/fetchers/MessagesFetcher';
import { StoreContext } from 'src/stores/mobx/RootStore';

// same limit as Usecases::GroupMessages::Create::MAX_CONTENT_LENGTH
const MAX_CONTENT_LENGTH = 2000;

const MyGroupMessages = ({ groups }) => {
  const { notifications } = useContext(StoreContext);
  const [selectedGroupId, setSelectedGroupId] = useState(null);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  const groupOptions = groups.map((group) => ({ value: group.id, label: group.name }));
  const selectedOption = groupOptions.find((option) => option.value === selectedGroupId) ?? null;

  const sendMessage = (event) => {
    event.preventDefault(); // a submitted form would reload the page

    if (message.trim() === '') {
      notifications.add({ message: 'Please enter a message.', level: 'warning' });
      return;
    }
    if (!selectedOption) {
      notifications.add({ message: 'Please select a group.', level: 'warning' });
      return;
    }

    setSending(true);
    MessagesFetcher.sendGroupMessage(selectedOption.value, { content: message })
      .then((result) => {
        // an error answer (403, 422) arrives as { error: '...' }, a network error as undefined
        if (!result || result.error) {
          notifications.add({ message: result?.error ?? 'The message could not be sent.', level: 'error' });
          return;
        }
        notifications.add({ message: `Message sent to ${selectedOption.label}.`, level: 'success' });
        setMessage('');
      })
      .finally(() => setSending(false));
  };

  return (
    <Card border="info">
      <Card.Header>
        Message to Group
      </Card.Header>
      <Card.Body>
        <Form onSubmit={sendMessage}>
          <Form.Group controlId="formControlsTextarea">
            <Form.Label>Message</Form.Label>
            <Form.Control
              as="textarea"
              placeholder="Message..."
              rows="20"
              maxLength={MAX_CONTENT_LENGTH}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
            />
          </Form.Group>
          <Select
            value={selectedOption}
            onChange={(option) => setSelectedGroupId(option?.value ?? null)}
            options={groupOptions}
            placeholder="Select your group"
            className="mt-3"
          />
          <Button type="submit" variant="primary" className="mt-3" disabled={sending}>
            Send
          </Button>
        </Form>
      </Card.Body>
    </Card>
  );
};

MyGroupMessages.propTypes = {
  groups: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.number.isRequired,
    name: PropTypes.string,
  })).isRequired,
};

export default MyGroupMessages;
