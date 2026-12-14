import ApiClient from 'src/api_clients/ChemotionApiClient';

export default class ElementGraphFetcher {
  static fetch({ elementType, elementId, radius = 5 }) {
    const params = new URLSearchParams({
      element_type: elementType,
      element_id: elementId,
      radius,
    });

    return ApiClient.getJson(`/api/v1/element_graph?${params}`, {
      // The default success handler skips the status check and the default error
      // handler swallows rejections; both are overridden so callers see failures.
      handleResponseSuccess: (response) => {
        if (!response.ok) {
          throw new Error(`Network response was not ok (${response.status})`);
        }
        return response.json();
      },
      handleResponseError: (error) => { throw error; },
    }).then((response) => ({
      root: response?.root ?? null,
      radius: response?.radius ?? radius,
      truncated: response?.truncated ?? false,
      nodes: response?.nodes || [],
      edges: response?.edges || [],
    }));
  }
}
