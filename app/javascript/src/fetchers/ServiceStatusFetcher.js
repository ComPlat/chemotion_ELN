import ApiClient from 'src/api_clients/ChemotionApiClient';

// Admin-only shared-service contract status (Chemotion::ServiceStatusAPI).
export default class ServiceStatusFetcher {
  static fetchStatus() {
    return ApiClient.getJson('/api/v1/admin/service_status');
  }
}
