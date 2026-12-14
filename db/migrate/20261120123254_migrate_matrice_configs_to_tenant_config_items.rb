# frozen_string_literal: true

# Copies the settings from Matrix management (matrices.configs) to tenant_config_items, skipping seeded values
# (blank or the yml default) and keys a tenant has already set; the matrices stay as feature flags.
# userProvider.extra_rules becomes devise.sign_up_enabled / devise.db_login_enabled.
class MigrateMatriceConfigsToTenantConfigItems < ActiveRecord::Migration[7.2]
  # Frozen mapping: tenant key => matrix name + dot path in its configs.
  MAPPING = {
    'compute_config.server' => 'computedProp.server',
    'compute_config.hmac_secret' => 'computedProp.hmac_secret',
    'compute_config.receiving_secret' => 'computedProp.receiving_secret',
    'compute_config.allowed_uids' => 'computedProp.allowed_uids',
    'inference.url' => 'reactionPrediction.url',
    'inference.port' => 'reactionPrediction.port',
    'omniauth.openid_connect.enable' => 'userProvider.openid_connect.enable',
    'omniauth.openid_connect.scheme' => 'userProvider.openid_connect.scheme',
    'omniauth.openid_connect.host' => 'userProvider.openid_connect.host',
    'omniauth.openid_connect.authorization_endpoint' => 'userProvider.openid_connect.authorization_endpoint',
    'omniauth.openid_connect.token_endpoint' => 'userProvider.openid_connect.token_endpoint',
    'omniauth.openid_connect.client_id' => 'userProvider.openid_connect.client_id',
    'omniauth.openid_connect.client_secret' => 'userProvider.openid_connect.client_secret',
    'omniauth.openid_connect.redirect_uri' => 'userProvider.openid_connect.redirect_uri',
    'omniauth.openid_connect.issuer' => 'userProvider.openid_connect.issuer',
    'omniauth.openid_connect.icon' => 'userProvider.openid_connect.icon',
    'omniauth.openid_connect.label' => 'userProvider.openid_connect.label',
    'omniauth.orcid.enable' => 'userProvider.orcid.enable',
    'omniauth.orcid.client_id' => 'userProvider.orcid.client_id',
    'omniauth.orcid.client_secret' => 'userProvider.orcid.client_secret',
    'omniauth.orcid.member' => 'userProvider.orcid.member',
    'omniauth.orcid.sandbox' => 'userProvider.orcid.sandbox',
    'omniauth.orcid.icon' => 'userProvider.orcid.icon',
    'omniauth.orcid.label' => 'userProvider.orcid.label',
    'omniauth.chemotion_orcid.enable' => 'userProvider.chemotion_orcid.enable',
    'omniauth.chemotion_orcid.client_id' => 'userProvider.chemotion_orcid.client_id',
    'omniauth.chemotion_orcid.client_secret' => 'userProvider.chemotion_orcid.client_secret',
    'omniauth.chemotion_orcid.member' => 'userProvider.chemotion_orcid.member',
    'omniauth.chemotion_orcid.sandbox' => 'userProvider.chemotion_orcid.sandbox',
    'omniauth.chemotion_orcid.scope' => 'userProvider.chemotion_orcid.scope',
    'omniauth.chemotion_orcid.redirect_uri' => 'userProvider.chemotion_orcid.redirect_uri',
    'omniauth.github.enable' => 'userProvider.github.enable',
    'omniauth.github.client_id' => 'userProvider.github.client_id',
    'omniauth.github.client_secret' => 'userProvider.github.client_secret',
    'omniauth.github.icon' => 'userProvider.github.icon',
    'omniauth.github.label' => 'userProvider.github.label',
    'omniauth.shibboleth.enable' => 'userProvider.shibboleth.enable',
    'omniauth.shibboleth.uid' => 'userProvider.shibboleth.uid',
    'omniauth.shibboleth.email' => 'userProvider.shibboleth.email',
    'omniauth.shibboleth.first_name' => 'userProvider.shibboleth.first_name',
    'omniauth.shibboleth.last_name' => 'userProvider.shibboleth.last_name',
    'omniauth.shibboleth.icon' => 'userProvider.shibboleth.icon',
    'omniauth.shibboleth.label' => 'userProvider.shibboleth.label',
    'fast_input.cas_api_key' => 'fastInput.cas_api_key',
    'enabled_structure_editors.chemdraw' => 'chemdrawEditor.editor',
    'enabled_structure_editors.ketcher' => 'ketcherEditor.editor',
    'enabled_structure_editors.marvinjs' => 'marvinjsEditor.editor',
  }.freeze

  # Plain table classes, independent of the app models (callbacks, validations, their later removal)
  class Matrice < ActiveRecord::Base
  end

  class TenantConfigItem < ActiveRecord::Base
    encrypts :encrypted_value
  end

  def up
    legacy_values.each do |key, value|
      next if seeded?(key, value) || TenantConfigItem.exists?(key: key)

      item = TenantConfigItem.new(key: key)
      if secret?(key)
        item.encrypted_value = value
      else
        item.unencrypted_value = value
      end
      item.save!
    end
  end

  # Removes what up copied - the items that still hold the matrix's value. Items a tenant had set before
  # (or changed since) stay.
  def down
    legacy_values.each do |key, value|
      item = TenantConfigItem.find_by(key: key)
      next if item.nil?

      item.destroy! if (secret?(key) ? item.encrypted_value : item.unencrypted_value) == value
    end
  end

  private

  # { 'compute_config.server' => 'https://…', 'inference.url' => nil, … } (nil: matrice or path missing)
  def legacy_values
    configs = Matrice.where(deleted_at: nil).pluck(:name, :configs).to_h
    values = MAPPING.to_h do |key, source|
      name, *path = source.split('.')
      matrice_configs = configs[name]
      [key, matrice_configs.is_a?(Hash) ? matrice_configs.dig(*path) : nil]
    end
    user_provider = configs['userProvider']
    values.merge(extra_rules_values(user_provider.is_a?(Hash) ? user_provider['extra_rules'] : nil))
  end

  # extra_rules applied only while its enable flag was set; only false is a setting (nil: not configured)
  def extra_rules_values(rules)
    rules = {} unless rules.is_a?(Hash) && rules['enable'] == true
    { 'devise.sign_up_enabled' => (false if rules['disable_signup'] == true),
      'devise.db_login_enabled' => (false if rules['disable_db_login'] == true) }
  end

  # What the matrices were seeded with: nil, '', [], {} or the yml default (false is a real value)
  def seeded?(key, value)
    return true if value.nil? || (value.respond_to?(:empty?) && value.empty?)

    value.to_s == definition(key)['default_value'].to_s
  end

  def secret?(key)
    definition(key)['secret'] == true
  end

  def definition(key)
    @definitions ||= YAML.safe_load_file(Rails.root.join('config/app_config.yml'), permitted_classes: [Regexp])
    @definitions[key] || {}
  end
end
