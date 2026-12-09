# frozen_string_literal: true

module Users
  class SessionsController < Devise::SessionsController
    def new
      @username = params[:login]
      @invalid = params[:invalid]
      super
    end

    # Sign in with login and password, and the one-time code for accounts with
    # two-factor authentication.
    #
    # For such an account, the code is looked at only when the account is not
    # locked and the password is correct: a missing code is then asked for
    # (401 +otp_required+), and a submitted code is checked by the
    # :two_factor_authenticatable strategy, which consumes it (one use) and counts
    # a wrong one as a failed attempt. A locked account or a wrong password gets
    # Devise's answer, the same as without two-factor authentication, and the code
    # is left unused. Everything else goes through Devise.
    def create
      return head(:bad_request) unless params[:user].respond_to?(:key?)

      requested_user = find_requested_user
      return super { |resource| log_sign_in(resource) } unless requested_user&.otp_required_for_login

      fail_without_code(requested_user) unless password_accepted?(requested_user)
      return super { |resource| log_sign_in(resource) } unless two_factor_sign_in?(requested_user)
      return render_otp_required if params[:user][:otp_attempt].blank?

      sign_in_with_code
    end

    private

    # The password is correct and a code was submitted: the strategy checks both.
    # A wrong code asks for the code again; any other failure (the account is now
    # locked, inactive or unconfirmed) gets Devise's failure answer.
    def sign_in_with_code
      self.resource = warden.authenticate(auth_options)
      unless resource
        return render_otp_required if %i[invalid last_attempt].include?(warden.message)

        throw(:warden, auth_options)
      end

      set_flash_message!(:notice, :signed_in)
      sign_in(resource_name, resource)
      log_sign_in(resource)
      respond_with resource, location: after_sign_in_path_for(resource)
    end

    # Fails the sign in of a locked account or a wrong password as the strategy
    # would (counts the attempt, locks after too many, same message), but without
    # running it: the strategy checks and consumes the code before the password.
    def fail_without_code(user)
      user.valid_for_authentication? { false }
      throw(:warden, auth_options.merge(message: user.unauthenticated_message))
    end

    # @return [Boolean] true when the account is not locked and the submitted
    #   password is correct. Neither the lock nor the failed attempts change here.
    def password_accepted?(user)
      !user.access_locked? && user.valid_password?(params[:user][:password].to_s)
    end

    # @return [Boolean] true when the account still uses 2FA. An undecryptable 2FA
    #   secret (after an OTP key rotation) is discarded here, only once the password
    #   is verified, so the user can sign in and re-enroll.
    def two_factor_sign_in?(user)
      user.discard_undecryptable_otp_secret!
      user.otp_required_for_login
    end

    # The same lookup as the sign in strategy (User.find_for_authentication).
    def find_requested_user
      login = params[:user][:login].to_s
      return if login.blank?

      User.find_for_authentication(login: login)
    end

    def log_sign_in(resource)
      Rails.logger.info("Login success: #{resource.id}")
    end

    def render_otp_required(error: nil)
      response = { otp_required: true, otp_wrong: params[:user][:otp_attempt].present? }
      response[:error] = error if error
      render json: response, status: :unauthorized
    end
  end
end
