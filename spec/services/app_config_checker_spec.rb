# frozen_string_literal: true

require 'rails_helper'

RSpec.describe AppConfigChecker do
  let(:checker) { described_class.new }
  let(:app_config) { AppConfig.new }

  describe '::LEGACY_ENV_KEY_MAPPING' do
    it 'maps only to existing config keys', :aggregate_failures do
      described_class::LEGACY_ENV_KEY_MAPPING.each do |legacy_key, target_key|
        config_item = app_config.configuration_items.find { |item| item.operator_value_env_key == target_key }

        expect(config_item).to(
          be_present,
          "No Config Item for env key mapping #{legacy_key} => #{target_key} found. " \
          'Check config/app_config.yml for the correct key and ' \
          'use AppConfig.get_item_definition(key).operator_value_env_key to fix the mapping.',
        )
      end
    end
  end

  describe '#check!' do
    it 'raises on legacy env keys' do
      ENV['MESSAGE_ENABLE'] = 'foobar'

      expect { checker.check! }.to raise_error(AppConfigChecker::AppConfigurationError)

      ENV.delete('MESSAGE_ENABLE')
    end

    it 'raises on legacy keys with changed semantics' do
      ENV['DEVISE_DISABLED_SIGN_UP'] = 'true'

      expect { checker.check! }.to raise_error(AppConfigChecker::AppConfigurationError)

      ENV.delete('DEVISE_DISABLED_SIGN_UP')
    end

    it 'tells how to keep mail delivery off when DISABLE_MAIL_DELIVERY is still set' do
      ENV['DISABLE_MAIL_DELIVERY'] = 'nomail'

      expect { checker.check! }
        .to raise_error(AppConfigChecker::AppConfigurationError, /SMTP__DISABLE_DELIVERY="true"/)
    ensure
      ENV.delete('DISABLE_MAIL_DELIVERY')
    end

    it 'raises on each config file that was removed upstream but still remains in config/', :aggregate_failures do
      allow(File).to receive(:exist?).and_call_original

      described_class::REMOVED_CONFIG_FILES.each do |name|
        path = Rails.root.join('config', "#{name}.yml")
        allow(File).to receive(:exist?).with(path).and_return(true)

        expect { described_class.new.check! }
          .to raise_error(AppConfigChecker::AppConfigurationError, %r{config/#{name}\.yml})
      end
    end
  end

  describe '::REMOVED_CONFIG_FILES' do
    it 'are all absent from config/' do
      present = described_class::REMOVED_CONFIG_FILES.select { |name| Rails.root.join('config', "#{name}.yml").exist? }

      expect(present).to be_empty
    end
  end
end
