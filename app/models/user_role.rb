# frozen_string_literal: true

# A role grant, optionally scoped by (scope_type, scope_id). Deliberately NOT paranoid: revoking deletes the
# row; granted_by, the timestamps and the role.granted / role.revoked audit events carry the trail.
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
class UserRole < ApplicationRecord
  include Auditable

  TEMPLATES_MODERATOR = 'templates_moderator'
  MOLECULE_EDITOR = 'molecule_editor'
  CONVERTER_ADMIN = 'converter_admin'
  GLOBAL_TEXT_TEMPLATE_EDITOR = 'global_text_template_editor'
  GENERIC_ADMIN = 'generic_admin'

  # Operator-defined grantable set: role names cannot be invented
  # ad hoc by a (tenant) admin — extend this list deliberately.
  NAMES = [
    TEMPLATES_MODERATOR,
    MOLECULE_EDITOR,
    CONVERTER_ADMIN,
    GLOBAL_TEXT_TEMPLATE_EDITOR,
    GENERIC_ADMIN,
  ].freeze

  # Must match the legacy profile.data keys: the client and labimotion's authenticate_admin! rely on these strings.
  GENERIC_ADMIN_SCOPES = %w[elements segments datasets].freeze

  belongs_to :user
  belongs_to :granter, class_name: 'User', foreign_key: :granted_by, optional: true, inverse_of: false

  # Set by User#revoke_role! so the destroy audit line can record the actor.
  attr_accessor :revoked_by

  validates :name, presence: true,
                   inclusion: { in: NAMES },
                   uniqueness: { scope: %i[user_id scope_type scope_id] }
  validate :scope_matches_role

  after_create :audit_grant, :sync_converter_admin_mirror
  after_destroy :audit_revoke, :sync_converter_admin_mirror

  private

  def scope_matches_role
    case name
    when GENERIC_ADMIN then validate_generic_admin_scope
    else validate_tenant_wide_scope
    end
  end

  def validate_generic_admin_scope
    return if GENERIC_ADMIN_SCOPES.include?(scope_type)

    errors.add(:scope_type, "must be one of #{GENERIC_ADMIN_SCOPES.join(', ')}")
  end

  def validate_tenant_wide_scope
    return if scope_type.blank? && scope_id.blank?

    errors.add(:scope_type, "#{name} is a tenant-wide role and cannot be scoped")
  end

  def audit_grant
    audit!('role.granted',
           actor: granted_by, subject: user,
           meta: { role: name, scope_type: scope_type, scope_id: scope_id, by: granted_by })
  end

  def audit_revoke
    audit!('role.revoked',
           actor: revoked_by, subject: user,
           meta: { role: name, scope_type: scope_type, scope_id: scope_id, by: revoked_by })
  end

  # TEMPORARY: labimotion's ConverterAPI reads profile.data['converter_admin'] directly, so the role is
  # mirrored there until labimotion uses the role API.
  def sync_converter_admin_mirror
    return unless name == CONVERTER_ADMIN

    profile = user&.profile
    return if profile.nil?

    granted = self.class.exists?(user_id: user_id, name: CONVERTER_ADMIN)
    profile.update_columns(data: (profile.data || {}).merge(CONVERTER_ADMIN => granted)) # rubocop:disable Rails/SkipsModelValidations
  end
end
