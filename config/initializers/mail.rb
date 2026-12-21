# frozen_string_literal: true

# a setting in this initializer prevents testing mail deliveries
return if Rails.env.test?

Rails.application.configure do
  config.action_mailer.raise_delivery_errors = true if Rails.env.production?
  config.action_mailer.perform_caching = false
  config.action_mailer.delivery_method = :smtp unless Rails.env.test?

  # relay, credentials and on/off are applied per delivery (smtp is a tenant setting)
  config.action_mailer.interceptors = %w[TenantSmtpInterceptor]
end
