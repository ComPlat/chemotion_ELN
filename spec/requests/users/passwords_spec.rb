# frozen_string_literal: true

require 'rails_helper'

RSpec.describe 'Users::Passwords' do
  let(:user) { create(:person) }

  describe 'PUT /users/password (reset password)' do
    let(:reset_params) do
      { user: { reset_password_token: user.send_reset_password_instructions,
                password: 'changed123', password_confirmation: 'changed123' } }
    end

    it 'signs in and returns a token for a user without two-factor sign in' do
      put '/users/password', params: reset_params, as: :json

      expect(response).to have_http_status :ok
      expect(parsed_json_response['token']).to be_present
    end

    it 'changes the password of a locked account without signing in or signing another user out' do
      other_user = create(:person)
      post '/users/sign_in', params: { user: { login: other_user.name_abbreviation, password: 'testtest' } }, as: :json
      user.lock_access!(send_instructions: false)

      put '/users/password', params: reset_params, as: :json

      expect(response).to have_http_status :ok
      expect(parsed_json_response).to include('message' => 'Your password has been changed successfully.', 'token' => nil)
      expect(user.reload.valid_password?('changed123')).to be true
      get '/api/v1/users/current', as: :json
      expect(parsed_json_response.dig('user', 'id')).to eq(other_user.id)
    end

    it 'starts from a fresh session when another user was signed in on this browser' do
      other_user = create(:person)
      post '/users/sign_in', params: { user: { login: other_user.name_abbreviation, password: 'testtest' } }, as: :json
      allow(Oauth2::Radar).to receive(:get_authorize_url).and_return('https://radar.example.org/authorize')
      get '/oauth/radar/archive', params: { collection_id: Collection.own_collections_for(other_user).first.id }
      expect(session[:radar_collection_id]).to be_present

      put '/users/password', params: reset_params, as: :json

      expect(response).to have_http_status :ok
      expect(session[:radar_collection_id]).to be_nil
    end

    context 'when the user has two-factor sign in on' do
      before { user.update!(otp_secret: User.generate_otp_secret, otp_required_for_login: true) }

      it 'changes the password without signing in or returning a token' do
        put '/users/password', params: reset_params, as: :json

        expect(response).to have_http_status :ok
        expect(parsed_json_response['token']).to be_nil
        expect(user.reload.valid_password?('changed123')).to be true

        get '/api/v1/users/current', as: :json
        expect(response).to have_http_status :unauthorized
      end
    end
  end
end
