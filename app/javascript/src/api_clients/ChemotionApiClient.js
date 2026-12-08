/* eslint-disable no-param-reassign */
// TODO: research if the following import can be safely removed
// import 'whatwg-fetch';

// utility functions
const CSRF_META_SELECTOR = 'meta[name="csrf-token"]';

const isSameOrigin = (url) => {
  try {
    return new URL(url, window.location.href).origin === window.location.origin;
  } catch (e) {
    return false;
  }
};

const csrfToken = () => document.querySelector(CSRF_META_SELECTOR)?.getAttribute('content');

// Rails rotates the CSRF token on sign in/out, which would leave the token rendered
// into the page stale. ApplicationController sends the current one with every response.
const updateCsrfToken = (response) => {
  if (typeof response?.headers?.get !== 'function') { return; }

  const token = response.headers.get('X-CSRF-Token');
  const meta = document.querySelector(CSRF_META_SELECTOR);
  if (token && meta) { meta.setAttribute('content', token); }
};

const AUTH_TOKEN_KEY = 'chemotion-auth-token';

// The page reload after a session mismatch; an object so that specs can stub it.
export const sessionMismatch = {
  reload: () => window.location.reload(),
};

// The id of the user this page has loaded, or null before that and for guests. The user
// store sets the getter (the store imports this client, not the other way round).
export const loadedUser = {
  id: () => null,
};

// The one place a session mismatch is handled, so every store and screen starts over as
// the user of the session:
// - the API answered for another user than the page has loaded: the page reloads;
// - the server refused the login token sent with the request because this browser's
//   session belongs to another user: that token is dropped from the storage that holds
//   it (another stored token is kept) and the page reloads.
const handleSessionMismatch = (response, sentToken) => {
  // The API names the user it answered for. Another user than the page has loaded means
  // a sign in elsewhere on this browser (another tab, a shared stored token): start over.
  const answeredUserId = typeof response?.headers?.get === 'function'
    ? response.headers.get('X-Chemotion-User-Id') : null;
  const loadedUserId = loadedUser.id();
  if (answeredUserId && loadedUserId != null && answeredUserId !== String(loadedUserId)) {
    sessionMismatch.reload();
    return;
  }

  if (response?.status !== 401 || typeof response.clone !== 'function') { return; }

  response.clone().json().then((body) => {
    if (!body?.session_mismatch) { return; }

    [sessionStorage, localStorage].forEach((storage) => {
      if (sentToken && storage.getItem(AUTH_TOKEN_KEY) === sentToken) { storage.removeItem(AUTH_TOKEN_KEY); }
    });
    sessionMismatch.reload();
  }).catch(() => {});
};

const buildHeaders = (headers, apiEndpoint) => {
  const returnHeaders = new Headers();
  // for formData submission, content type header must not be set, so the browser can set it properly
  // see Warning at the end of section https://developer.mozilla.org/en-US/docs/Web/API/XMLHttpRequest_API/Using_FormData_Objects#sending_files_using_a_formdata_object
  const suppressContentType = headers != null && headers['Content-Type'] === null;
  // Authorization: null asks the server about the browser session alone, without the token
  const suppressAuthToken = headers != null && headers.Authorization === null;

  if (headers != null) {
    Object.keys(headers).forEach((header) => {
      if (headers[header] !== null) {
        returnHeaders.set(header, headers[header]);
      }
    });
  }
  // the login token goes to this application only, never to a foreign host
  const authToken = sessionStorage.getItem(AUTH_TOKEN_KEY) || localStorage.getItem(AUTH_TOKEN_KEY);
  if (authToken && !suppressAuthToken && isSameOrigin(apiEndpoint)) { returnHeaders.set('Authorization', `Bearer ${authToken}`); }
  // never hand the CSRF token to a foreign host
  const token = isSameOrigin(apiEndpoint) && csrfToken();
  if (token) { returnHeaders.set('X-CSRF-Token', token); }
  if (!returnHeaders.has('Accept')) { returnHeaders.set('Accept', 'application/json'); }
  if (!suppressContentType && !returnHeaders.has('Content-Type')) {
    returnHeaders.set('Content-Type', 'application/json');
  }

  return returnHeaders;
};

