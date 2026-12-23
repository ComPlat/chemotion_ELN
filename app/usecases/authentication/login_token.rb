# frozen_string_literal: true

module Usecases
  module Authentication
    # Resolves the user of a login token, for the API and GraphQL. The token must carry
    # the user's current version for its kind, and the account must be active, confirmed
    # and not locked by an administrator (User#token_access_allowed?).
    class LoginToken
      # Kinds of login token accepted here: on this version all login tokens are API
      # login tokens (see BuildToken).
      KINDS = %w[api].freeze

      # The user a login token signs in.
      #
      # @param token [String] a login token
      # @return [User] the user, when the token is current and the account can sign in
      # @return [nil] when the token has no known kind, an outdated version, or its user
      #   is gone, inactive, locked or unconfirmed
      # @raise [Errors::DecodeError, Errors::ExpiredSignature] when the token cannot be read
      def self.user_for(token)
        payload = JsonWebToken.decode(token, purpose: :login)
        return unless KINDS.include?(payload[:kind])

        user = User.find_by(id: payload[:user_id])
        return if user.nil?
        return unless payload[:ver].present? && payload[:ver].to_i == user.token_version(payload[:kind])
        return unless user.token_access_allowed?

        user
      end
    end
  end
end
