import ApiClient from 'src/api_clients/ChemotionApiClient';

// Admin-only (Chemotion::AuditEventsAPI). actor_type 'guest' means guest activity, including external-user actors.
// Paging comes from the Kaminari response headers, as in the element list fetchers.
export default class AuditEventsFetcher {
  static fetchEvents(params = {}) {
    const query = new URLSearchParams(
      Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== '')
    );
    return ApiClient.getJson(`/api/v1/admin/audit_events?${query}`, {
      handleResponseSuccess: (response) => response.json().then((json) => ({
        audit_events: json.audit_events || [],
        page: parseInt(response.headers.get('X-Page'), 10) || 1,
        pages: parseInt(response.headers.get('X-Total-Pages'), 10) || 1,
        total: parseInt(response.headers.get('X-Total'), 10) || 0,
      })),
    });
  }

  static fetchActions() {
    return ApiClient.getJson('/api/v1/admin/audit_events/actions');
  }
}
