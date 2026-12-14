# frozen_string_literal: true

require 'rails_helper'

RSpec.describe 'CSRF protection of the Rails pages' do
  include_context 'with CSRF protection'

  let(:user) { create(:person) }

  def signed_in_user_id
    get '/api/v1/users/current'
    response.parsed_body.dig('user', 'id') if response.status == 200
  end

  describe 'sign in' do
    it 'signs in with the token of the page' do
      sign_in_with_csrf(user)

      expect(signed_in_user_id).to eq(user.id)
    end

    it 'is rejected without a token' do
      expect do
        post '/users/sign_in', params: { user: { login: user.name_abbreviation, password: 'testtest' } }
      end.to raise_error(ActionController::InvalidAuthenticityToken)
    end

    it 'logs when the Origin header does not match the request URL' do
      token = fetch_csrf_token
      allow(Rails.logger).to receive(:warn)

      expect do
        post '/users/sign_in', params: { user: { login: user.name_abbreviation, password: 'testtest' } },
                               headers: csrf_header(token).merge('Origin' => 'https://eln.example')
      end.to raise_error(ActionController::InvalidAuthenticityToken)
      expect(Rails.logger).to have_received(:warn).with(/X-Forwarded-Proto/)
    end

    it 'logs the referrer policy as the cause of Origin: null' do
      token = fetch_csrf_token
      allow(Rails.logger).to receive(:warn)

      expect do
        post '/users/sign_in', params: { user: { login: user.name_abbreviation, password: 'testtest' } },
                               headers: csrf_header(token).merge('Origin' => 'null')
      end.to raise_error(ActionController::InvalidAuthenticityToken)
      expect(Rails.logger).to have_received(:warn).with(/Referrer-Policy/)
      expect(Rails.logger).not_to have_received(:warn).with(/X-Forwarded-Proto/)
    end

    it 'answers a JSON request without a token with 422' do
      post '/users/sign_in', params: { user: { login: user.name_abbreviation, password: 'testtest' } }, as: :json

      expect(response).to have_http_status :unprocessable_entity
      expect(parsed_json_response).to eq('error' => 'invalid_authenticity_token')
    end
  end

  describe 'two-factor mail link pages' do
    def jwt_of(link)
      Rack::Utils.parse_query(URI(link).query)['jwt']
    end

    # Loads the page and returns the authenticity token of its form.
    def form_token(path, jwt)
      get path, params: { jwt: jwt }
      response.body[/name="authenticity_token" value="([^"]+)"/, 1]
    end

    it 'switches 2FA on with the form of the page' do
      jwt = jwt_of(OtpWebToken.enable_link(user))
      token = form_token('/users/two_factor_auth/request_enable', jwt)

      post '/users/two_factor_auth/verify',
           params: { jwt: jwt, code: user.reload.current_otp, authenticity_token: token }

      expect(response).to have_http_status(:ok)
      expect(user.reload.otp_required_for_login).to be(true)
    end

    it 'switches 2FA off with the form of the confirmation page' do
      user.update!(otp_secret: User.generate_otp_secret, otp_required_for_login: true)
      jwt = jwt_of(OtpWebToken.disable_link(user))
      token = form_token('/users/two_factor_auth/request_disable', jwt)

      post '/users/two_factor_auth/disable', params: { jwt: jwt, authenticity_token: token }

      expect(response).to have_http_status(:ok)
      expect(user.reload.otp_required_for_login).to be(false)
    end
  end

  describe 'account deletion (DELETE /users)' do
    it 'deletes the account with the token of the page' do
      token = sign_in_with_csrf(user)

      delete '/users', headers: csrf_header(token)

      expect(User.find_by(id: user.id)).to be_nil
    end

    it 'keeps the account without a token' do
      sign_in_with_csrf(user)

      expect { delete '/users' }.to raise_error(ActionController::InvalidAuthenticityToken)
      expect(User.find_by(id: user.id)).to be_present
    end

    it 'keeps the account with the token of the page loaded before sign in' do
      stale_token = fetch_csrf_token
      post '/users/sign_in', params: { user: { login: user.name_abbreviation, password: 'testtest' } },
                             headers: csrf_header(stale_token)

      expect { delete '/users', headers: csrf_header(stale_token) }
        .to raise_error(ActionController::InvalidAuthenticityToken)
      expect(User.find_by(id: user.id)).to be_present
    end
  end

  describe 'sign out (DELETE /users/sign_out)' do
    it 'signs out with the token of the page' do
      token = sign_in_with_csrf(user)

      delete '/users/sign_out', headers: csrf_header(token)

      expect(signed_in_user_id).to be_nil
    end
  end
end
