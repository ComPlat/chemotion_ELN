# frozen_string_literal: true

# Signs and verifies the application's JSON web tokens.
#
# Every token carries a `purpose` claim, and decoding requires the caller to
# name the purpose it expects: a token is accepted only for the purpose it was
# issued for (e.g. an OnlyOffice callback or 2FA mail link token is not a login),
# although all tokens are signed with the same secret.
class JsonWebToken
  PURPOSES = %w[login editor two_factor_auth third_party_app].freeze

  # Default token lifetime (2 weeks), operator-tunable via JWT_TTL_HOURS.
  DEFAULT_TTL_HOURS = 336

  def self.ttl
    Integer(ENV['JWT_TTL_HOURS'] || DEFAULT_TTL_HOURS).hours
  end

  def self.encode(payload, exp = ttl.from_now, purpose:)
    raise ArgumentError, "Unknown token purpose: #{purpose}" unless PURPOSES.include?(purpose.to_s)

    claims = payload.to_h.merge(purpose: purpose.to_s, exp: exp.to_i)
    JWT.encode(claims, Rails.application.secret_key_base, 'HS256')
  end

  def self.decode(token, purpose:)
    decoded_token = JWT.decode(token, Rails.application.secret_key_base)
    payload = decoded_token[0].with_indifferent_access
    raise Errors::WrongTokenPurpose, "Token is not valid for #{purpose}" unless payload[:purpose] == purpose.to_s

    payload
  rescue JWT::ExpiredSignature, JWT::VerificationError => e
    raise Errors::ExpiredSignature, e.message
  rescue JWT::DecodeError => e
    raise Errors::DecodeError, e.message
  end
end
