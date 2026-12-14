# frozen_string_literal: true

# == Schema Information
#
# Table name: tenant_config_items
#
#  id                :bigint           not null, primary key
#  encrypted_value   :jsonb
#  key               :string           not null
#  unencrypted_value :jsonb
#  created_at        :datetime         not null
#  updated_at        :datetime         not null
#  updated_by_id     :bigint
#
# Indexes
#
#  index_tenant_config_items_on_key            (key) UNIQUE
#  index_tenant_config_items_on_updated_by_id  (updated_by_id)
#
# Foreign Keys
#
#  fk_rails_...  (updated_by_id => users.id)
#
class TenantConfigItem < ApplicationRecord
  belongs_to :updated_by, class_name: 'User', optional: true, inverse_of: false
  encrypts :encrypted_value

  validates :key, presence: true, uniqueness: true
  validate :ensure_key_is_available_for_tenant

  before_save :ensure_encryption_configured!

  def value
    return unless key

    secret? ? encrypted_value : unencrypted_value
  end

  def value=(data)
    if secret?
      self.encrypted_value = data
    else
      self.unencrypted_value = data
    end
  end

  private

  # The key's entry in app_config.yml (symbol keys, see AppConfigItem); {} for a key that is not
  # defined there (any more).
  def definition
    (key && AppConfig.get_item_definition(key)) || {}
  end

  def secret?
    definition[:secret] == true
  end

  def ensure_key_is_available_for_tenant
    return unless key
    return if definition[:available_for_tenant_admin]

    errors.add(:key, :key_unavailable_for_tenant)
  end

  def ensure_encryption_configured!
    return if ActiveRecord::Encryption.config.primary_key.present? &&
              ActiveRecord::Encryption.config.key_derivation_salt.present?

    raise ActiveRecord::Encryption::Errors::Configuration,
          'ActiveRecord::Encryption is not configured — set ACTIVE_RECORD_ENCRYPTION_PRIMARY_KEY and ' \
          'ACTIVE_RECORD_ENCRYPTION_KEY_DERIVATION_SALT in the environment before storing tenant ' \
          'setting secrets (see docs/multitenancy/upgrade.md).'
  end
end
