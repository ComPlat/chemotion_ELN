import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, Table } from 'react-bootstrap';
import ServiceStatusFetcher from 'src/fetchers/ServiceStatusFetcher';

const OK_BADGE = {
  true: { bg: 'success', label: 'ok' },
  false: { bg: 'danger', label: 'MISMATCH' },
  unknown: { bg: 'primary', label: 'unknown' },
};

// A version/contract mismatch is a config error the admin has to see, hence the banner above the table.
const ServiceStatus = () => {
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);

  // Sets state only in promise callbacks, so the mount effect may call it (react-hooks/set-state-in-effect).
  const fetchServices = useCallback(() => ServiceStatusFetcher.fetchStatus()
    .then((result) => setServices((result && result.services) || []))
    .finally(() => setLoading(false)), []);

  useEffect(() => { fetchServices(); }, [fetchServices]);

  const reload = () => {
    setLoading(true);
    fetchServices();
  };

  const mismatches = services.filter((service) => service.ok === false);

  return (
    <Card>
      <Card.Header className="d-flex justify-content-between align-items-center">
        <span className="fw-bold fs-4">Shared Service Status</span>
        <Button size="sm" variant="outline-secondary" onClick={reload} disabled={loading}>
          <i className="fa fa-refresh me-1" />
          Re-check
        </Button>
      </Card.Header>
      <Card.Body>
        {mismatches.length > 0 && (
          <Alert variant="danger" data-testid="mismatch-banner">
            <b>Configuration error:</b>
            {' '}
            {mismatches.map((s) => s.service).join(', ')}
            {' '}
            — version/contract mismatch or unreachable. The app degrades
            controlled; fix the service endpoint or the pinned version in
            Tenant Settings.
          </Alert>
        )}
        <Table responsive hover data-testid="service-status-table">
          <thead>
            <tr className="bg-dark-subtle">
              <th>Service</th>
              <th>Configured</th>
              <th>Reachable</th>
              <th>Version</th>
              <th>Expected</th>
              <th>Status</th>
              <th>Detail</th>
            </tr>
          </thead>
          <tbody>
            {services.map((service) => {
              const badge = OK_BADGE[String(service.ok)] || OK_BADGE.unknown;
              return (
                <tr key={service.service}>
                  <td><b>{service.service}</b></td>
                  <td>{service.configured ? 'yes' : 'no'}</td>
                  <td>
                    {service.reachable === null || service.reachable === undefined
                      ? '—'
                      : String(service.reachable)}
                  </td>
                  <td>{service.version || '—'}</td>
                  <td>{service.expected || '—'}</td>
                  <td><Badge bg={badge.bg}>{badge.label}</Badge></td>
                  <td className="small">{service.error || ''}</td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </Card.Body>
    </Card>
  );
};

export default ServiceStatus;
