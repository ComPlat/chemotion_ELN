# frozen_string_literal: true

require 'rails_helper'

RSpec.describe 'API user of a request' do
  let(:user) { create(:person) }
  let(:token) do
    JsonWebToken.encode({ user_id: user.id, first_name: user.first_name, last_name: user.last_name }, purpose: :login)
  end

  def current_user_with(authorization = nil)
    headers = authorization ? { 'Authorization' => "Bearer #{authorization}" } : {}
    get '/api/v1/users/current', headers: headers, as: :json
  end

  def sign_in_session
    post '/users/sign_in', params: { user: { login: user.name_abbreviation, password: 'testtest' } }
    current_user_with
    expect(parsed_json_response.dig('user', 'id')).to eq(user.id)
  end

  describe 'accounts that cannot sign in' do
    it 'are refused with their browser session once deactivated, and signed out' do
      sign_in_session
      user.update!(account_active: false)

      current_user_with
      expect(response).to have_http_status :unauthorized

      user.update!(account_active: true)
      current_user_with
      expect(response).to have_http_status :unauthorized
    end

    it 'are refused with their browser session once locked' do
      sign_in_session
      user.lock_access!(send_instructions: false)

      current_user_with

      expect(response).to have_http_status :unauthorized
    end

    it 'are refused with a login token once deactivated' do
      user.update!(account_active: false)

      current_user_with(token)

      expect(response).to have_http_status :unauthorized
    end

    it 'keep their login token while locked after failed sign in attempts' do
      user.lock_access!(send_instructions: false)

      current_user_with(token)

      expect(parsed_json_response.dig('user', 'id')).to eq(user.id)
    end

    it 'are refused with an API token once deactivated' do
      api_token = user.api_tokens.create!(name: 'CI').plain_token
      user.update!(account_active: false)

      current_user_with(api_token)

      expect(response).to have_http_status :unauthorized
    end

    it 'keep their API token while locked after failed sign in attempts' do
      api_token = user.api_tokens.create!(name: 'CI').plain_token
      user.lock_access!(send_instructions: false)

      current_user_with(api_token)

      expect(parsed_json_response.dig('user', 'id')).to eq(user.id)
    end

    it 'leave an active account with its session, login token and API token alone' do
      api_token = user.api_tokens.create!(name: 'CI').plain_token

      current_user_with(token)
      expect(parsed_json_response.dig('user', 'id')).to eq(user.id)

      current_user_with(api_token)
      expect(parsed_json_response.dig('user', 'id')).to eq(user.id)

      sign_in_session
    end
  end
end
