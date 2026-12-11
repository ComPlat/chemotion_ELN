# frozen_string_literal: true

require 'rails_helper'

describe Chemotion::OmniauthProviders do
  subject(:providers) { described_class.new(app_config) }

  # Stands in for AppConfig.new: get_value answers from config_values, unset keys are nil (= disabled)
  let(:config_values) { {} }
  let(:app_config) do
    instance_double(AppConfig).tap do |config|
      allow(config).to receive(:get_value) { |key| config_values[key] }
    end
  end

  def setup_strategy(provider, strategy)
    providers.setup(provider, { 'omniauth.strategy' => strategy })
    strategy
  end

  describe '#enabled / #buttons' do
    let(:config_values) do
      { 'omniauth.github.enable' => true, 'omniauth.github.icon' => 'path/to/github.png',
        'omniauth.github.label' => 'GitHub' }
    end

    it 'lists only enabled providers with icon and label' do
      expect(providers.enabled).to eq([:github])
      expect(providers.buttons).to eq(github: { icon: 'github.png', label: 'GitHub' })
    end

    context 'when only chemotion_orcid is enabled' do
      let(:config_values) { { 'omniauth.chemotion_orcid.enable' => true } }

      it 'counts orcid as enabled' do
        expect(providers.enabled).to eq([:orcid])
      end
    end
  end

  describe '#setup' do
    it 'answers 404 for a provider that is not enabled' do
      expect { setup_strategy(:github, OmniAuth::Strategies::GitHub.new(nil)) }
        .to raise_error(ActionController::RoutingError)
    end

    context 'with github' do
      let(:config_values) do
        { 'omniauth.github.enable' => true, 'omniauth.github.client_id' => 'id',
          'omniauth.github.client_secret' => 'secret' }
      end

      it 'applies the credentials' do
        options = setup_strategy(:github, OmniAuth::Strategies::GitHub.new(nil)).options

        expect(options).to include('client_id' => 'id', 'client_secret' => 'secret')
      end
    end

    context 'with the regular orcid' do
      let(:config_values) do
        { 'omniauth.orcid.enable' => true, 'omniauth.orcid.client_id' => 'id',
          'omniauth.orcid.client_secret' => 'secret', 'omniauth.orcid.member' => true,
          'omniauth.orcid.sandbox' => true }
      end

      it 'recomputes the URLs from member/sandbox and keeps the computed scope', :aggregate_failures do
        strategy = setup_strategy(:orcid, OmniAuth::Strategies::ORCID.new(nil))

        expect(strategy.options).to include('client_id' => 'id', 'client_secret' => 'secret')
        expect(strategy.options.client_options).to include('site' => 'https://api.sandbox.orcid.org',
                                                           'token_url' => 'https://sandbox.orcid.org/oauth/token')
        expect(strategy.options[:scope]).to be_nil
        expect(strategy).not_to be_a(OmniAuth::Strategies::ChemotionORCID)
      end
    end

    context 'with chemotion_orcid' do
      let(:config_values) do
        { 'omniauth.chemotion_orcid.enable' => true, 'omniauth.chemotion_orcid.client_id' => 'cid',
          'omniauth.chemotion_orcid.scope' => '/authenticate',
          'omniauth.chemotion_orcid.redirect_uri' => 'https://eln.example.org/users/auth/orcid/callback' }
      end

      it 'uses the chemotion orcid behaviour', :aggregate_failures do
        strategy = setup_strategy(:orcid, OmniAuth::Strategies::ORCID.new(nil))

        expect(strategy).to be_a(OmniAuth::Strategies::ChemotionORCID)
        expect(strategy.options).to include('client_id' => 'cid', 'scope' => '/authenticate')
        expect(strategy.callback_url).to eq('https://eln.example.org/users/auth/orcid/callback')
        expect(strategy.options.client_options['api_base_url']).to eq('https://pub.orcid.org/v2.0')
      end

      it 'merges the chemotion orcid info into the gem info, as the former subclass did' do
        strategy = setup_strategy(:orcid, OmniAuth::Strategies::ORCID.new(nil))
        record = {
          'person' => { 'name' => { 'given-names' => { 'value' => 'Jane' }, 'family-name' => { 'value' => 'Doe' } },
                        'emails' => { 'email' => [{ 'email' => 'jane@example.org', 'verified' => true,
                                                    'primary' => true }] } },
          'activities-summary' => { 'employments' => { 'employment-summary' => [
            { 'organization' => { 'name' => 'KIT', 'address' => { 'country' => 'DE' } }, 'department-name' => 'IBCS' },
          ] } },
        }
        access_token = instance_double(OAuth2::AccessToken, params: { 'name' => 'Jane Doe' })
        allow(strategy).to receive_messages(access_token: access_token, request_info: record)

        expect(strategy.info).to include(
          name: 'Jane Doe', email: 'jane@example.org', first_name: 'Jane', last_name: 'Doe',
          employments: [{ 'organization' => 'KIT', 'country' => 'DE', 'department-name' => 'IBCS' }]
        )
      end
    end

    context 'with both orcid and chemotion_orcid enabled' do
      let(:config_values) do
        { 'omniauth.orcid.enable' => true, 'omniauth.orcid.client_id' => 'regular',
          'omniauth.chemotion_orcid.enable' => true, 'omniauth.chemotion_orcid.client_id' => 'chemotion' }
      end

      it 'prefers the regular orcid' do
        strategy = setup_strategy(:orcid, OmniAuth::Strategies::ORCID.new(nil))

        expect(strategy.options['client_id']).to eq('regular')
        expect(strategy).not_to be_a(OmniAuth::Strategies::ChemotionORCID)
      end
    end

    context 'with shibboleth' do
      let(:config_values) do
        { 'omniauth.shibboleth.enable' => true, 'omniauth.shibboleth.uid' => 'pairwise-id',
          'omniauth.shibboleth.email' => 'mail', 'omniauth.shibboleth.first_name' => 'givenName',
          'omniauth.shibboleth.last_name' => 'sn' }
      end

      it 'applies the attribute mapping' do
        options = setup_strategy(:shibboleth, OmniAuth::Strategies::Shibboleth.new(nil)).options

        expect(options['uid_field']).to eq('pairwise-id')
        expect(options['info_fields']).to include('email' => 'mail', 'first_name' => 'givenName', 'last_name' => 'sn')
      end
    end

    context 'with openid_connect' do
      let(:config_values) do
        { 'omniauth.openid_connect.enable' => true, 'omniauth.openid_connect.issuer' => 'https://oidc.example.org',
          'omniauth.openid_connect.scheme' => 'https', 'omniauth.openid_connect.host' => 'oidc.example.org',
          'omniauth.openid_connect.client_id' => 'id', 'omniauth.openid_connect.client_secret' => 'secret' }
      end

      it 'applies the issuer and client options' do
        options = setup_strategy(:openid_connect, OmniAuth::Strategies::OpenIDConnect.new(nil)).options

        expect(options['issuer']).to eq('https://oidc.example.org')
        expect(options['client_options']).to include('host' => 'oidc.example.org', 'identifier' => 'id',
                                                     'secret' => 'secret')
      end
    end
  end
end
