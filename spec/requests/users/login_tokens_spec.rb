# frozen_string_literal: true

require 'rails_helper'

RSpec.describe 'Login tokens' do
  let(:user) { create(:person) }
  let(:token) { Usecases::Public::BuildToken.execute!(username: user.name_abbreviation, password: 'testtest') }

  def current_user_with(jwt)
    get '/api/v1/users/current', headers: { 'Authorization' => "Bearer #{jwt}" }, as: :json
  end

  describe 'API requests with a login token' do
    it 'are answered for an active user' do
      current_user_with(token)

      expect(response).to have_http_status :ok
      expect(parsed_json_response.dig('user', 'id')).to eq(user.id)
    end

    it 'are refused once the account is deactivated' do
      jwt = token
      user.update!(account_active: false)

      current_user_with(jwt)

      expect(response).to have_http_status :unauthorized
    end

    it 'stay refused when the account is activated again' do
      jwt = token
      user.update!(account_active: false)
      user.update!(account_active: true)

      current_user_with(jwt)

      expect(response).to have_http_status :unauthorized
    end

    it 'are refused after the password was changed' do
      jwt = token
      user.update!(password: 'changed123', password_confirmation: 'changed123')

      current_user_with(jwt)

      expect(response).to have_http_status :unauthorized
    end

    it 'are refused after two-factor sign in was turned on' do
      jwt = token
      user.update!(otp_secret: User.generate_otp_secret, otp_required_for_login: true)

      current_user_with(jwt)

      expect(response).to have_http_status :unauthorized
    end

    it 'are refused for an account locked by an administrator' do
      jwt = token
      user.lock_by_admin!

      current_user_with(jwt)

      expect(response).to have_http_status :unauthorized
    end
  end

  describe 'browser sign out' do
    it 'keeps API login tokens valid' do
      jwt = token
      post '/users/sign_in', params: { user: { login: user.name_abbreviation, password: 'testtest' } }
      delete '/users/sign_out'

      current_user_with(jwt)

      expect(response).to have_http_status :ok
    end
  end

  describe 'DELETE /api/v1/users/login_tokens' do
    it 'ends the API login tokens for a request with a login token' do
      jwt = token
      delete '/api/v1/users/login_tokens', headers: { 'Authorization' => "Bearer #{jwt}" }, as: :json
      expect(response).to have_http_status :no_content

      current_user_with(jwt)
      expect(response).to have_http_status :unauthorized
    end

    it 'ends the API login tokens for a request with an API token, which itself stays valid' do
      jwt = token
      api_token = user.api_tokens.create!(name: 'CI').plain_token

      delete '/api/v1/users/login_tokens', headers: { 'Authorization' => "Bearer #{api_token}" }, as: :json

      expect(response).to have_http_status :no_content
      expect(user.reload.api_token_version).to eq(1)
      current_user_with(jwt)
      expect(response).to have_http_status :unauthorized
      current_user_with(api_token)
      expect(response).to have_http_status :ok
    end

    it 'ends the API login tokens for a request of the browser session' do
      jwt = token
      post '/users/sign_in', params: { user: { login: user.name_abbreviation, password: 'testtest' } }

      delete '/api/v1/users/login_tokens', as: :json

      expect(response).to have_http_status :no_content
      expect(Usecases::Authentication::LoginToken.user_for(jwt)).to be_nil
    end
  end

  describe 'API tokens of an account that cannot sign in' do
    it 'are refused' do
      api_token = user.api_tokens.create!(name: 'CI').plain_token
      user.update!(account_active: false)

      current_user_with(api_token)

      expect(response).to have_http_status :unauthorized
    end

    it 'are refused for an account locked by an administrator, also once it is set active again' do
      api_token = user.api_tokens.create!(name: 'CI').plain_token
      user.lock_by_admin!
      user.reload.update!(account_active: true)

      current_user_with(api_token)

      expect(response).to have_http_status :unauthorized
    end
  end

  describe 'failed sign in attempts' do
    it 'lock password sign in but leave existing login tokens and API tokens working', :aggregate_failures do
      jwt = token
      api_token = user.api_tokens.create!(name: 'CI').plain_token

      Devise.maximum_attempts.times do
        post '/api/v1/public/token', params: { username: user.name_abbreviation, password: 'wrong-password' }
      end
      expect(user.reload.access_locked?).to be true

      post '/api/v1/public/token', params: { username: user.name_abbreviation, password: 'testtest' }
      expect(response).to have_http_status :unauthorized

      current_user_with(jwt)
      expect(parsed_json_response.dig('user', 'id')).to eq(user.id)

      current_user_with(api_token)
      expect(parsed_json_response.dig('user', 'id')).to eq(user.id)
    end
  end
end
