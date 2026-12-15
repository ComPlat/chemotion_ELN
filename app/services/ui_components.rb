# frozen_string_literal: true

# Helper to check whether an optional UI component is enabled.
#
# The configuration is loaded in config/initializers/ui_components.rb from
# config/ui_components.yml and exposed to the frontend via /api/v1/ui/initialize.
#
# Optional components are OPT-IN and fail closed: a component is enabled only
# when its config value is explicitly `true`. Anything else - `false`, an
# unlisted component, a missing/blank configuration, or a failure to load the
# configuration - leaves it disabled. Exception: a component listed in DEFAULTS
# takes its default value when the configuration does not mention it. This matches the frontend behaviour in
# src/utilities/UIComponentHelper.js.
module UiComponents
  # Components that are on unless the configuration sets them to `false`. Used for a key that is
  # missing from config/ui_components.yml, e.g. on an instance whose file predates the component.
  DEFAULTS = {
    element_graph: true,
  }.freeze

  module_function

  # @param settings [Hash, nil] the parsed config/ui_components.yml for the current environment
  # @return [Hash{Symbol => Object}] settings with DEFAULTS filled in for missing keys
  def with_defaults(settings)
    given = (settings || {}).to_h.transform_keys(&:to_sym)
    DEFAULTS.merge(given)
  end

  # @param name [Symbol, String] the component key, e.g. :weighing_tasks
  # @return [Boolean]
  def enabled?(name)
    config = Rails.configuration.try(:ui_components).to_h

    config[name.to_sym] == true
  end
end
