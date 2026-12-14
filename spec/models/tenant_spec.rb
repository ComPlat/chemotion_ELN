# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Tenant do
  let(:env_key_overrides) { {} }

  around do |example|
    original_env_values = {}
    env_key_overrides.each do |env_key, new_value|
      original_env_values[env_key] = ENV.fetch(env_key, nil)
      ENV[env_key] = new_value
    end

    begin
      example.run
    ensure
      original_env_values.each do |env_key, original_value|
        ENV[env_key] = original_value
      end
    end
  end

  describe '.identifier' do
    context 'when a tenant_identifier is configured' do
      let(:env_key_overrides) { { 'TENANT_IDENTIFIER' => 'foobar' } }

      it 'returns the configured tenant_identifier' do
        expect(described_class.identifier).to eq 'foobar'
      end
    end

    context 'when no tenant_identifier is configured' do
      it 'returns the default tenant identifier' do
        expect(described_class.identifier).to eq AppConfig.get('tenant_identifier')
      end
    end
  end

  describe '.root_uri' do
    context 'when a PUBLIC_URL is configured' do
      let(:env_key_overrides) { { 'PUBLIC_URL' => 'https://chemotion-repository.net' } }

      it 'returns a URI object from the configured url string' do
        uri = described_class.root_uri
        expect(uri).to be_a(URI::HTTP)
        expect(uri.to_s).to eq 'https://chemotion-repository.net'
      end
    end

    context 'when no PUBLIC_URL is configured' do
      it 'returns a URI object from localhost:3000' do
        uri = described_class.root_uri
        expect(uri).to be_a(URI::HTTP)
        expect(uri.to_s).to eq 'http://localhost:3000'
      end
    end
  end

  describe '.application_title' do
    context 'when a APPLICATION_TITLE is configured' do
      let(:env_key_overrides) { { 'APPLICATION_TITLE' => 'foobar' } }

      it 'returns the configured application title' do
        expect(described_class.application_title).to eq 'foobar'
      end
    end

    context 'when no APPLICATION_TITLE is configured' do
      it 'returns the default application title' do
        expect(described_class.application_title).to eq AppConfig.get('application_title')
      end
    end
  end
end
