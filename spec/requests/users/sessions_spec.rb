# frozen_string_literal: true

require 'rails_helper'

RSpec.describe 'Sign in' do
  let(:password) { 'testtest' }
  let(:user) { create(:person) }

  def sign_in_with(login: user.name_abbreviation, password: self.password, otp_attempt: nil)
    post '/users/sign_in', params: { user: { login: login, password: password, otp_attempt: otp_attempt }.compact }
  end

  def signed_in_user_id
    get '/api/v1/users/current'
    response.parsed_body.dig('user', 'id') if response.status == 200
  end

  it 'answers 400 to a request without credentials' do
    post '/users/sign_in', params: { login: user.name_abbreviation }

    expect(response).to have_http_status(:bad_request)
  end

  context 'without two-factor authentication' do
    it 'signs in with the password' do
      sign_in_with

      expect(signed_in_user_id).to eq(user.id)
    end

    it 'signs in with the email in another case' do
      sign_in_with(login: user.email.upcase)

      expect(signed_in_user_id).to eq(user.id)
    end

    it 'does not sign in with a wrong password and counts the attempt' do
      expect { sign_in_with(password: 'wrong-password') }.to change { user.reload.failed_attempts }.by(1)
      expect(signed_in_user_id).to be_nil
    end
  end

  context 'with two-factor authentication' do
    before { user.update!(otp_secret: User.generate_otp_secret, otp_required_for_login: true) }

    it 'asks for the code after a correct password' do
      sign_in_with

      expect(response).to have_http_status(:unauthorized)
      expect(response.parsed_body).to include('otp_required' => true, 'otp_wrong' => false)
      expect(signed_in_user_id).to be_nil
    end

    it 'signs in with the password and a valid code' do
      sign_in_with(otp_attempt: user.current_otp)

      expect(signed_in_user_id).to eq(user.id)
    end

    it 'asks again after a wrong code' do
      sign_in_with(otp_attempt: '000000')

      expect(response).to have_http_status(:unauthorized)
      expect(response.parsed_body).to include('otp_required' => true, 'otp_wrong' => true)
      expect(signed_in_user_id).to be_nil
    end

    it 'counts a wrong code as a failed attempt' do
      expect { sign_in_with(otp_attempt: '000000') }.to change { user.reload.failed_attempts }.by(1)
    end

    {
      'name abbreviation' => ->(u) { u.name_abbreviation },
      'email' => ->(u) { u.email },
      'upper case email' => ->(u) { u.email.upcase },
    }.each do |form, login_of|
      context "with the #{form} as login" do
        it 'requires the code' do
          sign_in_with(login: login_of.call(user))

          expect(signed_in_user_id).to be_nil
        end

        it 'requires a valid code' do
          sign_in_with(login: login_of.call(user), otp_attempt: '000000')

          expect(signed_in_user_id).to be_nil
        end
      end
    end

    it 'does not accept a code twice' do
      code = user.current_otp
      sign_in_with(otp_attempt: code)
      delete '/users/sign_out'

      sign_in_with(otp_attempt: code)

      expect(signed_in_user_id).to be_nil
    end

    context 'when the stored secret can no longer be decrypted (OTP key rotation)' do
      before do
        user.update_columns(encrypted_otp_secret: user.encrypted_otp_secret.reverse) # rubocop:disable Rails/SkipsModelValidations
      end

      it 'keeps 2FA after a wrong password' do
        sign_in_with(password: 'wrong-password', otp_attempt: '000000')

        expect(user.reload.otp_required_for_login).to be true
        expect(signed_in_user_id).to be_nil
      end

      it 'discards the secret after the correct password and signs in, to re-enroll' do
        sign_in_with

        expect(user.reload.otp_required_for_login).to be false
        expect(signed_in_user_id).to eq(user.id)
      end
    end

    it 'does not ask for a code after a wrong password' do
      sign_in_with(password: 'wrong-password')

      expect(response.content_type).not_to include('json')
      expect(signed_in_user_id).to be_nil
    end

    it 'leaves the code unused after a wrong password' do
      code = user.current_otp
      sign_in_with(password: 'wrong-password', otp_attempt: code)

      sign_in_with(otp_attempt: code)

      expect(signed_in_user_id).to eq(user.id)
    end

    it 'counts a wrong password with a code once' do
      expect { sign_in_with(password: 'wrong-password', otp_attempt: user.current_otp) }
        .to change { user.reload.failed_attempts }.by(1)
    end

    context 'when the account is locked' do
      before { user.lock_access!(send_instructions: false) }

      it 'answers the correct password like a wrong one' do
        sign_in_with
        correct = [response.status, response.content_type, response.location]

        sign_in_with(password: 'wrong-password')

        expect([response.status, response.content_type, response.location]).to eq(correct)
        expect(correct.second).not_to include('json')
      end

      it 'does not sign in with the correct password and a valid code, nor call the code wrong' do
        sign_in_with(otp_attempt: user.current_otp)

        expect(response.content_type).not_to include('json')
        expect(signed_in_user_id).to be_nil
      end

      it 'leaves the code unused' do
        code = user.current_otp
        sign_in_with(otp_attempt: code)
        user.unlock_access!

        sign_in_with(otp_attempt: code)

        expect(signed_in_user_id).to eq(user.id)
      end
    end

    context 'when the last allowed attempt is a wrong code' do
      before do
        user.update_columns(failed_attempts: Devise.maximum_attempts - 1) # rubocop:disable Rails/SkipsModelValidations
      end

      it 'locks the account and answers like a locked account' do
        sign_in_with(otp_attempt: '000000')

        expect(user.reload.access_locked?).to be true
        expect(response.content_type).not_to include('json')
      end
    end
  end
end
