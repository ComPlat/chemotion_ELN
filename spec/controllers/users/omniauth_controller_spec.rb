# frozen_string_literal: true

require 'rails_helper'

describe Users::OmniauthController do
  def idp_attributes_for(provider:, raw_info: {}, headers: {})
    auth = OmniAuth::AuthHash.new(provider: provider, uid: 'uid-1', extra: { raw_info: raw_info })
    request.env['omniauth.auth'] = auth
    headers.each { |name, value| request.env[name] = value }
    controller.send(:idp_attributes)
  end

  describe '#idp_attributes' do
    let(:header) { { 'HTTP_ENTITLEMENT' => 'group:uni:Complat Lab' } }

    it 'ignores entitlement headers for providers other than shibboleth' do
      %w[github orcid openid_connect].each do |provider|
        expect(idp_attributes_for(provider: provider, headers: header)['entitlements']).to eq([]), provider
      end
    end

    it 'reads entitlement headers for shibboleth when raw_info has none' do
      expect(idp_attributes_for(provider: 'shibboleth', headers: header)['entitlements'])
        .to eq(['group:uni:Complat Lab'])
    end

    it 'prefers raw_info over headers' do
      attributes = idp_attributes_for(provider: 'shibboleth',
                                      raw_info: { 'entitlements' => ['group:uni:Other'] },
                                      headers: header)
      expect(attributes['entitlements']).to eq(['group:uni:Other'])
    end

    it 'takes raw_info entitlements for any provider' do
      attributes = idp_attributes_for(provider: 'github', raw_info: { 'entitlements' => ['group:uni:Other'] })
      expect(attributes['entitlements']).to eq(['group:uni:Other'])
    end
  end
end
