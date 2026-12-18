# frozen_string_literal: true

module Users
  class SessionsController < Devise::SessionsController
    include Users::SessionSwitch

    def new
      @username = params[:login]
      @invalid = params[:invalid]
      super
    end

    def create
      password = params[:user][:password]
      requested_user = find_requested_user
      # devise.db_login_enabled: refused before Devise checks the password (no hint whether it was right),
      # so the refused attempt does not count towards the account lock
      return refuse_password_login if password_login_refused?(requested_user)

      # Only short-circuits here when no OTP code has been submitted yet -
      # must NOT validate one if it's present. validate_and_consume_otp! is a
      # one-time check (replay protection); validating a code here would
      # consume it, so the real check inside the :two_factor_authenticatable
      # strategy below would always find it already used and fail, even when
      # the code was correct.
      return render_otp_required if otp_required_for_user?(requested_user) &&
                                    requested_user.valid_password?(password)

      respond_to do |format|
        format.json { render_sign_in_result(requested_user) }
      end
    end

    def destroy
      Devise.sign_out_all_scopes ? sign_out : sign_out(resource_name)
      head :no_content
    end

    private

    # The submitted credentials are checked even when this browser has a session
    # (warden.authenticate would answer with the session's user). The strategy counts
    # failed attempts and locks the account after too many of them.
    def render_sign_in_result(requested_user)
      strategy = authenticate_submitted_credentials
      self.resource = strategy.user if strategy&.successful?
      # by_user instead of execute!: the strategy above has already checked
      # password and OTP (and counted a failed attempt); execute! would
      # check the password again and count every failure twice.
      token = Usecases::Authentication::BuildToken.by_user(resource)

      if resource.present? && !resource.active_for_authentication?
        # an account that cannot sign in leaves the session of this browser alone
        audit_failed_login
        render json: { message: sign_in_error_message(resource.inactive_message) }, status: :bad_request
      elsif resource.present? && token.present?
        render_signed_in(token)
      else
        render_failed_sign_in(requested_user, strategy)
      end
    end

    def render_signed_in(token)
      # another user signed in on this browser is signed out and the session reset,
      # now that the new credentials are valid
      reset_session_for(resource)
      # event: :authentication, as warden.authenticate would set it: it runs Devise's
      # after_authentication hooks, such as the CSRF token reset and the reset of
      # failed attempts; force: also when this user is already signed in here
      sign_in(resource_name, resource, event: :authentication, force: true)

      # custom chemotion code
      headers['Authorization'] = "Bearer #{token}"

      render json: { token: token, role: resource.type }, status: :ok
    end

    def render_failed_sign_in(requested_user, strategy)
      audit_failed_login
      # With an otp_attempt present (otherwise create would have answered already) that the
      # strategy rejected: the same otp_required prompt again; otp_wrong picks up from
      # otp_attempt being present.
      return render_otp_required if requested_user&.otp_required_for_login

      render json: { message: sign_in_error_message(credentials_error(strategy&.message)) }, status: :bad_request
    end

    # Only checks whether an OTP-enabled user hasn't submitted a code yet.
    # Does NOT validate a submitted code - see the comment in create above.
    def otp_required_for_user?(user)
      user&.otp_required_for_login && params[:user][:otp_attempt].blank?
    end

    # warden.authenticate (without !) does not throw, so Warden's failure app and its
    # before_failure audit hook (config/initializers/audit_warden.rb) never see this failure.
    def audit_failed_login
      AuditEvent.record_failed_login(params.dig(:user, :login))
    end

    def refuse_password_login
      audit_failed_login
      render json: { message: sign_in_error_message(:password_login_disabled) }, status: :bad_request
    end

    # same message for admins, so it does not reveal which logins are admins
    def credentials_error(message)
      return message unless message.nil? || %i[invalid not_found_in_database].include?(message)

      AppConfig.get('devise.db_login_enabled') ? message : :password_login_disabled
    end

    # The same lookup as Devise's own (User.find_first_by_auth_conditions): the email in any case.
    def find_requested_user
      User.find_first_by_auth_conditions(login: params[:user][:login])
    end

    # A known user who may not sign in with a password is refused, and so is an unknown login while password
    # login is off: the same answer for both, so it does not tell which logins exist. With password login on,
    # an unknown login goes on to Devise and gets its usual answer.
    def password_login_refused?(user)
      return !user.password_login_allowed? if user

      !AppConfig.get('devise.db_login_enabled')
    end

    def render_otp_required(error: nil)
      response = { otp_required: true, otp_wrong: params[:user][:otp_attempt].present? }
      response[:error] = error if error
      render json: response, status: :unauthorized
    end

    # Runs the two-factor sign in strategy on the submitted credentials, without warden's
    # shortcut that answers with the user of an existing session.
    #
    # @return [Warden::Strategies::Base] the strategy after its run, with #user and #message
    # @return [nil] when the request carries no credentials the strategy can check
    def authenticate_submitted_credentials
      strategy = Warden::Strategies[:two_factor_authenticatable].new(request.env, resource_name)
      return unless strategy.valid?

      strategy._run!
    end

    def sign_in_error_message(message = warden.message)
      auth_keys = resource_class.authentication_keys
      auth_keys = auth_keys.keys if auth_keys.respond_to?(:keys)
      authentication_keys = auth_keys.map { |key| resource_class.human_attribute_name(key) }
                                     .join(I18n.t(:'support.array.words_connector'))

      I18n.t(
        message || :unauthenticated,
        scope: 'devise.failure',
        resource_name: resource_name,
        authentication_keys: authentication_keys,
        default: 'Username or password incorrect.',
      )
    end
  end
end
