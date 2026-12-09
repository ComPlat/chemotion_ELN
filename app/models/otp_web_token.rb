# frozen_string_literal: true

# Mail links for switching two-factor authentication on or off.
#
# Each link carries the action it was issued for, and the controller accepts a
# token only for that action.
class OtpWebToken
  ENABLE = 'activate_2fa'
  DISABLE = 'deactivate_2fa'
  EXPIRATION = 30.minutes

  def self.disable_link(current_user)
    jwt = encode(current_user, DISABLE)
    url = Rails.application.config.root_url
    "#{url}/users/two_factor_auth/request_disable?jwt=#{jwt}"
  end

  def self.enable_link(current_user)
    jwt = encode(current_user, ENABLE)
    url = Rails.application.config.root_url
    "#{url}/users/two_factor_auth/request_enable?jwt=#{jwt}"
  end

  # @param current_user [User]
  # @param action [String] {ENABLE} or {DISABLE}
  # @return [String] a token valid for {EXPIRATION}
  def self.encode(current_user, action)
    raise ArgumentError, "Unknown 2FA action: #{action}" unless [ENABLE, DISABLE].include?(action)

    payload = {
      user_id: current_user.id,
      action: action,
    }

    JsonWebToken.encode(payload, EXPIRATION.from_now, purpose: :two_factor_auth)
  end
end