/**
 * Low-level request wrapper shared by every verb helper; the only place that
 * actually calls `fetch`.
 *
 * Response handling is configurable through two option callbacks:
 *
 * - `handleResponseSuccess(response)` maps the resolved `Response` to the value
 *   the returned promise resolves with. The default parses the JSON body, except
 *   that a `204 No Content` resolves to `null` — a 204 has an empty body, so
 *   `response.json()` would reject with "Unexpected end of JSON input". Override
 *   it to operate on the raw `Response` instead; e.g. an endpoint that replies
 *   `204` on success and carries no body should pass
 *   `handleResponseSuccess: (response) => response.ok` to resolve a boolean
 *   (`response.ok` over `=== 204` so it survives a later success-status change).
 * - `handleResponseError(exception)` runs on a network/parse failure.
 *
 * @param {string} apiEndpoint - request URL
 * @param {object} options - `fetch` options, plus the two handlers above
 * @returns {Promise<*>} whatever `handleResponseSuccess` returns (JSON body by
 *   default; `null` on 204)
 */
const apiRequest = (apiEndpoint, options) => {
  const globalDefaults = {
    credentials: 'same-origin',
    handleResponseSuccess: (response) => (response.status === 204 ? null : response.json()),
    handleResponseError: (exception) => { console.log(exception); },
  };
  const headers = buildHeaders(options?.headers, apiEndpoint);

  options = { ...globalDefaults, ...options, headers };
  const { handleResponseSuccess, handleResponseError } = options;

  return fetch(apiEndpoint, options)
    .then((response) => {
      if (isSameOrigin(apiEndpoint)) {
        updateCsrfToken(response);
        handleSessionMismatch(response, headers.get('Authorization')?.replace(/^Bearer /, ''));
      }
      return handleResponseSuccess(response);
    })
    .catch(handleResponseError);
};

// default functions for 90% of use cases
const getJson = (apiEndpoint, options = {}) => {
  const defaults = { method: 'GET' };

  return apiRequest(apiEndpoint, { ...defaults, ...options });
};

const putJson = (apiEndpoint, options = {}) => {
  const defaults = { method: 'PUT' };

  if (options.body != null && typeof options.body !== 'string') {
    options.body = JSON.stringify(options.body);
  }

  return apiRequest(apiEndpoint, { ...defaults, ...options });
};

// this function assumes the body is already a form data object and does not try to typecast it
const putFormData = (apiEndpoint, options) => {
  const defaults = { method: 'PUT' };
  // assign null, so buildHeaders will not auto-assign this headerfield but clear it;
  // merged after options.headers so a caller-provided (even empty) headers object can't drop this marker
  const headers = { ...options.headers, 'Content-Type': null };

  return apiRequest(apiEndpoint, { ...defaults, ...options, headers });
};

const postJson = (apiEndpoint, options = {}) => {
  const defaults = { method: 'POST' };

  if (options.body != null && typeof options.body !== 'string') {
    options.body = JSON.stringify(options.body);
  }

  return apiRequest(apiEndpoint, { ...defaults, ...options });
};

// this function assumes the body is already a form data object and does not try to typecast it
const postFormData = (apiEndpoint, options) => {
  const defaults = { method: 'POST' };
  // assign null, so buildHeaders will not auto-assign this headerfield but clear it;
  // merged after options.headers so a caller-provided (even empty) headers object can't drop this marker
  const headers = { ...options.headers, 'Content-Type': null };

  return apiRequest(apiEndpoint, { ...defaults, ...options, headers });
};

const patchJson = (apiEndpoint, options = {}) => {
  const defaults = { method: 'PATCH' };

  if (options.body != null && typeof options.body !== 'string') {
    options.body = JSON.stringify(options.body);
  }

  return apiRequest(apiEndpoint, { ...defaults, ...options });
};

const deleteRequest = (apiEndpoint, options = {}) => {
  const defaults = { method: 'DELETE' };

  if (options.body != null && typeof options.body !== 'string') {
    options.body = JSON.stringify(options.body);
  }

  return apiRequest(apiEndpoint, { ...defaults, ...options });
};

const ChemotionApiClient = {
  apiRequest,
  getJson,
  putJson,
  putFormData,
  postJson,
  postFormData,
  patchJson,
  deleteRequest
};

export default ChemotionApiClient;
