# frozen_string_literal: true

class UserRoleBackfill
  # Legacy boolean profile.data flag -> role name
  FLAG_ROLE_MAP = {
    'is_templates_moderator' => UserRole::TEMPLATES_MODERATOR,
    'molecule_editor' => UserRole::MOLECULE_EDITOR,
    'converter_admin' => UserRole::CONVERTER_ADMIN,
    'global_text_template_editor' => UserRole::GLOBAL_TEXT_TEMPLATE_EDITOR,
  }.freeze

  class << self
    # Idempotent. 'converter_admin' stays in profile.data as a mirror: labimotion's ConverterAPI
    # reads it directly (labimotion 2.3.0 converter_api.rb:14).
    def from_profile_data!
      Profile.includes(:user).find_each do |profile|
        extract_profile!(profile) if profile.user.present?
      end
    end

    private

    def extract_profile!(profile)
      user = profile.user
      data = profile.data || {}
      FLAG_ROLE_MAP.each do |flag, role_name|
        user.grant_role!(role_name) if data[flag] == true
      end
      extract_generic_admin!(user, data['generic_admin'])

      extracted_keys = FLAG_ROLE_MAP.keys - [UserRole::CONVERTER_ADMIN] + ['generic_admin']
      return unless extracted_keys.any? { |key| data.key?(key) }

      profile.update_columns(data: data.except(*extracted_keys)) # rubocop:disable Rails/SkipsModelValidations
    end

    def extract_generic_admin!(user, generic)
      return unless generic.is_a?(Hash)

      UserRole::GENERIC_ADMIN_SCOPES.each do |scope|
        user.grant_role!(UserRole::GENERIC_ADMIN, scope_type: scope) if generic[scope] == true
      end
    end
  end
end
