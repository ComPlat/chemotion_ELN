import ApiClient from 'src/api_clients/ChemotionApiClient';
import { rootStore } from 'src/stores/mobx/RootStore';

// A non-2xx answer: keep the server's JSON `error` message when there is one
// (Grape validation, 401/404), otherwise report the HTTP status, e.g. a 504
// HTML page from a proxy when a long retrosynthesis outlasts its timeout.
const readResponse = (response) => {
  if (response.ok) return response.json();

  const fallback = { error: `Prediction request failed (HTTP ${response.status})` };
  return response.json()
    .then((json) => (json?.error ? json : fallback))
    .catch(() => fallback);
};

/**
 * POSTs to a /api/v1/prediction endpoint and reports the outcome as a
 * notification.
 *
 * @param {string} endpoint - path below /api/v1/prediction/
 * @param {object} params - JSON body
 * @param {string|null} successMessage - notification on success; null for none
 * @returns {Promise<object|string>} parsed JSON body; on any failure (server
 *   error, non-2xx status, network error) an object carrying `error`
 */
export default function postPrediction(endpoint, params, successMessage = null) {
  return ApiClient.postJson(`/api/v1/prediction/${endpoint}`, {
    body: params,
    handleResponseSuccess: readResponse,
    handleResponseError: (exception) => ({
      error: `Prediction request failed: ${exception?.message || exception}`,
    }),
  }).then((json) => {
    if (json?.error) {
      rootStore.notificationsStore.add({ message: json.error, level: 'error' });
    } else if (successMessage) {
      rootStore.notificationsStore.add({ message: successMessage, level: 'success' });
    }
    return json;
  });
}
