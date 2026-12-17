# frozen_string_literal: true

require 'rails_helper'

RSpec.describe 'Two-factor mail links' do
  let(:user) { create(:person) }
  let(:enable_jwt) { jwt_of(OtpWebToken.enable_link(user)) }
  let(:disable_jwt) { jwt_of(OtpWebToken.disable_link(user)) }

  def jwt_of(link)
    Rack::Utils.parse_query(URI(link).query)['jwt']
  end

  describe 'enabling' do
    it 'shows the QR code for an enable link' do
      get '/users/two_factor_auth/request_enable', params: { jwt: enable_jwt }

      expect(response).to have_http_status(:ok)
      expect(response.body).to include('<svg')
    end

    it 'switches 2FA on with a valid code' do
      get '/users/two_factor_auth/request_enable', params: { jwt: enable_jwt }
      code = user.reload.current_otp

      post '/users/two_factor_auth/verify', params: { jwt: enable_jwt, code: code }

      expect(response).to have_http_status(:ok)
      expect(user.reload.otp_required_for_login).to be(true)
    end

    it 'shows the form again after a wrong code' do
      get '/users/two_factor_auth/request_enable', params: { jwt: enable_jwt }

      post '/users/two_factor_auth/verify', params: { jwt: enable_jwt, code: '000000' }

      expect(response).to have_http_status(:unprocessable_entity)
      expect(response.body).to include('<svg')
      expect(user.reload.otp_required_for_login).to be_falsey
    end

    it 'accepts only an enable link' do
      get '/users/two_factor_auth/request_enable', params: { jwt: disable_jwt }

      expect(response).to have_http_status(:unauthorized)
    end
  end

  describe 'disabling' do
    before { user.update!(otp_secret: User.generate_otp_secret, otp_required_for_login: true) }

    it 'only asks for confirmation on GET' do
      get '/users/two_factor_auth/request_disable', params: { jwt: disable_jwt }

      expect(response).to have_http_status(:ok)
      expect(response.body).to include('/users/two_factor_auth/disable')
      expect(user.reload.otp_required_for_login).to be(true)
    end

    it 'switches 2FA off on POST' do
      post '/users/two_factor_auth/disable', params: { jwt: disable_jwt }

      expect(response).to have_http_status(:ok)
      expect(user.reload.otp_required_for_login).to be(false)
    end

    it 'accepts only a disable link on the confirmation page' do
      get '/users/two_factor_auth/request_disable', params: { jwt: enable_jwt }

      expect(response).to have_http_status(:unauthorized)
      expect(user.reload.otp_required_for_login).to be(true)
    end

    it 'accepts only a disable link for disabling' do
      post '/users/two_factor_auth/disable', params: { jwt: enable_jwt }

      expect(response).to have_http_status(:unauthorized)
      expect(user.reload.otp_required_for_login).to be(true)
    end

    it 'accepts only an enable link for verifying a code' do
      post '/users/two_factor_auth/verify', params: { jwt: disable_jwt, code: user.current_otp }

      expect(response).to have_http_status(:unauthorized)
    end

    it 'disables on POST only' do
      expect { get '/users/two_factor_auth/disable', params: { jwt: disable_jwt } }
        .to raise_error(ActionController::RoutingError)
      expect(user.reload.otp_required_for_login).to be(true)
    end
  end

  describe 'invalid links' do
    it 'shows the invalid link page for a deleted user' do
      jwt = enable_jwt
      user.destroy

      get '/users/two_factor_auth/request_enable', params: { jwt: jwt }

      expect(response).to have_http_status(:unauthorized)
    end

    it 'shows the expired link page after 30 minutes' do
      jwt = enable_jwt

      travel(31.minutes) do
        get '/users/two_factor_auth/request_enable', params: { jwt: jwt }
      end

      expect(response).to have_http_status(:unauthorized)
      expect(response.body).to include(I18n.t('two_factor_auth_controller.decode_jwt.error_message_expired_token'))
    end

    it 'shows the invalid link page for an enable link once 2FA is on' do
      jwt = enable_jwt
      get '/users/two_factor_auth/request_enable', params: { jwt: jwt }
      post '/users/two_factor_auth/verify', params: { jwt: jwt, code: user.reload.current_otp }
      expect(user.reload.otp_required_for_login).to be(true)

      get '/users/two_factor_auth/request_enable', params: { jwt: jwt }

      expect(response).to have_http_status(:unauthorized)
      expect(response.body).not_to include('<svg')
    end

    it 'rejects a code for an enable link once 2FA is on' do
      user.update!(otp_secret: User.generate_otp_secret, otp_required_for_login: true)

      post '/users/two_factor_auth/verify', params: { jwt: enable_jwt, code: user.current_otp }

      expect(response).to have_http_status(:unauthorized)
    end

    it 'rejects a missing token' do
      get '/users/two_factor_auth/request_enable'

      expect(response).to have_http_status(:unauthorized)
    end
  end
end
