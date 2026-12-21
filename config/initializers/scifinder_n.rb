# frozen_string_literal: true

# The SciFinder-n OAuth provider. A middleware cannot be added later, so it is always registered;
# its settings are read per request in the setup phase (AppConfig is not available here).
Rails.application.config.middleware.use OmniAuth::Builder do
  provider :oauth2, pkce: true,
                    token_endpoint_auth_method: 'none',
                    setup: ->(env) { Chemotion::ScifinderNService.omniauth_setup(env) }
end
