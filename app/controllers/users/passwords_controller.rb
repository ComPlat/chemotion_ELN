# frozen_string_literal: true

module Users
  class PasswordsController < Devise::PasswordsController
    include Users::SessionSwitch

    # The frontend talks JSON only. Reject other formats before any mail is sent
    # or any password is changed.
    prepend_before_action :ensure_json_request, only: %i[create update]

    # POST /resource/password
    def create
      self.resource = resource_class.send_reset_password_instructions(resource_params)

      if successfully_sent?(resource)
        message = warden_message(
          :send_instructions,
          'You will receive an email with instructions on how to reset your password in a few minutes.',
        )

        render json: { message: message }, status: :ok
      else
        render json: { message: resource.errors.messages }, status: :bad_request
      end
    end

    # PUT /resource/password

    # rubocop:disable Metrics/AbcSize
    def update
      self.resource = resource_class.reset_password_by_token(resource_params)

      if resource.errors.empty?
        resource.unlock_access! if unlockable?(resource)
        message_key = :updated_not_active
        token = nil

        if sign_in_after_reset?(resource)
          message_key = :updated
          resource.after_database_authentication
          reset_session_for(resource)
          sign_in(resource_name, resource)
          token = Usecases::Authentication::BuildToken.by_user(resource)
        end

        default_message =
          if message_key == :updated
            'Your password has been changed successfully. You are now signed in.'
          else
            'Your password has been changed successfully.'
          end

        render json: {
          message: warden_message(message_key, default_message),
          token: token,
          role: resource.type,
        }, status: :ok
      else
        render json: { message: resource.errors.messages }, status: :bad_request
      end
    end
    # rubocop:enable Metrics/AbcSize

    protected

    def sign_in_after_reset_password?
      resource_class.sign_in_after_reset_password
    end

    # A user with two-factor sign in signs in afterwards with the one-time code;
    # the reset itself neither signs in nor issues a token.
    # An account that cannot sign in (locked, inactive, unconfirmed) only gets the new
    # password, as does a user who may not sign in with a password at all
    # (devise.db_login_enabled off).
    def sign_in_after_reset?(user)
      sign_in_after_reset_password? && !user.otp_required_for_login &&
        user.active_for_authentication? && user.password_login_allowed?
    end

    def warden_message(key, default)
      I18n.t(
        warden.message || key,
        scope: 'devise.passwords',
        resource_name: resource_name,
        default: default,
      )
    end
  end
end
