# frozen_string_literal: true

module Chemotion
  module ScifinderNService # rubocop:disable Metrics/ModuleLength -- config, metadata, OmniAuth setup and the API calls in one place
    OAUTH_KEYS = %i[host client_id redirect redirect_host sso authorization_endpoint token_endpoint].freeze

    # metadata: path of the provider's metadata document on host, which names the endpoints
    CONFIG_KEYS = (OAUTH_KEYS + %i[metadata]).freeze

    def self.provider_config
      app_config = AppConfig.new
      CONFIG_KEYS.index_with do |partial_config_key|
        app_config.get_value("scifinder_n.provider.#{partial_config_key}")
      end.compact
    end

    # provider_config plus the SSO location and endpoints from the provider's metadata. Those win
    # over configured values, which only apply while the metadata cannot be read.
    def self.oauth_config
      config = provider_config
      config.merge(provider_endpoints(config))
    end

    def self.provider_endpoints(config)
      return {} if config[:host].blank? || config[:metadata].blank?

      Rails.cache.fetch(['scifinder_n', 'endpoints', config[:host], config[:metadata]],
                        expires_in: 1.hour, skip_nil: true) { fetch_endpoints(config) } || {}
    end

    # The endpoints from the metadata, or nil (logged with the reason) when the request fails or the
    # answer is not the documented one - CAS answers a bot challenge with 200 and an HTML page.
    def self.fetch_endpoints(config)
      res = ScifinderN.get_metadata(config)
      return endpoints_unavailable('metadata request failed') unless res

      endpoints_from(res) ||
        endpoints_unavailable("unexpected metadata: HTTP #{res.code} #{res.content_type}".rstrip)
    end

    def self.endpoints_from(res)
      return unless res.success? && res.parsed_response.is_a?(Hash)

      endpoints = { sso: res.headers.get_fields('location')&.first,
                    authorization_endpoint: res.parsed_response['authorization_endpoint'],
                    token_endpoint: res.parsed_response['token_endpoint'] }
      endpoints if endpoints.values.all?(&:present?)
    end

    def self.endpoints_unavailable(reason)
      Rails.logger.warn("SciFinder-n unavailable: #{reason}")
      nil
    end

    # OmniAuth setup phase; without a complete configuration the path does not exist, like any provider not set up.
    def self.omniauth_setup(env)
      config = oauth_config
      unless OAUTH_KEYS.all? { |key| config[key].present? }
        raise ActionController::RoutingError, 'SciFinder-n is not configured'
      end

      env['omniauth.strategy'].options.merge!(strategy_options(config))
    rescue URI::Error => e
      endpoints_unavailable("#{e.class}: #{e.message}")
      raise ActionController::RoutingError, 'SciFinder-n is not configured'
    end

    def self.strategy_options(config)
      {
        client_id: config[:client_id],
        client_options: { site: config[:host],
                          authorize_url: URI.join(config[:sso], config[:authorization_endpoint]).to_s,
                          token_url: URI.join(config[:sso], config[:token_endpoint]).to_s },
        authorize_params: { scope: 'sfn-search openid',
                            redirect_uri: URI.join(config[:redirect_host], config[:redirect]).to_s },
      }
    end

    def self.provider_access(access_token)
      sfn_provider = oauth_config
      data = { grant_type: 'refresh_token', client_id: sfn_provider[:client_id], refresh_token: access_token }
      res = ScifinderN.retrieve_access(URI.join(sfn_provider[:sso], sfn_provider[:token_endpoint]), data)
      case res.code
      when 200
        current_time = DateTime.now
        { access_token: res['access_token'], refresh_token: res['refresh_token'],
          expires_at: current_time + res['expires_in'].seconds, updated_at: current_time }
      else
        raise StandardError, res.message
      end
    end

    def self.provider_search(search, str, type, token)
      sfn_provider = provider_config
      sfn_api = URI.join(sfn_provider[:host], "/api/v1/#{search}")
      data = { str_data: { ctype: "chemical/#{type}", str: str } }.to_json
      res = ScifinderN.search_api(sfn_api, data, token)
      case res.code
      when 200
        res.parsed_response.merge('host' => sfn_provider[:host])
      when 400
        { errors: ["#{res.message}. #{res.parsed_response['errors'][0]}"] }
      when 401
        { errors: ["#{res.message}. Please refresh your token."] }
      else
        { errors: [res.message] }
      end
    end

    def self.provider_authorize(code, verifier)
      sfn_provider = oauth_config
      data = {
        grant_type: 'authorization_code',
        client_id: sfn_provider[:client_id],
        redirect_uri: URI.join(sfn_provider[:redirect_host], sfn_provider[:redirect]),
        code_verifier: verifier,
        code: code,
      }
      res = ScifinderN.get_authorization(sfn_provider, data)
      case res.code
      when 200
        token = res['access_token']
        refresh_token = res['refresh_token']
        expires_in = res['expires_in']
        current_time = DateTime.now
        {
          access_token: token,
          refresh_token: refresh_token,
          expires_at: current_time + expires_in.seconds,
          updated_at: current_time,
        }
      else
        raise StandardError, res.message
      end
    end

    private_class_method :endpoints_from, :endpoints_unavailable, :strategy_options
  end
end
