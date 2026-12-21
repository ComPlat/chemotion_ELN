# frozen_string_literal: true

require 'rails_helper'

# The cases of the provider_builder spec, on the request-time path: the endpoints come from the
# provider's metadata on every OmniAuth setup (cached), and a metadata answer that is not the
# documented one leaves SciFinder-n unavailable for that request instead of raising.
RSpec.describe Chemotion::ScifinderNService do
  let(:metadata_url) { 'https://fake-scifinder.test/fake/metadata' }
  let(:provider) do
    {
      metadata: 'fake/metadata',
      host: 'https://fake-scifinder.test',
      client_id: 'fake-client-id',
      redirect: 'fake_callback',
      redirect_host: 'https://fake-eln.test/',
    }
  end
  let(:valid_metadata) do
    {
      status: 200,
      headers: { 'Content-Type' => 'application/json;charset=iso-8859-1', 'Location' => 'https://fake-sso.test' },
      body: { authorization_endpoint: '/fake/authorize', token_endpoint: '/fake/token' }.to_json,
    }
  end
  let(:strategy) { Struct.new(:options).new(OmniAuth::Strategy::Options.new) }
  let(:env) { { 'omniauth.strategy' => strategy } }

  before do
    allow(described_class).to receive(:provider_config).and_return(provider)
    allow(Rails).to receive(:cache).and_return(ActiveSupport::Cache::NullStore.new)
    allow(Rails.logger).to receive(:warn)
  end

  describe '.provider_config' do
    before { allow(described_class).to receive(:provider_config).and_call_original }

    it 'reads the metadata path with the OAuth settings' do
      ENV['SCIFINDER_N__PROVIDER__METADATA'] = 'fake/metadata'

      expect(described_class.provider_config).to include(metadata: 'fake/metadata')
    ensure
      ENV.delete('SCIFINDER_N__PROVIDER__METADATA')
    end
  end

  shared_examples 'leaves SciFinder-n unavailable' do |message|
    it 'adds no endpoints and the login path does not exist', :aggregate_failures do
      expect(described_class.oauth_config).not_to include(:sso, :authorization_endpoint, :token_endpoint)
      expect { described_class.omniauth_setup(env) }.to raise_error(ActionController::RoutingError)
    end

    it 'logs the reason' do
      described_class.oauth_config

      expect(Rails.logger).to have_received(:warn).with(message)
    end
  end

  context 'when CAS answers 200 with an HTML bot-challenge page' do
    before do
      stub_request(:get, metadata_url).to_return(
        status: 200,
        headers: { 'Content-Type' => 'text/html' },
        body: '<html><body>fake bot challenge</body></html>',
      )
    end

    it_behaves_like 'leaves SciFinder-n unavailable', 'SciFinder-n unavailable: unexpected metadata: HTTP 200 text/html'
  end

  context 'when CAS answers with an error status' do
    before { stub_request(:get, metadata_url).to_return(status: 503) }

    it_behaves_like 'leaves SciFinder-n unavailable', 'SciFinder-n unavailable: unexpected metadata: HTTP 503'
  end

  context 'when the metadata request fails' do
    before { stub_request(:get, metadata_url).to_timeout }

    it_behaves_like 'leaves SciFinder-n unavailable', 'SciFinder-n unavailable: metadata request failed'
  end

  context 'when the redirect_host is malformed' do
    let(:provider) { super().merge(redirect_host: 'https://fake bad host/') }

    before { stub_request(:get, metadata_url).to_return(valid_metadata) }

    it 'does not raise past the setup phase and logs the reason', :aggregate_failures do
      expect { described_class.omniauth_setup(env) }.to raise_error(ActionController::RoutingError)
      expect(Rails.logger).to have_received(:warn).with(/\ASciFinder-n unavailable: URI::InvalidURIError: /)
    end
  end

  context 'when CAS answers with the documented metadata' do
    before { stub_request(:get, metadata_url).to_return(valid_metadata) }

    it 'takes the endpoints from it' do
      expect(described_class.oauth_config).to include(
        sso: 'https://fake-sso.test',
        authorization_endpoint: '/fake/authorize',
        token_endpoint: '/fake/token',
      )
    end

    it 'configures the strategy for this request', :aggregate_failures do
      described_class.omniauth_setup(env)

      expect(strategy.options.client_id).to eq('fake-client-id')
      expect(strategy.options.client_options).to include(authorize_url: 'https://fake-sso.test/fake/authorize',
                                                         token_url: 'https://fake-sso.test/fake/token')
      expect(strategy.options.authorize_params[:redirect_uri]).to eq('https://fake-eln.test/fake_callback')
    end
  end
end
