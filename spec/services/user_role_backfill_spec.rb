# frozen_string_literal: true

require 'rails_helper'

RSpec.describe UserRoleBackfill do
  describe '.from_profile_data!' do
    let(:flagged_user) { create(:person) }
    let(:plain_user) { create(:person) }

    before do
      profile = flagged_user.profile
      profile.update_columns( # rubocop:disable Rails/SkipsModelValidations
        data: (profile.data || {}).merge(
          'is_templates_moderator' => true,
          'molecule_editor' => false,
          'converter_admin' => true,
          'global_text_template_editor' => true,
          'generic_admin' => { 'elements' => true, 'segments' => false, 'datasets' => true },
        ),
      )
    end

    it 'creates roles for truthy flags and scoped roles for the generic_admin hash', :aggregate_failures do
      described_class.from_profile_data!

      expect(flagged_user.has_role?(UserRole::TEMPLATES_MODERATOR)).to be true
      expect(flagged_user.has_role?(UserRole::MOLECULE_EDITOR)).to be false
      expect(flagged_user.has_role?(UserRole::CONVERTER_ADMIN)).to be true
      expect(flagged_user.has_role?(UserRole::GLOBAL_TEXT_TEMPLATE_EDITOR)).to be true
      expect(flagged_user.has_role?(UserRole::GENERIC_ADMIN, scope_type: 'elements')).to be true
      expect(flagged_user.has_role?(UserRole::GENERIC_ADMIN, scope_type: 'segments')).to be false
      expect(flagged_user.has_role?(UserRole::GENERIC_ADMIN, scope_type: 'datasets')).to be true
    end

    it 'creates no roles for users without flags' do
      described_class.from_profile_data!

      expect(plain_user.user_roles).to be_empty
    end

    it 'is idempotent' do
      described_class.from_profile_data!
      expect { described_class.from_profile_data! }
        .not_to(change { UserRole.order(:id).pluck(:id) })
    end

    it 'strips the extracted flags from profile.data but keeps the converter_admin mirror and layout data',
       :aggregate_failures do
      layout_before = flagged_user.profile.data['layout']
      described_class.from_profile_data!

      data = flagged_user.profile.reload.data
      expect(data).not_to have_key('is_templates_moderator')
      expect(data).not_to have_key('molecule_editor')
      expect(data).not_to have_key('generic_admin')
      expect(data).not_to have_key('global_text_template_editor')
      expect(data['converter_admin']).to be true
      expect(data['layout']).to eq(layout_before)
    end

    it 'remains idempotent after an admin revoked a backfilled role' do
      described_class.from_profile_data!
      flagged_user.revoke_role!(UserRole::TEMPLATES_MODERATOR)

      described_class.from_profile_data!

      expect(flagged_user.has_role?(UserRole::TEMPLATES_MODERATOR)).to be false
    end
  end
end
