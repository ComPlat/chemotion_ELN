import ApiClient from 'src/api_clients/ChemotionApiClient';
import GenericBaseFetcher from 'src/fetchers/GenericBaseFetcher';

export default class GenericSgsFetcher extends GenericBaseFetcher {
  static fetchRepo() {
    return ApiClient.getJson('/api/v1/segments/fetch_repo');
  }

  static createRepo(params) {
    return ApiClient.postJson('/api/v1/segments/create_repo_klass', { body: params });
  }

  static createKlass(params) {
    return ApiClient.postJson('/api/v1/segments/create_segment_klass', { body: params });
  }

  static fetchKlass(elementName = null) {
    const path = elementName == null ? 'klasses' : `klasses?element=${elementName}`;
    return ApiClient.getJson(`/api/v1/segments/${path}`);
  }

  static listSegmentKlass(params = {}) {
    const path = params.is_active === undefined
      ? 'list_segment_klass'
      : `list_segment_klass?is_active=${params.is_active}`;
    return ApiClient.getJson(`/api/v1/segments/${path}`);
  }

  static updateSegmentKlass(params) {
    return ApiClient.postJson('/api/v1/segments/update_segment_klass', { body: params });
  }

  static uploadKlass(params) {
    return ApiClient.postJson('/api/v1/segments/upload_klass', { body: params });
  }

}
