# frozen_string_literal: true

require 'rails_helper'

describe Chemotion::EditorAPI do
  include_context 'api request authorization context'

  describe 'GET /api/v1/editor/config' do
    before do
      { 'editors.docserver.uri' => 'https://docs.example.org',
        'editors.info.title' => 'Lab ELN' }.each { |key, value| TenantConfigItem.create!(key: key, value: value) }

      get '/api/v1/editor/config'
    end

    it 'answers the editor settings of the tenant', :aggregate_failures do
      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to include(
        'docserver_api' => 'https://docs.example.org',
        'title' => 'Lab ELN',
        'author_id' => user.id,
      )
    end
  end

  describe 'GET /api/v1/editor/:id/start' do
    let(:attachment) do
      create(:attachment, filename: 'report.docx', attachable: nil, created_by: user.id, created_for: user.id)
    end

    before do
      allow(AppConfig).to receive(:get).and_call_original
      allow(AppConfig).to receive(:get).with('editors.docserver.ext').and_return(['docx'])
      allow(AppConfig).to receive(:get).with('only_office_secret_key_base').and_return('only-office-secret')

      get "/api/v1/editor/#{attachment.id}/start"
    end

    it 'signs the OnlyOffice token with only_office_secret_key_base from AppConfig', :aggregate_failures do
      payload, = JWT.decode(response.parsed_body['only_office_token'], 'only-office-secret', true,
                            algorithm: 'HS256')

      expect(response).to have_http_status(:ok)
      expect(payload.dig('document', 'att_id')).to eq(attachment.id)
      expect(Attachment.find(attachment.id)).to be_editing
    end

    context 'when only_office_secret_key_base is not set' do
      before do
        allow(AppConfig).to receive(:get).with('only_office_secret_key_base').and_return(nil)
        Attachment.find(attachment.id).editing_end!

        get "/api/v1/editor/#{attachment.id}/start"
      end

      it 'signs with the development secret outside production' do
        payload, = JWT.decode(response.parsed_body['only_office_token'],
                              described_class::DEVELOPMENT_ONLY_OFFICE_SECRET, true, algorithm: 'HS256')

        expect(payload.dig('document', 'att_id')).to eq(attachment.id)
      end
    end
  end
end
