# frozen_string_literal: true

module Users
  # Devise's password reset. After the reset, only an active, unlocked account without
  # two-factor authentication is signed in; the others continue at the sign in page.
  class PasswordsController < Devise::PasswordsController
    def update
      self.resource = resource_class.reset_password_by_token(resource_params)
      yield resource if block_given?
      return reset_failed if resource.errors.any?

      resource.unlock_access! if unlockable?(resource)
      sign_in_after_reset
      respond_with resource, location: after_resetting_password_path_for(resource)
    end

    protected

    def after_resetting_password_path_for(resource)
      sign_in_after_reset?(resource) ? after_sign_in_path_for(resource) : new_session_path(resource_name)
    end

    private

    def sign_in_after_reset
      return set_flash_message!(:notice, :updated_not_active) unless sign_in_after_reset?(resource)

      set_flash_message!(:notice, :updated)
      resource.after_database_authentication
      sign_in(resource_name, resource)
    end

    def sign_in_after_reset?(resource)
      resource_class.sign_in_after_reset_password &&
        !resource.otp_required_for_login &&
        resource.active_for_authentication? &&
        !resource.access_locked?
    end

    def reset_failed
      set_minimum_password_length
      respond_with resource
    end
  end
end
