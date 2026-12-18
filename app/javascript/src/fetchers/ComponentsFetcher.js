import ApiClient from 'src/api_clients/ChemotionApiClient';

const COMPONENT_PROPERTY_KEYS = [
  'amount_mol', 'amount_l', 'amount_g', 'relative_molecular_weight', 'density',
  'molarity_unit', 'molarity_value', 'starting_molarity_value', 'starting_molarity_unit',
  'molecule_id', 'equivalent', 'parent_id', 'material_group', 'reference', 'purity', 'metrics',
  'template_category', 'source', 'molar_mass', 'weight_ratio_exp', 'template_id'
];

function serializePlainComponent(comp) {
  const props = comp.component_properties || {};
  const componentProperties = { ...props };
  COMPONENT_PROPERTY_KEYS.forEach((key) => {
    if (comp[key] !== undefined) componentProperties[key] = comp[key];
  });
  return {
    id: comp.id,
    name: comp.name ?? props.name ?? '',
    position: comp.position ?? props.position ?? 0,
    component_properties: componentProperties
  };
}

export default class ComponentsFetcher {
  /**
   * Fetches components for a given sample by its ID.
   * @param {number|string} sampleId - The ID of the sample
   * @returns {Promise<Object[]>} A promise resolving to an array of component objects
   */
  static fetchComponentsBySampleId(sampleId) {
    return ApiClient.getJson(`/api/v1/components/${sampleId}`, {
      handleResponseSuccess: (response) => {
        if (response.ok) { return response.json(); }
        throw new Error('Failed to fetch components');
      },
    });
  }

  /**
   * Saves or updates components for a given sample.
   * Sends a PUT request with serialized component data.
   * @param {Object} sample - The sample object (must have an id)
   * @param {Object[]} components - Array of component objects (must implement serializeComponent)
   * @returns {Promise<Object>} A promise resolving to the updated components response
   */
  static saveOrUpdateComponents(sample, components) {
    // The API replaces the sample's components with the list sent, so a missing list must not
    // be sent as [] (that deletes them all). Only a deliberate [] clears them.
    if (components == null) return Promise.resolve(null);

    const serializedComponents = components.length
      ? components.map((component) => (
        typeof component.serializeComponent === 'function'
          ? component.serializeComponent()
          : serializePlainComponent(component)
      ))
      : [];
    return fetch('/api/v1/components', {
      credentials: 'same-origin',
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sample_id: sample.id,
        components: serializedComponents,
      }),
    }).then((response) => {
      if (response.ok) { return response.json(); }
      return Promise.reject(new Error(`Save components failed: ${response.status}`));
    });
  }
}
