# frozen_string_literal: true

# Tokens for the 2FA pages reached from a mail link. Each token names one action, enable or disable,
# and each page accepts only its own.
class OtpWebToken
  ENABLE_ACTION = 'activate_2fa'
  DISABLE_ACTION = 'deactivate_2fa'
  TTL = 30.minutes

  def self.disable_link(current_user)
    link_for(current_user, DISABLE_ACTION, 'request_disable')
  end

  def self.enable_link(current_user)
    link_for(current_user, ENABLE_ACTION, 'request_enable')
  end

  def self.link_for(current_user, action, path)
    jwt = encode(current_user, action)
    "#{Tenant.root_uri}/users/two_factor_auth/#{path}?jwt=#{jwt}"
  end
  private_class_method :link_for

  def self.encode(current_user, action = ENABLE_ACTION)
    JsonWebToken.encode({ user_id: current_user.id, action: action }, TTL.from_now, purpose: :two_factor_auth)
  end
end
