# frozen_string_literal: true

module Mutations
  class SignInMutation < BaseMutation
    argument :username, String, required: true
    argument :password, String, required: true

    field :token, String, null: false, description: 'Token for user'

    def resolve(username:, password:)
      token = Usecases::Authentication::BuildToken.execute!({ username: username, password: password })
      raise Errors::AuthenticationError, 'Wrong credentials' if token.blank?

      { token: token }
    rescue Usecases::Authentication::BuildToken::TwoFactorRequired => e
      raise Errors::AuthenticationError, e.message
    end

    def ready?(**_args)
      true
    end
  end
end
