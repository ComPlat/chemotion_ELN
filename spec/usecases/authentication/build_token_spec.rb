# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Usecases::Authentication::BuildToken do
  describe '.execute!' do
    subject(:excute) { described_class.execute!(params) }

    let(:user) { create(:person) }
    let(:username) { user.name_abbreviation }
    let(:password) { 'testtest' }
    let(:params) { { username: username, password: password } }

    it 'returns a token' do
      allow(JsonWebToken).to receive(:encode).and_return('my-token')
      expect(excute).to eq('my-token')
    end

    it_behaves_like 'a lockable token builder'

    it 'expires after JWT_TTL_HOURS (default 336 h = 2 weeks)' do
      payload = JsonWebToken.decode(excute, purpose: :login)
      expect(payload[:exp]).to be_within(60).of(336.hours.from_now.to_i)
    end

    context 'with JWT_TTL_HOURS set' do
      before do
        allow(ENV).to receive(:[]).and_call_original
        allow(ENV).to receive(:[]).with('JWT_TTL_HOURS').and_return('1')
      end

      it 'expires after the configured TTL' do
        payload = JsonWebToken.decode(excute, purpose: :login)
        expect(payload[:exp]).to be_within(60).of(1.hour.from_now.to_i)
      end
    end
  end

  describe '.by_user' do
    let(:user) { create(:person) }

    it 'returns a token without checking a password' do
      allow(JsonWebToken).to receive(:encode).and_return('my-token')
      expect(described_class.by_user(user)).to eq('my-token')
    end

    it 'returns nil without a user' do
      expect(described_class.by_user(nil)).to be_nil
    end
  end
end
