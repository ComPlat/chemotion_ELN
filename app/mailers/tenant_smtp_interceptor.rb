# frozen_string_literal: true

# Applies the SMTP settings at delivery time: smtp is a tenant setting (DB tier), so it cannot be frozen
# into config.action_mailer.smtp_settings at boot. Registered for all mailers in config/initializers/mail.rb.
class TenantSmtpInterceptor
  class << self
    def delivering_email(message)
      config = AppConfig.new # one build per mail, not one per key

      if config.get_value('smtp.disable_delivery') == true || config.get_value('smtp.address').blank?
        message.perform_deliveries = false
        return
      end

      return unless message.delivery_method.respond_to?(:settings)

      message.delivery_method.settings.merge!(settings(config, host: Tenant.root_uri.host))
    end

    # Blank settings are dropped: a nil value would override the mail gem's default instead of falling back to it.
    def settings(config, host: nil)
      {
        address: config.get_value('smtp.address'),
        port: config.get_value('smtp.port'),
        # HELO domain; without it the client announces itself as 'localhost'
        domain: config.get_value('smtp.domain').presence || helo_host(host),
        user_name: config.get_value('smtp.username').presence,
        password: config.get_value('smtp.password').presence,
        authentication: config.get_value('smtp.authentication').presence&.to_sym,
        enable_starttls_auto: config.get_value('smtp.tls'),
        openssl_verify_mode: ssl_mode(config.get_value('smtp.ssl_mode')),
        # operator-only ENV; the mail gem defaults both timeouts to 5s, too short for many relays
        open_timeout: config.get_value('smtp.open_timeout').presence,
        read_timeout: config.get_value('smtp.read_timeout').presence,
      }.compact
    end

    private

    # PUBLIC_URL host as HELO name, but only a hostname: strict relays reject a bare IP
    def helo_host(host)
      host = host.to_s
      host if host.include?('.') && !host.match?(/\A[\d.]+\z/)
    end

    # Mail::SMTP#ssl_context raises NameError on anything but these
    def ssl_mode(value)
      mode = value.to_s.downcase
      mode if %w[none peer].include?(mode)
    end
  end
end
