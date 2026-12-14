# frozen_string_literal: true

require 'rails_helper'

RSpec.describe 'config/initializers/active_record_encryption.rb' do # rubocop:disable RSpec/DescribeClass
  it 'configures ActiveRecord::Encryption in test without any ENV set (zero-setup)', :aggregate_failures do
    expect(ActiveRecord::Encryption.config.primary_key).to be_present
    expect(ActiveRecord::Encryption.config.key_derivation_salt).to be_present
  end

  it 'derives a stable primary key from secret_key_base when ENV keys are absent' do
    derived = OpenSSL::HMAC.hexdigest(
      'SHA256', Rails.application.secret_key_base, 'active_record_encryption.primary_key'
    )
    expect(ActiveRecord::Encryption.config.primary_key).to eq(derived)
  end

  # Production does not boot without encryption keys: tenant secrets are stored encrypted.
  describe 'production without ENV keys' do
    let(:initializer) { Rails.root.join('config/initializers/active_record_encryption.rb') }
    let(:env) { {} }

    before do
      allow(Rails).to receive(:env).and_return(ActiveSupport::StringInquirer.new('production'))
      allow(ENV).to receive(:[]).and_call_original
      %w[ACTIVE_RECORD_ENCRYPTION_PRIMARY_KEY ACTIVE_RECORD_ENCRYPTION_KEY_DERIVATION_SALT
         ACTIVE_RECORD_ENCRYPTION_DETERMINISTIC_KEY].each do |name|
        allow(ENV).to receive(:[]).with(name).and_return(env[name])
      end
    end

    it 'stops the boot and names both missing variables' do
      expect { load initializer }.to raise_error(
        ActiveRecord::Encryption::Errors::Configuration,
        /ACTIVE_RECORD_ENCRYPTION_PRIMARY_KEY and ACTIVE_RECORD_ENCRYPTION_KEY_DERIVATION_SALT are not set/,
      )
    end

    context 'with only the salt missing' do
      let(:env) { { 'ACTIVE_RECORD_ENCRYPTION_PRIMARY_KEY' => 'k' * 32 } }

      it 'names only the missing variable' do
        expect { load initializer }.to raise_error(
          ActiveRecord::Encryption::Errors::Configuration, /ACTIVE_RECORD_ENCRYPTION_KEY_DERIVATION_SALT is not set/
        )
      end
    end
  end
end
