import ApiClient from 'src/api_clients/ChemotionApiClient';

// Admin-only (Chemotion::TenantConfigItemAPI). A set secret is answered as the placeholder, never its value.
// PUT saves one section's changed keys all or nothing (null removes the tenant value) and answers the saved
// items in the GET shape, or 422 with { error, errors: { key: message } }.
export default class TenantConfigItemsFetcher {
  static fetchConfigItems() {
    return ApiClient.getJson('/api/v1/admin/tenant_config_items');
  }

  static updateConfigItems(params = {}) {
    return ApiClient.putJson('/api/v1/admin/tenant_config_items', { body: params });
  }
}
