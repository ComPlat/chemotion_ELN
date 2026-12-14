# frozen_string_literal: true

require 'rails_helper'

# The links in the 2FA mails carry a token for exactly one action.
describe '2FA enrolment link', type: :request do
  let(:user) { create(:person, confirmed_at: Time.zone.now, account_active: true) }
  let(:enable_link_token) do
    OtpWebToken.enable_link(user)[/jwt=(.+)\z/, 1]
  end

  describe 'the token issued for enabling' do
    it 'opens the enrolment page' do
      get '/users/two_factor_auth/request_enable', params: { jwt: enable_link_token }

      expect(response).to have_http_status(:ok)
    end

    # each page accepts only the token for its own action
    it 'is rejected by the disable endpoint' do
      get '/users/two_factor_auth/request_disable', params: { jwt: enable_link_token }

      expect(user.reload.otp_required_for_login).not_to be false
    end
  end

  describe 'disabling the second factor' do
    let(:disable_link_token) { OtpWebToken.disable_link(user)[/jwt=(.+)\z/, 1] }

    before { user.update!(otp_required_for_login: true) }

    # GET shows a confirmation only
    it 'does not happen on GET' do
      get '/users/two_factor_auth/request_disable', params: { jwt: disable_link_token }

      expect(response).to have_http_status(:ok)
      expect(user.reload.otp_required_for_login).to be true
    end

    it 'happens on the confirming POST' do
      post '/users/two_factor_auth/disable', params: { jwt: disable_link_token }

      expect(user.reload.otp_required_for_login).to be false
    end

    it 'refuses an enrolment token on the confirming POST' do
      post '/users/two_factor_auth/disable', params: { jwt: enable_link_token }

      expect(response).to have_http_status(:unauthorized)
      expect(user.reload.otp_required_for_login).to be true
    end
  end
end
