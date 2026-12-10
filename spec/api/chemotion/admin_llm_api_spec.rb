# frozen_string_literal: true

# rubocop:disable RSpec/AnyInstance -- the object under test is built inside the code path
# rubocop:disable RSpec/MultipleExpectations -- these assert one API response as a whole
# rubocop:disable RSpec/NestedGroups -- endpoint / verb / case reads better than flattening it

require 'rails_helper'

describe Chemotion::AdminLlmAPI do
  let(:headers) { { 'CONTENT_TYPE' => 'application/json', 'ACCEPT' => 'application/json' } }

  # ── Non-admin rejects ────────────────────────────────────────────────────────

  context 'when the current user is not an admin' do
    let(:regular_user) { create(:person) }

    before do
      allow_any_instance_of(WardenAuthentication).to receive(:current_user).and_return(regular_user)
    end

    it 'rejects with 401 on GET /api/v1/admin/llm_config' do
      get '/api/v1/admin/llm_config', headers: headers
      expect(response).to have_http_status(:unauthorized)
    end
  end

  # ── Admin context ────────────────────────────────────────────────────────────

  context 'when the current user is an admin' do
    let!(:admin) { create(:admin) }

    before do
      allow_any_instance_of(WardenAuthentication).to receive(:current_user).and_return(admin)
    end

    describe 'GET /api/v1/admin/llm_config' do
      it 'shows a gate with no row at the default the resolver applies' do
        get '/api/v1/admin/llm_config', headers: headers

        expect(response).to have_http_status(:ok)
        body = JSON.parse(response.body)
        expect(body['institution_enabled']).to be true
        expect(body['custom_key_enabled']).to be false
        expect(body).not_to have_key('global_enabled')
      end

      context 'when a gate has include users' do
        let!(:person) { create(:person) }

        before do
          Matrice.find_or_create_by(name: 'aiUserApiKey').update!(enabled: false, include_ids: [person.id])
        end

        it 'returns them with a label' do
          get '/api/v1/admin/llm_config', headers: headers

          body = JSON.parse(response.body)
          expect(body['custom_key_include_users'].first['value']).to eq(person.id)
        end
      end
    end

    describe 'PUT /api/v1/admin/llm_config' do
      it 'keeps no aiFeatures gate' do
        put '/api/v1/admin/llm_config',
            params: { global_enabled: true, custom_key_enabled: true }.to_json,
            headers: headers

        expect(response).to have_http_status(:ok)
        expect(Matrice.find_by(name: 'aiFeatures')).to be_nil
      end

      it 'toggles the aiUserApiKey (personal key) gate' do
        Matrice.find_or_create_by(name: 'aiUserApiKey').update!(enabled: false, include_ids: [], exclude_ids: [])
        put '/api/v1/admin/llm_config',
            params: { custom_key_enabled: true }.to_json,
            headers: headers

        expect(response).to have_http_status(:ok)
        expect(Matrice.find_by(name: 'aiUserApiKey').enabled).to be true
      ensure
        Matrice.find_by(name: 'aiUserApiKey')&.destroy
      end

      it 'toggles the aiGlobalProvider (institution) gate' do
        Matrice.find_or_create_by(name: 'aiGlobalProvider').update!(enabled: true, include_ids: [], exclude_ids: [])
        put '/api/v1/admin/llm_config',
            params: { institution_enabled: false }.to_json,
            headers: headers

        expect(response).to have_http_status(:ok)
        expect(Matrice.find_by(name: 'aiGlobalProvider').enabled).to be false
      ensure
        Matrice.find_by(name: 'aiGlobalProvider')&.destroy
      end
    end
  end
end
# rubocop:enable RSpec/AnyInstance
# rubocop:enable RSpec/MultipleExpectations
# rubocop:enable RSpec/NestedGroups
