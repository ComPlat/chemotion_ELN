# frozen_string_literal: true

require 'rails_helper'

# smtp is a tenant setting: the relay is applied per delivery, not frozen at boot. The values
# are set as operator ENV here, so the real path through AppConfig (and its type casts) runs.
RSpec.describe TenantSmtpInterceptor do
  smtp_env = %w[SMTP__ADDRESS SMTP__PORT SMTP__DOMAIN SMTP__TLS SMTP__SSL_MODE SMTP__DISABLE_DELIVERY
                SMTP_ADDRESS SMTP_PORT SMTP_DOMAIN SMTP_TLS SMTP_SSL_MODE DISABLE_MAIL_DELIVERY]

  let(:message) do
    Mail.new(from: 'eln@tenant.example', to: 'someone@example.org', subject: 'probe')
        .tap { |mail| mail.delivery_method(:smtp, {}) }
  end

  around do |example|
    saved = ENV.to_h.slice(*smtp_env)
    smtp_env.each { |name| ENV.delete(name) }
    example.run
  ensure
    smtp_env.each { |name| ENV.delete(name) }
    ENV.update(saved)
  end

  describe '.delivering_email' do
    it 'applies the relay at delivery time', :aggregate_failures do
      ENV['SMTP__ADDRESS'] = 'relay.tenant.example'
      ENV['SMTP__PORT'] = '2525'

      described_class.delivering_email(message)

      expect(message.delivery_method.settings).to include(address: 'relay.tenant.example', port: 2525)
      expect(message.perform_deliveries).to be(true)
    end

    it 'announces the public url host as HELO name' do
      public_url = ENV.fetch('PUBLIC_URL', nil)
      ENV['SMTP__ADDRESS'] = 'relay.tenant.example'
      ENV['PUBLIC_URL'] = 'https://eln.example.org'

      described_class.delivering_email(message)

      expect(message.delivery_method.settings[:domain]).to eq('eln.example.org')
    ensure
      ENV['PUBLIC_URL'] = public_url
    end

    it 'stops the delivery when no relay is configured' do
      described_class.delivering_email(message)

      expect(message.perform_deliveries).to be(false)
    end

    it 'stops the delivery when it is switched off', :aggregate_failures do
      ENV['SMTP__ADDRESS'] = 'relay.tenant.example'
      ENV['SMTP__DISABLE_DELIVERY'] = 'true'
      described_class.delivering_email(message)
      expect(message.perform_deliveries).to be(false)

      ENV['SMTP__DISABLE_DELIVERY'] = 'false'
      other = Mail.new.tap { |mail| mail.delivery_method(:smtp, {}) }
      described_class.delivering_email(other)
      expect(other.perform_deliveries).to be(true)
    end
  end

  describe '.settings' do
    it 'builds the delivery settings, typed' do
      ENV['SMTP__ADDRESS'] = 'relay.tenant.example'
      ENV['SMTP__PORT'] = '2525'
      ENV['SMTP__TLS'] = 'true'

      expect(described_class.settings(AppConfig.new, host: 'eln.tenant.example'))
        .to include(address: 'relay.tenant.example', port: 2525, enable_starttls_auto: true,
                    domain: 'eln.tenant.example')
    end

    it 'drops an unknown ssl mode' do
      ENV['SMTP__ADDRESS'] = 'relay'
      ENV['SMTP__SSL_MODE'] = 'bogus'

      expect(described_class.settings(AppConfig.new)).not_to have_key(:openssl_verify_mode)
    end

    # The old names are refused at boot (config/initializers/00_app_config_setup.rb), there is no fallback
    it 'ignores the old SMTP_* names' do
      ENV['SMTP_ADDRESS'] = 'relay'
      ENV['SMTP_PORT'] = '25'

      expect(described_class.settings(AppConfig.new)).not_to include(address: 'relay', port: 25)
    end

    it 'does not use a bare IP as HELO name' do
      ENV['SMTP__ADDRESS'] = 'relay.tenant.example'

      expect(described_class.settings(AppConfig.new, host: '10.0.0.1')).not_to have_key(:domain)
    end
  end
end
