# frozen_string_literal: true

# The schema annotation is generated; its index lines may run long.
# rubocop:disable Layout/LineLength
# == Schema Information
#
# Table name: user_roles
#
#  id         :bigint           not null, primary key
#  granted_by :bigint
#  name       :string           not null
#  scope_type :string
#  created_at :datetime         not null
#  updated_at :datetime         not null
#  scope_id   :bigint
#  user_id    :bigint           not null
#
# Indexes
#
#  index_user_roles_on_granted_by           (granted_by)
#  index_user_roles_on_user_id              (user_id)
#  index_user_roles_type_scoped_uniqueness  (user_id,name,scope_type) UNIQUE WHERE ((scope_type IS NOT NULL) AND (scope_id IS NULL))
#  index_user_roles_uniqueness              (user_id,name,scope_type,scope_id) UNIQUE
#  index_user_roles_unscoped_uniqueness     (user_id,name) UNIQUE WHERE ((scope_type IS NULL) AND (scope_id IS NULL))
#
# Foreign Keys
#
#  fk_rails_...  (granted_by => users.id) ON DELETE => nullify
#  fk_rails_...  (user_id => users.id)
#
# rubocop:enable Layout/LineLength
require 'rails_helper'

RSpec.describe UserRole do
  let(:user) { create(:person) }

  describe 'validations' do
    it 'accepts an unscoped operator-defined role' do
      role = described_class.new(user: user, name: UserRole::TEMPLATES_MODERATOR)
      expect(role).to be_valid
    end

    it 'rejects a role name outside the operator-defined set' do
      role = described_class.new(user: user, name: 'made_up_role')
      expect(role).not_to be_valid
      expect(role.errors[:name]).to be_present
    end

    it 'rejects a scope on a tenant-wide role' do
      role = described_class.new(user: user, name: UserRole::MOLECULE_EDITOR, scope_type: 'elements')
      expect(role).not_to be_valid
      expect(role.errors[:scope_type]).to be_present
    end

    it 'requires a known scope_type for generic_admin' do
      expect(described_class.new(user: user, name: UserRole::GENERIC_ADMIN)).not_to be_valid
      expect(described_class.new(user: user, name: UserRole::GENERIC_ADMIN, scope_type: 'bogus')).not_to be_valid
      expect(described_class.new(user: user, name: UserRole::GENERIC_ADMIN, scope_type: 'elements')).to be_valid
    end

    it 'rejects a duplicate grant (same user, name, scope)' do
      described_class.create!(user: user, name: UserRole::CONVERTER_ADMIN)
      dup = described_class.new(user: user, name: UserRole::CONVERTER_ADMIN)
      expect(dup).not_to be_valid
      expect(dup.errors[:name]).to be_present
    end

    it 'allows the same role name with different scopes' do
      described_class.create!(user: user, name: UserRole::GENERIC_ADMIN, scope_type: 'elements')
      other = described_class.new(user: user, name: UserRole::GENERIC_ADMIN, scope_type: 'segments')
      expect(other).to be_valid
    end
  end

  describe 'group_admin' do
    it 'is not a role' do
      role = described_class.new(user: user, name: 'group_admin', scope_type: 'group', scope_id: create(:group).id)
      expect(role).not_to be_valid
    end
  end

  describe 'granted_by' do
    let(:granter) { create(:admin) }

    it 'is indexed' do
      expect(ActiveRecord::Base.connection.index_exists?(:user_roles, :granted_by)).to be true
    end

    it 'becomes nil when the granting user row is deleted' do
      role = user.grant_role!(UserRole::MOLECULE_EDITOR, granted_by: granter.id)
      User.where(id: granter.id).delete_all

      expect(role.reload.granted_by).to be_nil
    end
  end

  describe 'audit events' do
    let(:admin) { create(:person) }

    it 'records role.granted with the target user as subject' do
      expect { user.grant_role!(UserRole::MOLECULE_EDITOR, granted_by: admin.id) }
        .to change { AuditEvent.where(action: 'role.granted').count }.by(1)

      event = AuditEvent.order(:id).last
      expect(event).to have_attributes(actor_id: admin.id, subject_type: user.class.name, subject_id: user.id)
      expect(event.metadata).to include('role' => UserRole::MOLECULE_EDITOR, 'by' => admin.id)
    end

    it 'records role.revoked with role and scope in the metadata' do
      user.grant_role!(UserRole::GENERIC_ADMIN, scope_type: 'elements')

      expect { user.revoke_role!(UserRole::GENERIC_ADMIN, scope_type: 'elements', revoked_by: admin.id) }
        .to change { AuditEvent.where(action: 'role.revoked').count }.by(1)

      event = AuditEvent.order(:id).last
      expect(event).to have_attributes(actor_id: admin.id, subject_id: user.id)
      expect(event.metadata).to include('role' => UserRole::GENERIC_ADMIN, 'scope_type' => 'elements')
    end
  end

  describe 'paranoia' do
    it 'is deliberately not paranoid: revoked means deleted' do
      expect(described_class.new).not_to respond_to(:deleted_at)
    end
  end

  describe 'converter_admin compatibility mirror' do
    it 'mirrors a converter_admin grant into profile.data for the labimotion direct read' do
      user.grant_role!(UserRole::CONVERTER_ADMIN)
      expect(user.profile.reload.data['converter_admin']).to be true
    end

    it 'clears the mirror on revoke' do
      user.grant_role!(UserRole::CONVERTER_ADMIN)
      user.revoke_role!(UserRole::CONVERTER_ADMIN)
      expect(user.profile.reload.data['converter_admin']).to be false
    end

    it 'does not touch profile.data for other roles' do
      expect { user.grant_role!(UserRole::MOLECULE_EDITOR) }
        .not_to(change { user.profile.reload.data })
    end
  end
end
