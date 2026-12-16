# frozen_string_literal: true

# Signs and verifies the application's JSON web tokens.
#
# Every token carries a +purpose+ claim, and decoding requires the caller to
# name the purpose it expects: a token is accepted only for the purpose it was
# issued for (e.g. an editor or two-factor mail link token is not a login),
# although all tokens are signed with the same secret.
class JsonWebToken
  PURPOSES = %w[login editor two_factor_auth third_party_app].freeze
  ALGORITHM = 'HS256'
  DEFAULT_TTL_HOURS = 336

  # Default lifetime of a token, read at call time from +JWT_TTL_HOURS+.
  #
  # @return [ActiveSupport::Duration] the configured lifetime, 336 hours (two weeks)
  #   when the variable is unset or not a positive integer
  def self.ttl
    hours = ENV['JWT_TTL_HOURS'].to_i
    (hours.positive? ? hours : DEFAULT_TTL_HOURS).hours
  end

  # @param payload [Hash] claims; not modified
  # @param exp [Time] expiry, defaults to now + {.ttl}
  # @param purpose [Symbol, String] one of {PURPOSES}
  # @return [String] the signed token
  # @raise [ArgumentError] for an unknown purpose
  def self.encode(payload, exp = nil, purpose:)
    raise ArgumentError, "Unknown token purpose: #{purpose}" unless PURPOSES.include?(purpose.to_s)

    exp ||= ttl.from_now
    claims = payload.to_h.merge(purpose: purpose.to_s, exp: exp.to_i)
    JWT.encode(claims, Rails.application.secret_key_base, ALGORITHM)
  end

  # @param token [String]
  # @param purpose [Symbol, String] the purpose the caller accepts
  # @return [ActiveSupport::HashWithIndifferentAccess] the claims
  # @raise [Errors::ExpiredSignature] expired or badly signed token
  # @raise [Errors::WrongTokenPurpose] token issued for another purpose
  # @raise [Errors::DecodeError] malformed token, or a token that is not a string
  def self.decode(token, purpose:)
    raise Errors::DecodeError, 'Token must be a string' unless token.is_a?(String)

    decoded_token = JWT.decode(token, Rails.application.secrets.secret_key_base, true, algorithm: ALGORITHM)
    payload = decoded_token[0].with_indifferent_access
    raise Errors::WrongTokenPurpose, "Token is not valid for #{purpose}" unless payload[:purpose] == purpose.to_s

    payload
  rescue JWT::ExpiredSignature, JWT::VerificationError => e
    raise Errors::ExpiredSignature, e.message
  rescue JWT::DecodeError => e
    raise Errors::DecodeError, e.message
  end
end
