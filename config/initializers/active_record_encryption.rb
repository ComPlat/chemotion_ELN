# frozen_string_literal: true

# In development/test, missing keys are derived from secret_key_base so encrypted attributes work without setup;
# in production, missing keys stop the boot.
# The keys are listed in config/app_config.yml but read from ENV here: they decrypt the stored tenant values that
# AppConfig itself reads, so they cannot come from AppConfig.

primary_key = ENV['ACTIVE_RECORD_ENCRYPTION_PRIMARY_KEY'].presence
deterministic_key = ENV['ACTIVE_RECORD_ENCRYPTION_DETERMINISTIC_KEY'].presence
key_derivation_salt = ENV['ACTIVE_RECORD_ENCRYPTION_KEY_DERIVATION_SALT'].presence

if !(primary_key && key_derivation_salt) && (Rails.env.development? || Rails.env.test?)
  derive = lambda do |purpose|
    OpenSSL::HMAC.hexdigest('SHA256', Rails.application.secret_key_base, "active_record_encryption.#{purpose}")
  end
  primary_key ||= derive.call('primary_key')
  deterministic_key ||= derive.call('deterministic_key')
  key_derivation_salt ||= derive.call('key_derivation_salt')
  Rails.logger&.info(
    'ActiveRecord::Encryption: ACTIVE_RECORD_ENCRYPTION_* not set - using keys derived from ' \
    'secret_key_base (development/test convenience only).',
  )
end

missing_keys = {
  'ACTIVE_RECORD_ENCRYPTION_PRIMARY_KEY' => primary_key,
  'ACTIVE_RECORD_ENCRYPTION_KEY_DERIVATION_SALT' => key_derivation_salt,
}.select { |_name, value| value.nil? }.keys

if missing_keys.any?
  raise(
    ActiveRecord::Encryption::Errors::Configuration,
    "#{missing_keys.join(' and ')} #{missing_keys.one? ? 'is' : 'are'} not set.",
  )
end

ActiveSupport.on_load(:active_record) do
  ActiveRecord::Encryption.configure(
    primary_key: primary_key,
    deterministic_key: deterministic_key,
    key_derivation_salt: key_derivation_salt,
  )
end
