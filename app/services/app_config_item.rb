# frozen_string_literal: true

class AppConfigItem
  # what the admin surface shows for a secret that is set; sent back unchanged it keeps the secret
  SECRET_PLACEHOLDER = '********'

  attr_reader :key, :item_definition, :tenant_config_item

  def initialize(key:, item_definition:, tenant_config_item: nil)
    @key = key
    # Only the field names are symbolized, not deep: a default_value that is a map keeps its keys as written.
    definition = (item_definition || {}).symbolize_keys
    @item_definition = definition.with_defaults(available_for_tenant_admin: false, default_value: nil, description: nil,
                                                secret: false, type: 'String')
    @tenant_config_item = tenant_config_item
  end

  def secret?
    @item_definition[:secret]
  end

  def available_for_tenant?
    @item_definition[:available_for_tenant_admin]
  end

  # Not filter_map: it would also drop a Boolean false and let a true default win.
  def value
    [
      operator_value,
      tenant_value,
      operator_default_value,
      app_default_value,
    ].map { |v| typecaster.cast(v) }.compact.first # rubocop:disable Performance/MapCompact
  end

  def operator_value
    env_value(operator_value_env_key)
  end

  # Example: converter.secret_key --> CONVERTER__SECRET_KEY
  def operator_value_env_key
    key.split('.').map(&:upcase).join('__')
  end

  def tenant_value
    # prevent using saved items that might not be allowed according to current config definition
    return unless item_definition[:available_for_tenant_admin]
    return unless tenant_config_item

    # read the column directly: this item already knows whether it is secret, and
    # TenantConfigItem#value would rebuild the whole AppConfig to find out
    secret? ? tenant_config_item.encrypted_value : tenant_config_item.unencrypted_value
  end

  def operator_default_value
    env_value(operator_default_value_env_key)
  end

  # example: converter.secret_key --> CONVERTER__SECRET_KEY__DEFAULT
  def operator_default_value_env_key
    "#{operator_value_env_key}__DEFAULT"
  end

  def app_default_value
    item_definition[:default_value]
  end

  private

  # A blank variable counts as unset, except for a String: there an empty value is a value of its own
  # (an empty service address switches the service off). Any other type cannot be cast from a blank, and
  # an operator value would also lock the setting for the tenant admin.
  def env_value(env_key)
    value = ENV.fetch(env_key, nil)
    return value if item_definition[:type] == 'String'

    value.presence
  end

  def typecaster
    @typecaster ||= AppConfigTypecaster.new(item_definition[:type])
  end
end
