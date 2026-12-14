import React, { useCallback, useEffect, useState } from 'react';
import {
  Card, Form, Pagination, Table
} from 'react-bootstrap';
import { Select } from 'src/components/common/Select';
import AuditEventsFetcher from 'src/fetchers/AuditEventsFetcher';

const PER_PAGE = 50;

const AuditEvents = () => {
  const [events, setEvents] = useState([]);
  const [actionOptions, setActionOptions] = useState([]);
  const [eventAction, setEventAction] = useState('');
  const [actorType, setActorType] = useState('');
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);

  const actorOptions = [
    { value: '', label: 'All' },
    { value: 'guest', label: 'Guest activity' },
    { value: 'user', label: 'User' },
    { value: 'system', label: 'System' },
  ];

  // Sets state only in promise callbacks, so the effect below may call it (react-hooks/set-state-in-effect);
  // event handlers set loading themselves first.
  const fetchEvents = useCallback((nextPage) => AuditEventsFetcher.fetchEvents({
    event_action: eventAction, actor_type: actorType, page: nextPage, per_page: PER_PAGE,
  }).then((result) => {
    setEvents((result && result.audit_events) || []);
    setPage(nextPage);
    setPages((result && result.pages) || 1);
  }).finally(() => setLoading(false)), [eventAction, actorType]);

  const load = (nextPage) => {
    setLoading(true);
    fetchEvents(nextPage);
  };

  // the same value again would not re-run the effect — and leave loading on for good
  const changeFilter = (current, setFilter) => (option) => {
    if (option.value === current) return;
    setLoading(true);
    setFilter(option.value);
  };

  useEffect(() => {
    AuditEventsFetcher.fetchActions()
      .then((result) => {
        if (result && result.actions) {
          const options = [{ value: '', label: 'All' }];
          result.actions.map((name) => options.push({ value: name, label: name }));
          setActionOptions(options);
        }
      });
  }, []);

  useEffect(() => { fetchEvents(1); }, [fetchEvents]);

  const metaSummary = (metadata) => Object.entries(metadata || {})
    .filter(([key]) => !['tenant', 'guest'].includes(key))
    .map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
    .join(' · ');

  const renderPagination = () => {
    const minPage = Math.max(page - 2, 1);
    const maxPage = Math.min(minPage + 4, pages);

    const items = Array.from({ length: maxPage - minPage + 1 }, (_, index) => minPage + index)
      .map((pageNumber) => (
        <Pagination.Item
          key={`auditPage${pageNumber}`}
          active={pageNumber === page}
          disabled={loading}
          onClick={() => load(pageNumber)}
        >
          {pageNumber}
        </Pagination.Item>
      ));

    return pages > 1 && (
      <Pagination className="m-0" data-testid="audit-events-pagination">
        <Pagination.First disabled={page === 1 || loading} onClick={() => load(1)} />
        <Pagination.Prev disabled={page === 1 || loading} onClick={() => load(page - 1)} />
        {items}
        {pages > maxPage && (<Pagination.Ellipsis />)}
        <Pagination.Next disabled={page === pages || loading} onClick={() => load(page + 1)} />
        <Pagination.Last disabled={page === pages || loading} onClick={() => load(pages)} />
      </Pagination>
    );
  };

  return (
    <Card>
      <Card.Header className="d-flex justify-content-between align-items-center">
        <span className="fw-bold fs-4">Audit Events</span>
        <div className="d-flex gap-2 mb-3 align-items-end">
          <Form.Group style={{ minWidth: '200px' }}>
            <Form.Label className="mb-1 small">Action</Form.Label>
            <Select
              value={actionOptions.find((f) => f.value === eventAction)}
              options={actionOptions}
              onChange={changeFilter(eventAction, setEventAction)}
              size="sm"
            />
          </Form.Group>
          <Form.Group style={{ minWidth: '200px' }}>
            <Form.Label className="mb-1 small">Actor</Form.Label>
            <Select
              value={actorOptions.find((f) => f.value === actorType)}
              options={actorOptions}
              onChange={changeFilter(actorType, setActorType)}
              data-testid="actor-type-filter"
              size="sm"
            />
          </Form.Group>
        </div>
      </Card.Header>
      <Card.Body>
        <Table responsive hover key="audit-events-list" data-testid="audit-events-table">
          <thead>
            <tr className="bg-dark-subtle">
              <th>Time</th>
              <th>Action</th>
              <th>Actor</th>
              <th>Subject</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            {events.map((event) => (
              <tr key={event.id}>
                <td className="text-nowrap">{new Date(event.created_at).toLocaleString()}</td>
                <td><b>{event.action}</b></td>
                <td>
                  {event.actor_name || event.actor_type}
                </td>
                <td>{event.subject_type ? `${event.subject_type} #${event.subject_id}` : ''}</td>
                <td className="small">{metaSummary(event.metadata)}</td>
              </tr>
            ))}
            {events.length === 0 && !loading && (
              <tr><td colSpan={6} className="text-muted">No events for this filter.</td></tr>
            )}
          </tbody>
        </Table>
        <div className="mt-2 d-flex justify-content-between">
          {renderPagination()}
        </div>
      </Card.Body>
    </Card>
  );
};

export default AuditEvents;
