import React, { useEffect, useState } from 'react';
import {
  Card,
  Button,
  Table,
  Form,
  Col,
  Row,
} from 'react-bootstrap';
import AppModal from 'src/components/common/AppModal';
import UsersFetcher from 'src/fetchers/UsersFetcher';
import { formatDate } from 'src/utilities/timezoneHelper';

const MyDevices = () => {
  const [currentDevices, setCurrentDevices] = useState([]);
  const [showDeviceMetadataModal, setShowDeviceMetadataModal] = useState(false);
  const [device, setDevice] = useState({});
  const [deviceMetadata, setDeviceMetadata] = useState({});

  useEffect(() => {
    UsersFetcher.fetchCurrentDevices().then((result) => {
      setCurrentDevices(result.currentDevices);
    });
  }, []);

  const fetchDeviceMetadata = (deviceID) => {
    UsersFetcher.fetchDeviceMetadataByDeviceId(deviceID).then((result) => {
      if (result.device_metadata) {
        setDeviceMetadata(result.device_metadata);
      }
    });
  };

  const handleDeviceMetadataModalShow = (currentDevice) => {
    setShowDeviceMetadataModal(true);
    setDevice(currentDevice);
    fetchDeviceMetadata(currentDevice.id);
  };

  const handleDeviceMetadataModalClose = () => {
    setShowDeviceMetadataModal(false);
    setDevice({});
    setDeviceMetadata({});
  };

  const renderDeviceMetadataModal = () => {
    const title = 'Device Metadata';
    return (
      <AppModal
        title={(
          <>
            {device.name}
            {' '}
            Metadata
          </>
        )}
        show={showDeviceMetadataModal}
        onHide={handleDeviceMetadataModalClose}
        closeLabel="Close"
        showFooter
      >
        <Card border="success">
          <Card.Header>
            {title}
          </Card.Header>
          <Card.Body>
            <Form>
              <Form.Group controlId="metadataFormDOI">
                <Form.Label>DOI</Form.Label>
                <Form.Control
                  type="text"
                  defaultValue={deviceMetadata.doi}
                  readOnly
                />
              </Form.Group>
              <Form.Group controlId="metadataFormState">
                <Form.Label>State</Form.Label>
                <Form.Control
                  type="text"
                  defaultValue={deviceMetadata.data_cite_state}
                  readOnly
                />
              </Form.Group>

              <Form.Group controlId="metadataFormURL">
                <Form.Label>URL</Form.Label>
                <Form.Control
                  type="text"
                  defaultValue={deviceMetadata.url}
                  readOnly
                />
              </Form.Group>

              <Form.Group controlId="metadataFormLandingPage">
                <Form.Label>Landing Page</Form.Label>
                <Form.Control
                  type="text"
                  defaultValue={deviceMetadata.landing_page}
                  readOnly
                />
              </Form.Group>
              <Form.Group controlId="metadataFormName">
                <Form.Label>Name</Form.Label>
                <Form.Control
                  type="text"
                  defaultValue={deviceMetadata.name}
                  readOnly
                />
              </Form.Group>
              <Form.Group controlId="metadataFormPublicationYear">
                <Form.Label>Publication Year</Form.Label>
                <Form.Control
                  type="number"
                  defaultValue={deviceMetadata.publication_year}
                  readOnly
                />
              </Form.Group>
              <Form.Group controlId="metadataFormDescription">
                <Form.Label>Description</Form.Label>
                <Form.Control
                  type="text"
                  defaultValue={deviceMetadata.description}
                  readOnly
                />
              </Form.Group>

              {deviceMetadata.dates
                && deviceMetadata.dates.map((dateItem) => (
                  <div key={dateItem.date}>
                    <Col sm={6}>
                      <Form.Group>
                        <Form.Label>Date</Form.Label>
                        <Form.Control
                          type="text"
                          defaultValue={dateItem.date}
                          readOnly
                        />
                      </Form.Group>
                    </Col>
                    <Col sm={6}>
                      <Form.Group>
                        <Form.Label>DateType</Form.Label>
                        <Form.Control
                          type="text"
                          defaultValue={dateItem.dateType}
                          readOnly
                        />
                      </Form.Group>
                    </Col>
                  </div>
                ))}

              <Row>
                <Col sm={12}>
                  <p className="text-right">
                    DataCiteVersion:
                    {' '}
                    {deviceMetadata.data_cite_version}
                    <br />
                    DataCiteUpdatedAt:
                    {' '}
                    {formatDate(deviceMetadata.data_cite_updated_at)}
                    <br />
                  </p>
                </Col>
              </Row>
            </Form>
          </Card.Body>
        </Card>
      </AppModal>
    );
  };

  const tBodyDevices = currentDevices.map((g) => (
    <tbody key={`tbody_${g.id}`}>
      <tr
        key={`row_${g.id}`}
        id={`row_${g.id}`}
        className="fw-bold"
      >
        <td>{g.name}</td>
        <td>{g.name_abbreviation}</td>
        <td>
          <Button
            size="sm"
            type="button"
            variant="info"
            onClick={() => handleDeviceMetadataModalShow(g)}
          >
            <i className="fa fa-laptop" />
          </Button>
        </td>
      </tr>
    </tbody>
  ));

  return (
    <>
      <Card border="info">
        <Card.Header>
          My Devices
        </Card.Header>
        <Card.Body>
          <Table responsive hover>
            <thead>
              <tr>
                <th width="40%">Name</th>
                <th width="10%">Abbreviation</th>
                <th width="50%">&nbsp;</th>
              </tr>
            </thead>
            {tBodyDevices}
          </Table>
        </Card.Body>
      </Card>
      {renderDeviceMetadataModal()}
    </>
  );
};

export default MyDevices;
