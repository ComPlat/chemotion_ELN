# frozen_string_literal: true

class AppConfig
  attr_reader :configuration_items

  def self.get(key)
    new.get_value(key)
  end

  def self.get_item_definition(key)
    return nil unless definitions.key?(key)

    AppConfigItem.new(key: key, item_definition: definitions[key]).item_definition
  end

  # Read once at boot by config/initializers/00_app_config_setup.rb.
  def self.definitions
    Rails.application.config.x.app_config_definitions ||
      raise('config/app_config.yml is not loaded: config/initializers/00_app_config_setup.rb has not run')
  end

  def initialize
    @configuration_items = []
    build
  end

  def get_value(key)
    get_item(key)&.value
  end

  def get_item(key)
    configuration_items.find { |item| item.key == key }
  end

  def get_item_definition(key)
    get_item(key)&.item_definition
  end

  private

  def build
    tenant_config_items = stored_tenant_config_items

    self.class.definitions.each do |key, item_definition|
      configuration_items << AppConfigItem.new(key: key, item_definition: item_definition,
                                               tenant_config_item: tenant_config_items[key], config: self)
    end

    self
  end

  # The DB tier is optional (fresh database mid-migration, database unreachable). The table is checked first:
  # a failed SELECT would abort a migration's whole transaction in PostgreSQL.
  def stored_tenant_config_items
    return {} unless tenant_config_table_available?

    TenantConfigItem.all.to_a.index_by(&:key)
  end

  # Remembered once true; asked again while false (the table may appear mid-migration, the DB may come back).
  def tenant_config_table_available?
    @tenant_config_table_available ||= TenantConfigItem.connection.table_exists?(TenantConfigItem.table_name)
  rescue ActiveRecord::ConnectionNotEstablished, ActiveRecord::NoDatabaseError
    false
  end
end
