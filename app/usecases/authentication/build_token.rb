# frozen_string_literal: true

module Usecases
  module Authentication
    # Exchanges a login and password for an API login token.
    #
    # Shared by POST /api/v1/public/token, POST /api/v1/authentication/token and
    # the GraphQL sign in, so that they apply the same checks as signing in:
    # the same login lookup, failed attempts counted towards the lock, and only
    # active, unlocked accounts. Accounts with two-factor authentication use
    # API tokens (chemtoken_) instead.
    class BuildToken
      # The password was correct, but the account uses two-factor authentication.
      class TwoFactorRequired < StandardError
        def initialize(message = 'Two-factor authentication is enabled for this account: use an API token')
          super
        end
      end

      # @param params [Hash] +:username+ (name abbreviation or email) and +:password+
      # @param exp [Time, nil] token expiry, defaults to {JsonWebToken.ttl} from now
      # @return [String] the login token
      # @return [nil] for an unknown login, a wrong password, a locked or inactive account
      # @raise [TwoFactorRequired] for a correct password of an account with 2FA
      def self.execute!(params, exp: nil)
        user = authenticate(params[:username].to_s, params[:password].to_s)
        return if user.nil?
        raise TwoFactorRequired if user.otp_required_for_login

        # as after signing in: earlier failed attempts no longer count towards the lock
        user.reset_failed_attempts!
        by_user(user, exp: exp)
      end

      # @param user [User, nil]
      # @param exp [Time, nil] token expiry, defaults to {JsonWebToken.ttl} from now
      # @return [String, nil] a login token for +user+
      def self.by_user(user, exp: nil)
        return if user.blank?

        payload = {
          first_name: user.first_name,
          user_id: user.id,
          kind: 'api',
          ver: user.token_version(:api),
          last_name: user.last_name,
        }

        JsonWebToken.encode(payload, exp, purpose: :login)
      end

      # @return [User, nil] the user when the password is right and the account can sign in
      def self.authenticate(login, password)
        return if login.blank? || password.blank?

        user = User.find_for_authentication(login: login)
        return if user.nil?
        # valid_for_authentication? (Devise :lockable) counts failed attempts,
        # locks the account after too many of them and rejects locked accounts
        # even when the password is correct.
        return unless user.valid_for_authentication? { user.valid_password?(password) }
        return unless user.active_for_authentication?

        user
      end
      private_class_method :authenticate
    end
  end
end
