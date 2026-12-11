# frozen_string_literal: true

require 'rails_helper'

# The whole chain: provider registered in config/initializers/devise.rb, its setup phase reads
# AppConfig per request (Chemotion::OmniauthProviders.setup).
describe 'OmniAuth providers', type: :request do
  around do |example|
    keys = %w[OMNIAUTH__GITHUB__ENABLE OMNIAUTH__GITHUB__CLIENT_ID OMNIAUTH__GITHUB__CLIENT_SECRET]
    saved = keys.index_with { |key| ENV.fetch(key, nil) }
    example.run
  ensure
    saved.each { |key, value| ENV[key] = value }
  end

  it 'redirects to the provider with the configured client id when enabled' do
    ENV['OMNIAUTH__GITHUB__ENABLE'] = 'true'
    ENV['OMNIAUTH__GITHUB__CLIENT_ID'] = 'github-client-id'
    ENV['OMNIAUTH__GITHUB__CLIENT_SECRET'] = 'github-secret'

    post '/users/auth/github'

    expect(response).to have_http_status(:found)
    expect(response.location).to start_with('https://github.com/login/oauth/authorize')
    expect(response.location).to include('client_id=github-client-id')
  end

  it 'does not exist while the provider is disabled' do
    ENV['OMNIAUTH__GITHUB__ENABLE'] = 'false'

    expect { post '/users/auth/github' }.to raise_error(ActionController::RoutingError)
  end
end
