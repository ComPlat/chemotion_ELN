# frozen_string_literal: true

require 'rails_helper'

RSpec.describe 'Users::Sessions' do
  describe 'POST /users/sign_in' do
    let(:user) { create(:person) }
    let(:password) { 'testtest' }
    let(:user_params) { { login: user.name_abbreviation, password: password } }

    def sign_in_json(params = user_params)
      post '/users/sign_in', params: { user: params }, as: :json
    end

    context 'with correct credentials' do
      it 'signs in and returns a token' do
        sign_in_json

        expect(response).to have_http_status :ok
        expect(parsed_json_response['token']).to be_present
        expect(response.headers['Authorization']).to eq("Bearer #{parsed_json_response['token']}")
      end
    end

    context 'with a wrong password' do
      let(:password) { 'wrong-password' }

      it 'responds 400' do
        sign_in_json

        expect(response).to have_http_status :bad_request
      end

      it 'counts the failed attempt exactly once' do
        expect { sign_in_json }.to change { user.reload.failed_attempts }.by(1)
      end
    end

    context 'when the account is locked' do
      before { user.lock_access!(send_instructions: false) }

      it 'does not sign in with the correct password' do
        sign_in_json

        expect(response).to have_http_status :bad_request
        expect(parsed_json_response).not_to have_key('token')
      end
    end

    context 'when the user has 2FA enabled' do
      before do
        user.update!(otp_secret: User.generate_otp_secret, otp_required_for_login: true)
      end

      it 'asks for an OTP when none is submitted' do
        sign_in_json

        expect(response).to have_http_status :unauthorized
        expect(parsed_json_response).to include('otp_required' => true, 'otp_wrong' => false)
      end

      it 'signs in with a correct OTP' do
        sign_in_json(user_params.merge(otp_attempt: user.current_otp))

        expect(response).to have_http_status :ok
        expect(parsed_json_response['token']).to be_present
      end

      it 'rejects a wrong OTP' do
        sign_in_json(user_params.merge(otp_attempt: '000000'))

        expect(response).to have_http_status :unauthorized
        expect(parsed_json_response).to include('otp_required' => true, 'otp_wrong' => true)
        expect(parsed_json_response).not_to have_key('token')
      end

      # Regression: an HTML request with a wrong OTP used to fall through to
      # Devise's default strategies, where :database_authenticatable signed
      # the user in with the password alone.
      it 'rejects an HTML request with a wrong OTP without signing in' do
        expect do
          post '/users/sign_in', params: { user: user_params.merge(otp_attempt: '000000') }
        end.to raise_error(ActionController::UnknownFormat)

        expect(user.reload.sign_in_count).to eq(0)
      end
    end

    context 'when another user is signed in' do
      let(:other_user) { create(:person) }

      before { sign_in_json(login: other_user.name_abbreviation, password: password) }

      it 'answers wrong credentials with 400 and no token' do
        sign_in_json(login: user.name_abbreviation, password: 'wrong-password')

        expect(response).to have_http_status :bad_request
        expect(parsed_json_response).not_to have_key('token')
      end

      def session_user_id
        get '/api/v1/users/current', as: :json
        parsed_json_response.dig('user', 'id')
      end

      it 'keeps the session of the signed-in user after wrong credentials' do
        sign_in_json(login: user.name_abbreviation, password: 'wrong-password')

        expect(session_user_id).to eq(other_user.id)
      end

      it 'keeps the session of the signed-in user for an inactive account with the right password' do
        user.update!(account_active: false)

        sign_in_json

        expect(response).to have_http_status :bad_request
        expect(session_user_id).to eq(other_user.id)
      end

      it 'keeps the session of the signed-in user while asking for a one-time code' do
        user.update!(otp_secret: User.generate_otp_secret, otp_required_for_login: true)

        sign_in_json

        expect(parsed_json_response).to include('otp_required' => true)
        expect(session_user_id).to eq(other_user.id)
      end

      it 'starts from a fresh session, without the other user\'s session data' do
        allow(Oauth2::Radar).to receive(:get_authorize_url).and_return('https://radar.example.org/authorize')
        get '/oauth/radar/archive', params: { collection_id: Collection.own_collections_for(other_user).first.id }
        expect(session[:radar_collection_id]).to be_present

        sign_in_json

        expect(response).to have_http_status :ok
        expect(session[:radar_collection_id]).to be_nil
      end

      it 'starts from a fresh session also when a page check already signed the other user out' do
        allow(Oauth2::Radar).to receive(:get_authorize_url).and_return('https://radar.example.org/authorize')
        collection_id = Collection.own_collections_for(other_user).first.id
        get '/oauth/radar/archive', params: { collection_id: collection_id }
        other_user.lock_access!(send_instructions: false)
        # Devise signs the locked user out of its scope only; the other session data stays
        get '/oauth/radar/archive', params: { collection_id: collection_id }
        expect(session[:radar_collection_id]).to be_present

        sign_in_json

        expect(response).to have_http_status :ok
        expect(session[:radar_collection_id]).to be_nil
      end

      it 'signs in the user of the submitted credentials' do
        sign_in_json

        expect(response).to have_http_status :ok
        token = parsed_json_response['token']
        expect(JsonWebToken.decode(token, purpose: :login)[:user_id]).to eq(user.id)
        expect(session_user_id).to eq(user.id)
      end
    end

    context 'when the signed-in user of this browser has been locked since' do
      let(:other_user) { create(:person) }

      it 'signs in the user of the submitted credentials' do
        sign_in_json(login: other_user.name_abbreviation, password: password)
        other_user.lock_access!(send_instructions: false)

        sign_in_json

        expect(response).to have_http_status :ok
        expect(JsonWebToken.decode(parsed_json_response['token'], purpose: :login)[:user_id]).to eq(user.id)
      end
    end

    context 'when the user is already signed in on this browser' do
      it 'resets the failed attempts of a new sign in' do
        sign_in_json
        user.update_columns(failed_attempts: 2) # rubocop:disable Rails/SkipsModelValidations

        sign_in_json

        expect(response).to have_http_status :ok
        expect(user.reload.failed_attempts).to eq(0)
      end
    end
  end
end
