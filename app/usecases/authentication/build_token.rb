# frozen_string_literal: true

module Usecases
  module Authentication
    class BuildToken
      def self.execute!(params)
        user = User.where(name_abbreviation: params[:username]).or(User.where(email: params[:username])).take

        return if user.blank?
        # valid_for_authentication? (Devise :lockable) counts failed attempts,
        # locks the account after too many of them and rejects locked accounts
        # even when the password is correct. valid_password_login? also says no
        # when the tenant has switched password login off.
        return unless user.valid_for_authentication? { user.valid_password_login?(params[:password]) }

        by_user(user)
      end

      def self.by_user(user)
        return if user.blank?

        payload = {
          first_name: user.first_name,
          user_id: user.id,
          last_name: user.last_name,
        }

        # TTL: JWT_TTL_HOURS (default 336 h = 2 weeks) — see JsonWebToken.ttl
        JsonWebToken.encode(payload, purpose: :login)
      end
    end
  end
end
