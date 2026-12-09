# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Usecases::Authentication::LoginToken do
  describe '.user_for' do
    let(:user) { create(:person) }
    let(:token) { Usecases::Authentication::BuildToken.by_user(user) }

    it 'returns the user of a current token' do
      expect(described_class.user_for(token)).to eq(user)
    end

    it 'returns nil once the tokens of the user have been invalidated' do
      token
      user.invalidate_login_tokens!

      expect(described_class.user_for(token)).to be_nil
    end

    it 'returns nil once the API tokens of the user have been invalidated' do
      token
      user.invalidate_login_tokens!(:api)

      expect(described_class.user_for(token)).to be_nil
    end

    it 'returns nil for a token without a version' do
      unversioned = JsonWebToken.encode({ user_id: user.id, kind: 'api' }, 1.day.from_now, purpose: :login)

      expect(described_class.user_for(unversioned)).to be_nil
    end

    it 'returns nil for a token issued before versions existed' do
      legacy = JsonWebToken.encode({ user_id: user.id }, 1.day.from_now, purpose: :login)

      expect(described_class.user_for(legacy)).to be_nil
    end

    it 'returns nil for a browser kind token, which this version does not issue' do
      browser = JsonWebToken.encode({ user_id: user.id, kind: 'browser', ver: 0 }, 1.day.from_now, purpose: :login)

      expect(described_class.user_for(browser)).to be_nil
    end

    it 'returns nil for a deactivated user' do
      token
      user.update_columns(account_active: false) # rubocop:disable Rails/SkipsModelValidations

      expect(described_class.user_for(token)).to be_nil
    end

    it 'returns the user while the account is locked after failed sign in attempts' do
      token
      user.update_columns(locked_at: Time.current) # rubocop:disable Rails/SkipsModelValidations

      expect(described_class.user_for(token)).to eq(user)
    end

    it 'returns nil for an unconfirmed user once the confirmation period is over' do
      token
      allow(user.class).to receive(:allow_unconfirmed_access_for).and_return(1.day)
      # rubocop:disable Rails/SkipsModelValidations
      user.update_columns(confirmed_at: nil, confirmation_sent_at: 1.year.ago)
      # rubocop:enable Rails/SkipsModelValidations

      expect(described_class.user_for(token)).to be_nil
    end

    it 'returns nil for an unknown user' do
      ghost = JsonWebToken.encode({ user_id: -1, kind: 'api', ver: 0 }, 1.day.from_now, purpose: :login)

      expect(described_class.user_for(ghost)).to be_nil
    end

    it 'raises on a token issued for another purpose' do
      editor_token = JsonWebToken.encode({ user_id: user.id, ver: 0 }, 1.day.from_now, purpose: :editor)

      expect { described_class.user_for(editor_token) }.to raise_error(Errors::WrongTokenPurpose)
    end

    it 'returns nil for a token without a known kind' do
      kindless = JsonWebToken.encode({ user_id: user.id, ver: 0 }, 1.day.from_now, purpose: :login)

      expect(described_class.user_for(kindless)).to be_nil
    end
  end
end
