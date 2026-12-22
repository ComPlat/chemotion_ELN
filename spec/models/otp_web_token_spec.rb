# frozen_string_literal: true

require 'rails_helper'

RSpec.describe OtpWebToken do
  let(:user) { build_stubbed(:person) }

  def claims_of(link)
    JWT.decode(Rack::Utils.parse_query(URI(link).query)['jwt'], nil, false).first
  end

  it 'issues an enable link for the enable action' do
    link = described_class.enable_link(user)

    expect(link).to include('/users/two_factor_auth/request_enable?jwt=')
    expect(claims_of(link)).to include('user_id' => user.id, 'action' => OtpWebToken::ENABLE)
  end

  it 'issues a disable link for the disable action' do
    link = described_class.disable_link(user)

    expect(link).to include('/users/two_factor_auth/request_disable?jwt=')
    expect(claims_of(link)).to include('user_id' => user.id, 'action' => OtpWebToken::DISABLE)
  end

  it 'expires after 30 minutes' do
    freeze_time do
      expect(claims_of(described_class.enable_link(user))['exp']).to eq(30.minutes.from_now.to_i)
    end
  end

  it 'rejects an unknown action' do
    expect { described_class.encode(user, 'anything') }.to raise_error(ArgumentError)
  end
end
