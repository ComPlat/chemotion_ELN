import ApiClient from 'src/api_clients/ChemotionApiClient';

const TPA_ENDPOINT = '/api/v1/third_party_apps';
const TPA_ENDPOINT_ADMIN = `${TPA_ENDPOINT}/admin`;

export default class ThirdPartyAppFetcher {
  static fetchThirdPartyApps(id = null) {
    const url = id ? `${TPA_ENDPOINT}/${id}` : TPA_ENDPOINT;
    return ApiClient.getJson(url);
  }

  static createOrUpdateThirdPartyApp(id, name, url, fileTypes) {
    const idPath = id ? `/${id}` : '';
    const path = `${TPA_ENDPOINT_ADMIN}${idPath}`;
    // eslint-disable-next-line camelcase
    const body = { name, url, file_types: fileTypes };

    if (id) { return ApiClient.putJson(path, { body }); }
    return ApiClient.postJson(path, { body });
  }

  static deleteThirdPartyApp(id) {
    return ApiClient.deleteRequest(`${TPA_ENDPOINT_ADMIN}/${id}`);
  }

  static fetchAttachmentToken(attID, appID) {
    const queryParams = new URLSearchParams({ attID, appID }).toString();
    const url = `${TPA_ENDPOINT}/token?${queryParams}`;
    return ApiClient.getJson(url);
  }

  static getHandlerUrl(attID, type) {
    const queryParams = new URLSearchParams({ attID, type }).toString();
    const url = `${TPA_ENDPOINT}/url?${queryParams}`;
    return ApiClient.getJson(url);
  }

  // POST: the row selection can be hundreds of uuids, too long for a query string.
  // Rejects with the server's error message, so the caller never opens an error body as a URL.
  static fetchVariationsToken(reactionID, appID, variationUuids, columnOrder = []) {
    return ApiClient.postJson(`${TPA_ENDPOINT}/variations_token`, {
      body: {
        reactionID, appID, variationUuids, columnOrder
      },
      // An error answer may be an HTML page (a proxy's 502 or 413): report its status then.
      handleResponseSuccess: (response) => {
        if (response.ok) {
          // A login page served with 200 after the session expired is not JSON either.
          return response.json().catch(() => {
            throw new Error('Unexpected answer from the server. Reload the page and try again.');
          });
        }
        return response.json().catch(() => ({})).then((json) => {
          throw new Error(json?.error ?? `Request failed with status ${response.status}`);
        });
      },
      handleResponseError: (error) => { throw error; },
    });
  }
}
