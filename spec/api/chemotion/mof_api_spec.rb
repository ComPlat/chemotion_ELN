# frozen_string_literal: true

require 'rails_helper'

describe Chemotion::MofAPI do
  include_context 'api request authorization context'

  let(:service_url) { 'http://converter:4000/' }
  let(:converter_config) do
    ActiveSupport::OrderedOptions.new.tap do |config|
      config.url = service_url
      config.mof = true
      config.profile = 'eln-profile'
      config.secret_key = 'converter-secret'
    end
  end
  let(:converter_response) do
    {
      'mofid.mofid' => 'test.MOFid-v1.pcu.cat0',
      'mofid.mofkey' => 'X.MOFkey-v1.pcu',
      'mofid.smiles' => 'C',
      'mofid.smiles_nodes' => 'C',
      'mofid.smiles_linkers' => '',
      'mofid.topology' => 'pcu',
      'mofid.cat' => '0',
    }
  end

  around do |example|
    previous_config = Rails.configuration.try(:converter)
    Rails.configuration.converter = converter_config
    example.run
  ensure
    Rails.configuration.converter = previous_config
  end

  describe 'POST /api/v1/mof/analyze' do
    it 'accepts CIF text and returns MOFid identifiers' do
      stub_request(:post, "#{service_url}mofid")
        .to_return(status: 200, body: converter_response.to_json, headers: { 'Content-Type' => 'application/json' })

      post '/api/v1/mof/analyze', params: { cif: "data_test\n" }, as: :json

      expect(response).to have_http_status(:created)
      expect(parsed_json_response).to include(
        'mofid' => converter_response['mofid.mofid'],
        'mofkey' => converter_response['mofid.mofkey'],
        'topology' => 'pcu',
      )
    end

    it 'names the MOFid after the given filename' do
      stub_request(:post, "#{service_url}mofid")
        .to_return(status: 200, body: converter_response.merge('mofid.mofid' => 'test.MOFid-v1.pcu.cat0;tmp').to_json)

      post '/api/v1/mof/analyze', params: { cif: "data_test\n", filename: 'framework.cif' }, as: :json

      expect(parsed_json_response['mofid']).to eq('test.MOFid-v1.pcu.cat0;framework')
    end

    context 'when the MOF flag is absent and the shared converter URL is present' do
      before { converter_config.delete(:mof) }

      it 'returns 503 without making a converter request' do
        allow(HTTParty).to receive(:post).and_call_original

        post '/api/v1/mof/analyze', params: { cif: "data_test\n" }, as: :json

        expect(response).to have_http_status(:service_unavailable)
        expect(HTTParty).not_to have_received(:post)
      end
    end

    context 'when MOF is disabled and the shared converter URL is present' do
      before { converter_config.mof = false }

      it 'returns 503 without making a converter request' do
        allow(HTTParty).to receive(:post).and_call_original

        post '/api/v1/mof/analyze', params: { cif: "data_test\n" }, as: :json

        expect(response).to have_http_status(:service_unavailable)
        expect(HTTParty).not_to have_received(:post)
      end
    end

    context 'when the shared converter URL is empty' do
      let(:service_url) { nil }

      it 'returns 503' do
        post '/api/v1/mof/analyze', params: { cif: "data_test\n" }, as: :json

        expect(response).to have_http_status(:service_unavailable)
      end
    end

    [[], [{}], '', 'unexpected text', 42, true, false, nil].each do |body|
      it "returns 422 for a non-object converter body: #{body.inspect}" do
        stub_request(:post, "#{service_url}mofid").to_return(status: 200, body: body.to_json)

        post '/api/v1/mof/analyze', params: { cif: "data_test\n" }, as: :json

        expect(response).to have_http_status(:unprocessable_entity)
        expect(parsed_json_response['error']).to eq('Failed to analyze CIF')
      end
    end

    it 'rejects CIF payloads larger than the size limit' do
      oversized = 'x' * (Chemotion::MofAPI::MAX_CIF_BYTES + 1)

      post '/api/v1/mof/analyze', params: { cif: oversized }, as: :json

      expect(response).to have_http_status(:payload_too_large)
    end
  end

  describe 'GET /api/v1/ui/initialize' do
    it 'enables MOF when explicitly enabled and the shared converter is configured' do
      get '/api/v1/ui/initialize'

      expect(parsed_json_response['has_mof']).to be(true)
    end

    context 'when the MOF flag is absent and the shared converter URL is present' do
      before { converter_config.delete(:mof) }

      it 'disables MOF in the UI while leaving the converter enabled' do
        allow(HTTParty).to receive(:post).and_call_original

        get '/api/v1/ui/initialize'

        expect(parsed_json_response['has_mof']).to be(false)
        expect(parsed_json_response['has_converter']).to be(true)
        expect(HTTParty).not_to have_received(:post)
      end
    end

    context 'when MOF is disabled and the shared converter URL is present' do
      before { converter_config.mof = false }

      it 'disables MOF in the UI while leaving the converter enabled' do
        allow(HTTParty).to receive(:post).and_call_original

        get '/api/v1/ui/initialize'

        expect(parsed_json_response['has_mof']).to be(false)
        expect(parsed_json_response['has_converter']).to be(true)
        expect(HTTParty).not_to have_received(:post)
      end
    end

    context 'when the shared converter URL is empty' do
      let(:service_url) { nil }

      it 'disables MOF in the UI' do
        get '/api/v1/ui/initialize'

        expect(parsed_json_response['has_mof']).to be(false)
      end
    end
  end
end
