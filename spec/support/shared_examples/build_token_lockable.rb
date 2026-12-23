# frozen_string_literal: true

# Expects `user` (persisted, password 'testtest') and `excute` (calls described_class.execute!(params))
# where params are built from `username` and `password`.
RSpec.shared_examples 'a lockable token builder' do
  context 'when the password is wrong' do
    let(:password) { 'wrong-password' }

    it 'returns nil' do
      expect(excute).to be_nil
    end

    it 'increments failed_attempts' do
      expect { excute }.to change { user.reload.failed_attempts }.by(1)
    end

    it 'locks the account after Devise.maximum_attempts failures' do
      Devise.maximum_attempts.times { described_class.execute!(params) }

      expect(user.reload.access_locked?).to be true
    end
  end

  context 'when the password is correct' do
    it 'does not increment failed_attempts' do
      expect { excute }.not_to(change { user.reload.failed_attempts })
    end

    it 'resets earlier failed attempts' do
      user.update_columns(failed_attempts: Devise.maximum_attempts - 1) # rubocop:disable Rails/SkipsModelValidations

      expect { excute }.to change { user.reload.failed_attempts }.to(0)
    end
  end

  context 'when the account is locked' do
    before { user.lock_access!(send_instructions: false) }

    it 'returns nil even with the correct password' do
      expect(excute).to be_nil
    end
  end

  context 'when the user is not found' do
    let(:username) { 'unknown-user' }

    it 'returns nil' do
      expect(excute).to be_nil
    end
  end
end

# Expects the same `user`, `username`, `password`, `params` and `excute` as
# 'a lockable token builder'.
RSpec.shared_examples 'a token builder with sign in checks' do
  it 'issues a login token' do
    claims = JsonWebToken.decode(excute, purpose: :login)

    expect(claims[:user_id]).to eq(user.id)
  end

  it 'expires after the default lifetime' do
    freeze_time do
      expect(JsonWebToken.decode(excute, purpose: :login)[:exp]).to eq(JsonWebToken.ttl.from_now.to_i)
    end
  end

  context 'when the login is the email in another case' do
    let(:username) { user.email.upcase }

    it 'finds the account like signing in does' do
      expect(excute).to be_present
    end
  end

  context 'when the account is deactivated' do
    before { user.update_columns(account_active: false) } # rubocop:disable Rails/SkipsModelValidations

    it 'returns nil' do
      expect(excute).to be_nil
    end
  end

  context 'when the account uses two-factor authentication' do
    before { user.update!(otp_secret: User.generate_otp_secret, otp_required_for_login: true) }

    it 'refuses a token for the correct password' do
      expect { excute }.to raise_error(Usecases::Authentication::BuildToken::TwoFactorRequired)
    end

    context 'with a wrong password' do
      let(:password) { 'wrong-password' }

      it 'answers like any wrong password' do
        expect(excute).to be_nil
      end
    end
  end

  context 'when the password is blank' do
    let(:password) { '' }

    it 'returns nil' do
      expect(excute).to be_nil
    end
  end
end
