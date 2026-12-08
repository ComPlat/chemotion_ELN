# frozen_string_literal: true

require 'rails_helper'

RSpec.describe 'API user of a request' do
  let(:user) { create(:person) }
  let(:token) { Usecases::Authentication::BuildToken.by_user(user) }

  def current_user_with(jwt)
    get '/api/v1/users/current', headers: { 'Authorization' => "Bearer #{jwt}" }, as: :json
  end

  describe 'API requests with both a session and a login token' do
    let(:other_user) { create(:person) }

    def sign_in_session_as(person)
      post '/users/sign_in', params: { user: { login: person.name_abbreviation, password: 'testtest' } }, as: :json
      expect(response).to have_http_status :ok
    end

    it 'are refused with session_mismatch when the token belongs to another user' do
      sign_in_session_as(other_user)

      current_user_with(token)

      expect(response).to have_http_status :unauthorized
      expect(parsed_json_response).to include('session_mismatch' => true)
    end

    it 'are answered as the user when session and token belong to the same user' do
      sign_in_session_as(user)

      current_user_with(token)

      expect(parsed_json_response.dig('user', 'id')).to eq(user.id)
    end

    it 'are refused with session_mismatch for an expired login token of another user' do
      jwt = JsonWebToken.encode({ user_id: user.id }, 1.hour.ago, purpose: :login)
      sign_in_session_as(other_user)

      current_user_with(jwt)

      expect(parsed_json_response).to include('session_mismatch' => true)
    end

    it 'are refused with session_mismatch for an API token of another user' do
      api_token = user.api_tokens.create!(name: 'CI').plain_token
      sign_in_session_as(other_user)

      current_user_with(api_token)

      expect(parsed_json_response).to include('session_mismatch' => true)
    end

    context 'with CSRF protection' do
      include_context 'with CSRF protection'

      it 'keep the CSRF token after ending the session of a deactivated account' do
        csrf_token = sign_in_with_csrf(user)
        allow(Oauth2::Radar).to receive(:get_authorize_url).and_return('https://radar.example.org/authorize')
        get '/oauth/radar/archive', params: { collection_id: Collection.own_collections_for(user).first.id }

        user.update!(account_active: false)
        get '/api/v1/users/current', as: :json
        expect(response).to have_http_status :unauthorized
        expect(session[:radar_collection_id]).to be_nil

        post '/users/sign_in',
             params: { user: { login: other_user.name_abbreviation, password: 'testtest' } },
             headers: { 'X-CSRF-Token' => csrf_token }, as: :json
        expect(response).to have_http_status :ok
      end
    end

    it 'end the session of a deactivated account without its data reaching the next user' do
      sign_in_session_as(user)
      allow(Oauth2::Radar).to receive(:get_authorize_url).and_return('https://radar.example.org/authorize')
      get '/oauth/radar/archive', params: { collection_id: Collection.own_collections_for(user).first.id }
      expect(session[:radar_collection_id]).to be_present

      user.update!(account_active: false)
      get '/api/v1/users/current', as: :json
      expect(response).to have_http_status :unauthorized
      expect(session[:radar_collection_id]).to be_nil

      sign_in_session_as(other_user)
      expect(session[:radar_collection_id]).to be_nil
    end

    it 'name the user they answer for' do
      sign_in_session_as(user)

      get '/api/v1/users/current', as: :json

      expect(response.headers['X-Chemotion-User-Id']).to eq(user.id.to_s)
    end

    it 'are answered as the user of the session without a token' do
      sign_in_session_as(other_user)

      get '/api/v1/users/current', as: :json

      expect(parsed_json_response.dig('user', 'id')).to eq(other_user.id)
    end
  end

  describe 'accounts that cannot sign in' do
    def sign_in_session
      post '/users/sign_in', params: { user: { login: user.name_abbreviation, password: 'testtest' } }, as: :json
      expect(response).to have_http_status :ok
      parsed_json_response['token']
    end

    it 'are refused with the session and their own login token once deactivated' do
      jwt = sign_in_session
      user.update!(account_active: false)

      current_user_with(jwt)

      expect(response).to have_http_status :unauthorized
    end

    it 'are refused with the session and their own login token once locked' do
      jwt = sign_in_session
      user.lock_access!(send_instructions: false)

      current_user_with(jwt)

      expect(response).to have_http_status :unauthorized
    end

    it 'are refused with a login token only once deactivated' do
      user.update!(account_active: false)

      current_user_with(token)

      expect(response).to have_http_status :unauthorized
    end

    it 'are refused with a login token only once locked' do
      user.lock_access!(send_instructions: false)

      current_user_with(token)

      expect(response).to have_http_status :unauthorized
    end

    it 'are refused with an API token once deactivated' do
      api_token = user.api_tokens.create!(name: 'CI').plain_token
      user.update!(account_active: false)

      current_user_with(api_token)

      expect(response).to have_http_status :unauthorized
    end

    it 'are refused with an API token once locked' do
      api_token = user.api_tokens.create!(name: 'CI').plain_token
      user.lock_access!(send_instructions: false)

      current_user_with(api_token)

      expect(response).to have_http_status :unauthorized
    end

    it 'leave an active account with its login token and API token alone' do
      api_token = user.api_tokens.create!(name: 'CI').plain_token

      current_user_with(token)
      expect(parsed_json_response.dig('user', 'id')).to eq(user.id)

      current_user_with(api_token)
      expect(parsed_json_response.dig('user', 'id')).to eq(user.id)
    end
  end

  describe 'the user an API answer is for' do
    it 'is named for a login token' do
      current_user_with(token)

      expect(response.headers['X-Chemotion-User-Id']).to eq(user.id.to_s)
    end

    it 'is not named for a guest' do
      get '/api/v1/public/ping', as: :json

      expect(response.headers).not_to have_key('X-Chemotion-User-Id')
    end

    it 'is not named for a refused request' do
      get '/api/v1/users/current', as: :json

      expect(response).to have_http_status :unauthorized
      expect(response.headers).not_to have_key('X-Chemotion-User-Id')
    end
  end
end
