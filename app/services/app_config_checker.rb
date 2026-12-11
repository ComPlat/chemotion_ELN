# frozen_string_literal: true

class AppConfigChecker
  class AppConfigurationError < StandardError
    def initialize(errors = [])
      super()
      @errors = Array(errors)
    end

    def message
      "While booting the app, the following configuration errors were encountered:\n\n#{formatted_errors}"
    end

    private

    def formatted_errors
      @errors.map { |line| "* #{line}" }.join("\n")
    end
  end

  LEGACY_ENV_KEY_MAPPING = {
    'DATA_CITE_PREFIX' => 'DATACITE__PREFIX',
    'DATA_CITE_DEVICE_PREFIX' => 'DATACITE__DEVICE_PREFIX',
    'DATA_CITE_RESEARCH_PLAN_PREFIX' => 'DATACITE__RESEARCH_PLAN_PREFIX',
    'DATA_CITE_BASE_URI' => 'DATACITE__BASE_URI',
    'DATA_CITE_API_USERNAME' => 'DATACITE__API_USERNAME',
    'DATA_CITE_API_PASSWORD' => 'DATACITE__API_PASSWORD',
    'DATA_CITE_DEVICE_PUBLISHER' => 'DATACITE__DEVICE_PUBLISHER',
    'DATA_CITE_DEVICE_CREATOR' => 'DATACITE__DEVICE_CREATOR',

    'DEVISE_NEW_ACCOUNT_INACTIVE' => 'DEVISE__NEW_ACCOUNT_INACTIVE',
    'DEVISE_ALLOW_UNCONFIRMED' => 'DEVISE__ALLOW_UNCONFIRMED',
    'DEVISE_SENDER' => 'DEVISE__SENDER',
    'DEVISE_BCRYPT_COST' => 'DEVISE__BCRYPT_COST',
    'DEVISE_PASSWORD_MIN_LENGTH' => 'DEVISE__PASSWORD_MIN_LENGTH',
    'DEVISE_PASSWORD_MAX_LENGTH' => 'DEVISE__PASSWORD_MAX_LENGTH',
    'DEVISE_MAXIMUM_ATTEMPTS' => 'DEVISE__MAXIMUM_ATTEMPTS',

    'MESSAGE_ENABLE' => 'MESSAGING__ENABLE',
    'MESSAGE_AUTO_INTERNAL' => 'MESSAGING__AUTO_INTERVAL',
    'MESSAGE_IDLE_TIME' => 'MESSAGING__IDLE_TIME',

    'PG_CARTRIDGE' => 'PG_CARTRIDGE__NAME',
    'PG_CARTRIDGE_VERSION' => 'PG_CARTRIDGE__VERSION',

    'SHRINE_MAXIMUM_SIZE' => 'SHRINE__MAXIMUM_SIZE',
    'SHRINE_CACHE' => 'SHRINE__CACHE',
    'SHRINE_STORE' => 'SHRINE__STORE',

    'SMTP_ADDRESS' => 'SMTP__ADDRESS',
    'SMTP_PORT' => 'SMTP__PORT',
    'SMTP_DOMAIN' => 'SMTP__DOMAIN',
    'SMTP_AUTH' => 'SMTP__AUTHENTICATION',
    'SMTP_USERNAME' => 'SMTP__USERNAME',
    'SMTP_PASSWORD' => 'SMTP__PASSWORD',
    'SMTP_TLS' => 'SMTP__TLS',
    'SMTP_SSL_MODE' => 'SMTP__SSL_MODE',
    'DISABLE_MAIL_DELIVERY' => 'SMTP__DISABLE_DELIVERY',
    'SMTP_OPEN_TIMEOUT' => 'SMTP__OPEN_TIMEOUT',
    'SMTP_READ_TIMEOUT' => 'SMTP__READ_TIMEOUT',

    'STORAGE_MAXIMUM_SIZE' => 'STORAGE__MAXIMUM_SIZE',
    'STORAGE_PRIMARY_STORE' => 'STORAGE__PRIMARY_STORE',
    'STORAGE_SECONDARY_STORE' => 'STORAGE__SECONDARY_STORE',
    'STORAGE_STORES' => 'STORAGE__STORES',
  }.freeze

  REMOVED_CONFIG_FILES = %w[
    converter
    datacollectors
    default_missing
    editors
    indigo_service
    inference
    ketcher_service
    profile_default
    radar
    scifinder_n
    sds_text_service
    shrine
    spectra
    storage
    structure_editors
    ui_components
    user_props
  ].freeze

  def initialize
    @errors = []
  end

  def check!
    check_legacy_env_keys
    check_legacy_env_keys_with_changed_semantics
    check_if_removed_config_files_are_really_absent

    raise AppConfigurationError, @errors if @errors.any?
  end

  private

  def check_legacy_env_keys
    LEGACY_ENV_KEY_MAPPING.each do |legacy_key, current_key|
      next unless ENV.key?(legacy_key)

      @errors << "The environment variable #{legacy_key} is no longer available. Use #{current_key} instead."
    end
  end

  def check_legacy_env_keys_with_changed_semantics
    if ENV.key?('DEVISE_DISABLED_SIGN_UP')
      @errors << 'The environment variable DEVISE_DISABLED_SIGN_UP is no longer available. ' \
                 'Use DEVISE__SIGN_UP_ENABLED instead. ' \
                 'To disable registration of new users set DEVISE__SIGN_UP_ENABLED="false"'
    end
    return if ENV['DISABLE_MAIL_DELIVERY'].blank?

    @errors << 'DISABLE_MAIL_DELIVERY turned mail delivery off with any value, e.g. "nomail". ' \
               'SMTP__DISABLE_DELIVERY only takes "true" or "false". ' \
               'To keep mail delivery off set SMTP__DISABLE_DELIVERY="true"'
  end

  def check_if_removed_config_files_are_really_absent
    REMOVED_CONFIG_FILES.each do |filename|
      next unless File.exist?(Rails.root.join('config', "#{filename}.yml")) # rubocop:disable Rails/RootPathnameMethods

      @errors << "The configuration file config/#{filename}.yml is no longer used. " \
                 'Configure this tenant via environment variables instead. ' \
                 'See config/app_config.yml for all available configuration items.'
    end
  end
end
