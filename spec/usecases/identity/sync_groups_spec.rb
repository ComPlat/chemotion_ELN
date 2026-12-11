# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Usecases::Identity::SyncGroups do
  let(:user) { create(:person) }
  let!(:legacy_group) { create(:group, first_name: 'Complat Lab', last_name: 'uni') }

  def configure_rules(rules)
    TenantConfigItem.find_or_initialize_by(key: 'identity.group_rules').update!(value: rules)
  end

  def sync(attributes, for_user: user)
    described_class.execute!(user: for_user, attributes: attributes)
  end

  describe 'built-in default rule (no tenant rules configured)' do
    it 'maps the legacy entitlement format unchanged' do
      sync({ 'entitlements' => ['urn:x:group:uni:Complat Lab#idp'] })
      expect(user.reload.groups).to include(legacy_group)
    end

    it 'ignores non-matching entitlements' do
      sync({ 'entitlements' => ['urn:mace:something-else'] })
      expect(user.reload.groups).to be_empty
    end
  end

  describe 'tenant-configured rules' do
    let!(:staff_group) { create(:group, name_abbreviation: 'STF') }

    it 'assigns a static target group by name_abbreviation on match' do
      configure_rules([{ 'source' => 'affiliation', 'match' => '\\Astaff@kit\\.edu\\z',
                         'group' => { 'name_abbreviation' => 'STF' } }])
      sync({ 'affiliation' => ['staff@kit.edu'] })
      expect(user.reload.groups).to contain_exactly(staff_group)
    end

    it 'reads isMemberOf as a source' do
      configure_rules([{ 'source' => 'isMemberOf', 'match' => 'cn=chemists',
                         'group' => { 'name_abbreviation' => 'STF' } }])
      sync({ 'isMemberOf' => ['cn=chemists,ou=groups,dc=kit'] })
      expect(user.reload.groups).to contain_exactly(staff_group)
    end

    it 'REPLACES the built-in default rule (tenant takes control)' do
      configure_rules([{ 'source' => 'affiliation', 'match' => 'staff',
                         'group' => { 'name_abbreviation' => 'STF' } }])
      sync({ 'entitlements' => ['urn:x:group:uni:Complat Lab#idp'] })
      expect(user.reload.groups).to be_empty
    end

    it 'supports the legacy dynamic capture format without a static target' do
      configure_rules([{ 'source' => 'entitlements', 'match' => '(group:[^#]+)' }])
      sync({ 'entitlements' => ['urn:x:group:uni:Complat Lab#idp'] })
      expect(user.reload.groups).to include(legacy_group)
    end

    it 'skips malformed rules and bad regexes without failing the login' do
      configure_rules([{ 'match' => 'no-source' },
                       { 'source' => 'affiliation', 'match' => '([unclosed' },
                       { 'source' => 'affiliation', 'match' => 'staff', 'group' => { 'name_abbreviation' => 'STF' } }])
      expect { sync({ 'affiliation' => ['staff@kit.edu'] }) }.not_to raise_error
      expect(user.reload.groups).to contain_exactly(staff_group)
    end

    context 'with rules from the operator (ENV IDENTITY__GROUP_RULES, a JSON string)' do
      def operator_rules(json)
        allow(ENV).to receive(:fetch).and_call_original
        allow(ENV).to receive(:fetch).with('IDENTITY__GROUP_RULES', nil).and_return(json)
      end

      it 'parses them' do
        operator_rules('[{"source":"affiliation","match":"staff","group":{"name_abbreviation":"STF"}}]')
        sync({ 'affiliation' => ['staff@kit.edu'] })
        expect(user.reload.groups).to contain_exactly(staff_group)
      end

      it 'falls back to the default rule when they are not a JSON array' do
        operator_rules('{"source":"affiliation"}')
        sync({ 'entitlements' => ['urn:x:group:uni:Complat Lab#idp'] })
        expect(user.reload.groups).to contain_exactly(legacy_group)
      end
    end
  end

  describe 'guards and semantics' do
    it 'is additive-only: unmatched existing memberships stay' do
      other = create(:group, first_name: 'Other', last_name: 'uni')
      user.groups << other
      sync({ 'entitlements' => ['urn:x:group:uni:Complat Lab#idp'] })
      expect(user.reload.groups).to contain_exactly(other, legacy_group)
    end

    it 'is idempotent per membership and audits each NEW assignment once' do
      expect do
        sync({ 'entitlements' => ['urn:x:group:uni:Complat Lab#idp'] })
        sync({ 'entitlements' => ['urn:x:group:uni:Complat Lab#idp'] })
      end.to change { AuditEvent.where(action: 'identity.group_assigned').count }.by(1)
      expect(user.reload.groups.size).to eq(1)
    end
  end
end
