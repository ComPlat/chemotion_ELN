# frozen_string_literal: true

require 'rails_helper'

RSpec.describe 'Password reset' do
  let(:user) { create(:person) }
  let(:new_password) { 'a-new-password-1' }

  def reset_password
    raw_token = user.send_reset_password_instructions
    put '/users/password', params: {
      user: { reset_password_token: raw_token, password: new_password, password_confirmation: new_password },
    }
  end

  def signed_in_user_id
    get '/api/v1/users/current'
    response.parsed_body.dig('user', 'id') if response.status == 200
  end

  it 'changes the password and signs in an account without two-factor authentication' do
    reset_password

    expect(response).to have_http_status(:redirect)
    expect(user.reload.valid_password?(new_password)).to be true
    expect(signed_in_user_id).to eq(user.id)
  end

  context 'with two-factor authentication' do
    before { user.update!(otp_secret: User.generate_otp_secret, otp_required_for_login: true) }

    it 'changes the password but does not sign in' do
      reset_password

      expect(response).to redirect_to(new_user_session_path)
      expect(user.reload.valid_password?(new_password)).to be true
      expect(signed_in_user_id).to be_nil
    end
  end

  context 'when the account is deactivated' do
    before { user.update!(account_active: false) }

    it 'changes the password but does not sign in' do
      reset_password

      expect(response).to redirect_to(new_user_session_path)
      expect(signed_in_user_id).to be_nil
    end
  end

  context 'with a wrong reset token' do
    it 'changes nothing' do
      put '/users/password', params: {
        user: { reset_password_token: 'wrong', password: new_password, password_confirmation: new_password },
      }

      expect(user.reload.valid_password?(new_password)).to be false
      expect(signed_in_user_id).to be_nil
    end
  end
end
