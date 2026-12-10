# frozen_string_literal: true

require 'omniauth/strategies/chemotion_orcid' # lib/omniauth is not autoloaded (config/application.rb)

module Chemotion
  # OmniAuth providers configured through AppConfig. Devise registers every known provider at boot without values
  # (AppConfig is not loadable there yet); the setup phase applies the current values per request.
  class OmniauthProviders
    PROVIDERS = %i[github orcid shibboleth openid_connect].freeze

    def initialize(app_config = AppConfig.new)
      @app_config = app_config
    end

    # OmniAuth setup phase, see config/initializers/devise.rb
    def setup(provider, env)
      raise ActionController::RoutingError, "#{provider} login is not enabled" unless enabled?(provider)

      send(:"setup_#{provider}", env['omniauth.strategy'])
    end

    # Login buttons: { github: { icon: 'github.png', label: 'GitHub' }, … } for the enabled providers
    def buttons
      enabled.to_h do |provider|
        [provider, {
          icon: File.basename(setting(provider, :icon).to_s),
          label: setting(provider, :label)
        }]
      end
    end

    def enabled
      PROVIDERS.select { |provider| enabled?(provider) }
    end

    private

    def enabled?(provider)
      if provider.to_sym == :orcid
        setting(:orcid, :enable) || setting(:chemotion_orcid, :enable)
      else
        setting(provider, :enable)
      end
    end

    def setting(provider, key)
      @app_config.get_value("omniauth.#{provider.to_s}.#{key}")
    end

    # Both omniauth.orcid and omniauth.chemotion_orcid are registered as :orcid; the regular one wins.
    def orcid_provider_key
      return ['orcid', false] if setting(:orcid, :enable)

      setting(:chemotion_orcid, :enable) ? ['chemotion_orcid', true] : ['orcid', false]
    end

    def setup_github(strategy)
      strategy.options.client_id = setting(:github, :client_id)
      strategy.options.client_secret = setting(:github, :client_secret)
    end

    def setup_orcid(strategy)
      provider, chemotion = orcid_provider_key
      options = strategy.options
      options.client_id = setting(provider, :client_id)
      options.client_secret = setting(provider, :client_secret)
      options.member = setting(provider, :member) == true
      options.sandbox = setting(provider, :sandbox) == true
      if chemotion
        options.scope = setting(provider, :scope) if setting(provider, :scope).present?
        options.redirect_uri = setting(provider, :redirect_uri) if setting(provider, :redirect_uri).present?
        strategy.extend(OmniAuth::Strategies::ChemotionORCID)
      end
      apply_orcid_urls(strategy)
    end

    # omniauth-orcid derives these from member/sandbox in #initialize, i.e. only once at boot
    def apply_orcid_urls(strategy)
      client_options = strategy.options.client_options
      client_options.site = strategy.site
      client_options.api_base_url = strategy.api_base_url
      client_options.authorize_url = strategy.authorize_url
      client_options.token_url = strategy.token_url
    end

    def setup_shibboleth(strategy)
      strategy.options.uid_field = setting(:shibboleth, :uid)
      strategy.options.info_fields = {
        email: setting(:shibboleth, :email),
        first_name: setting(:shibboleth, :first_name),
        last_name: setting(:shibboleth, :last_name),
      }
    end

    def setup_openid_connect(strategy)
      strategy.options.issuer = setting(:openid_connect, :issuer)
      strategy.options.client_options = {
        port: 443,
        scheme: setting(:openid_connect, :scheme),
        host: setting(:openid_connect, :host),
        authorization_endpoint: setting(:openid_connect, :authorization_endpoint),
        token_endpoint: setting(:openid_connect, :token_endpoint),
        identifier: setting(:openid_connect, :client_id),
        secret: setting(:openid_connect, :client_secret),
        redirect_uri:setting(:openid_connect, :redirect_uri),
      }
    end
  end
end
