# frozen_string_literal: true

require 'rails_helper'

RSpec.describe User, '.from_omniauth' do
  let(:params) do
    {
      email: 'member@home.edu',
      uid: 'uid-123',
      provider: 'shibboleth',
      first_name: 'Mia',
      last_name: 'Member',
      groups: [],
    }
  end

  describe 'entitlement group auto-assignment' do
    before { create(:group, first_name: 'Complat Lab', last_name: 'uni') }

    it 'ignores a legacy groups param (mapping lives in SyncGroups now)' do
      user = create(:person, email: 'member@home.edu')
      described_class.from_omniauth(params.merge(groups: ['group:uni:Complat Lab']))
      expect(user.reload.groups).to be_empty
    end
  end
end
