# frozen_string_literal: true

require 'rails_helper'

RSpec.describe AppConfig do
  describe 'without the tenant_config_items table (fresh database being migrated)' do
    before { allow(TenantConfigItem.connection).to receive(:table_exists?).and_return(false) }

    it 'answers from ENV and the defaults without querying the missing table', :aggregate_failures do
      allow(TenantConfigItem).to receive(:all)

      expect(described_class.get('converter.timeout')).to eq(300)
      expect(TenantConfigItem).not_to have_received(:all)
    end
  end

  # The definitions come from config/app_config.yml once, at boot (config/initializers/
  # 00_app_config_setup.rb, frozen in Rails.application.config.x); the stored values and ENV are
  # read per call. These examples pin both halves of that split.
  describe 'definitions read once at boot' do
    let(:file) { YAML.safe_load_file(Rails.root.join('config/app_config.yml'), permitted_classes: [Regexp]) }

    it 'holds what app_config.yml defines, frozen, in Rails.application.config', :aggregate_failures do
      expect(described_class.definitions).to be(Rails.application.config.x.app_config_definitions)
      expect(described_class.definitions).to be_frozen
      expect(described_class.definitions).to eq(file)
    end

    it 'does not parse app_config.yml again, however many builds follow' do
      allow(YAML).to receive(:safe_load_file).and_call_original

      3.times { described_class.new }

      expect(YAML).not_to have_received(:safe_load_file)
    end

    it 'asks for a single definition without building every item' do
      allow(AppConfigItem).to receive(:new).and_call_original

      described_class.get_item_definition('converter.timeout')

      expect(AppConfigItem).to have_received(:new).once
    end

    it 'answers nil for a key app_config.yml does not define' do
      expect(described_class.get_item_definition('no.such.key')).to be_nil
    end

    it 'fails loudly when the initializer has not run' do
      allow(Rails.application.config.x).to receive(:app_config_definitions).and_return(nil)

      expect { described_class.get('converter.timeout') }.to raise_error(RuntimeError, /00_app_config_setup/)
    end

    # Puma serves requests in threads, so the shared hash is read concurrently.
    it 'answers the same value from several threads at once' do
      values = Array.new(8) { Thread.new { described_class.get('converter.timeout') } }.map(&:value)

      expect(values.uniq).to eq([300])
    end
  end

  describe 'values are not cached' do
    let(:key) { 'converter.timeout' }

    # A setting saved in the UI takes effect in the next request, so a second build in
    # the same process has to see the new row.
    it 'sees a stored value written after the first build' do
      expect(described_class.get(key)).to eq(300)

      TenantConfigItem.create!(key: key, value: 11)

      expect(described_class.get(key)).to eq(11)
    end

    it 'lets ENV win over a stored value' do
      TenantConfigItem.create!(key: key, value: 11)
      ENV['CONVERTER__TIMEOUT'] = '7'

      expect(described_class.get(key)).to eq(7)
    ensure
      ENV.delete('CONVERTER__TIMEOUT')
    end

    # Jobs and `rails runner` have no request around them; nothing here may depend on one.
    it 'answers outside any request context' do
      expect(described_class.get(key)).to eq(300)
    end
  end

  describe 'operator-only keys' do
    operator_keys = %w[
      audit.retention_days
      audit.auth_retention_days
      metrics.token
      editors.docserver.callback_server
      converter.expected_version
      indigo_service.expected_version
      spectra.chemspectra.expected_version
      datacollectors.keydir
      datacollectors.localcollectors
    ]

    operator_keys.each do |key|
      it "keeps #{key} away from the tenant admin" do
        expect(described_class.get_item_definition(key)[:available_for_tenant_admin]).to be(false)
      end
    end

    it 'covers every *.expected_version key' do
      keys = described_class.new.configuration_items.map(&:key).grep(/\.expected_version\z/)

      expect(keys).to all(satisfy { |key| operator_keys.include?(key) })
    end

    it 'ignores a value a tenant admin stored before the key became operator-only', :aggregate_failures do
      key = 'editors.docserver.callback_server'
      without_row = described_class.get(key) # ENV or default, whatever this machine has
      # such a row can no longer be saved (the model validates the key), it can only predate the change
      TenantConfigItem.new(key: key, unencrypted_value: 'https://tenant.example').save!(validate: false)

      expect(described_class.get(key)).to eq(without_row)
      expect(described_class.get(key)).not_to eq('https://tenant.example')
    end

    it 'keeps metrics.token secret and without a default', :aggregate_failures do
      definition = described_class.get_item_definition('metrics.token')

      expect(definition[:secret]).to be(true)
      expect(definition[:default_value]).to be_nil
    end
  end

  # no default: labimotion converts every matching upload as soon as converter.url is set
  describe 'service urls' do
    around do |example|
      keys = %w[CONVERTER__URL SPECTRA__CHEMSPECTRA__URL]
      saved = keys.index_with { |key| ENV.fetch(key, nil) }
      keys.each { |key| ENV.delete(key) }
      example.run
    ensure
      saved.each { |key, value| value.nil? ? ENV.delete(key) : ENV[key] = value }
    end

    it 'leaves converter.url and spectra.chemspectra.url unset by default', :aggregate_failures do
      expect(described_class.get('converter.url')).to be_nil
      expect(described_class.get('spectra.chemspectra.url')).to be_nil
    end

    it 'hands an empty converter.url to the labimotion gem as nil', :aggregate_failures do
      ENV['CONVERTER__URL'] = ''

      expect(described_class.get('converter.url')).to eq('')
      expect(ConverterConfig.new.url).to be_nil
    end

    it 'keeps the secret keys without a default', :aggregate_failures do
      expect(described_class.get_item_definition('converter.secret_key')[:default_value]).to be_nil
      expect(described_class.get('converter.secret_key')).to be_nil
    end
  end

  # A secret of the operator is only sent to the address the operator (or the default) gives.
  describe 'secrets with bound_keys' do
    names = %w[SMTP__PASSWORD SMTP__PASSWORD__DEFAULT SMTP__ADDRESS]

    around do |example|
      saved = names.index_with { |name| ENV.fetch(name, nil) }
      names.each { |name| ENV.delete(name) }
      example.run
    ensure
      saved.each { |name, value| value.nil? ? ENV.delete(name) : ENV[name] = value }
    end

    def store(key, value)
      TenantConfigItem.new(key: key).tap { |item| item.value = value }.save!
    end

    it 'names only keys that exist, and only on secrets', :aggregate_failures do
      described_class.definitions.each do |key, definition|
        bound_keys = Array(definition['bound_keys'])
        next if bound_keys.empty?

        expect(definition['secret']).to be(true), key
        expect(bound_keys - described_class.definitions.keys).to be_empty, key
      end
    end

    it 'uses the operator secret while the address is not the tenant admin\'s', :aggregate_failures do
      ENV['SMTP__PASSWORD__DEFAULT'] = 'operator-secret'
      expect(described_class.get('smtp.password')).to eq('operator-secret')

      ENV['SMTP__ADDRESS'] = 'relay.operator.example'
      store('smtp.address', 'relay.tenant.example')
      expect(described_class.get('smtp.password')).to eq('operator-secret')
    end

    it 'withholds the operator secret once the tenant admin set a bound address', :aggregate_failures do
      ENV['SMTP__PASSWORD'] = 'operator-secret'
      store('smtp.address', 'relay.tenant.example')

      expect(described_class.get('smtp.password')).to be_nil
      expect(described_class.get('smtp.address')).to eq('relay.tenant.example')
    end

    it 'withholds it for a bound Boolean too' do
      ENV['SMTP__PASSWORD__DEFAULT'] = 'operator-secret'
      store('smtp.tls', false)

      expect(described_class.get('smtp.password')).to be_nil
    end

    it 'uses the tenant admin\'s own secret with their own address' do
      ENV['SMTP__PASSWORD__DEFAULT'] = 'operator-secret'
      store('smtp.address', 'relay.tenant.example')
      store('smtp.password', 'tenant-secret')

      expect(described_class.get('smtp.password')).to eq('tenant-secret')
    end

    it 'shows the withheld secret as not set on the admin page' do
      ENV['SMTP__PASSWORD__DEFAULT'] = 'operator-secret'
      store('smtp.address', 'relay.tenant.example')

      item = described_class.new.get_item('smtp.password')
      expect(Entities::TenantConfigItemEntity.represent(item).as_json[:value]).to be_nil
    end
  end

  # These settings were plain environment variables before they got an entry here. The keys are flat, so the
  # variable an installation already sets keeps its name.
  describe 'settings that keep their old environment variable' do
    old_names = %w[
      CRON_CONFIG_PC_CID CRON_CONFIG_REFRESH_ELEMENT_TAG CRON_CONFIG_DISK_USAGE CRON_CONFIG_AUDIT_PRUNE
      CRON_CONFIG_CHEMREPO_ID NMRDB_URL_1H NMRDB_URL_13C OPENBABEL_SVG_TIMEOUT_SECONDS
      OPENBABEL_CANONICAL_SMILES_TIMEOUT_SECONDS SENTRY_BACKEND_DSN SENTRY_BACKEND_SAMPLE_RATE
    ]

    old_names.each do |name|
      it "reads #{name}", :aggregate_failures do
        key = name.downcase
        saved = ENV.fetch(name, nil)
        ENV[name] = '42'

        expect(described_class.get_item_definition(key)[:available_for_tenant_admin]).to be(false)
        expect(described_class.get(key).to_s).to eq('42')
      ensure
        saved.nil? ? ENV.delete(name) : ENV[name] = saved
      end
    end

    it 'keeps the OpenBabel time limits as they were without the variables' do
      keys = %w[openbabel_svg_timeout_seconds openbabel_canonical_smiles_timeout_seconds]

      expect(keys.map { |key| described_class.get_item_definition(key)[:default_value] }).to eq([5, 20])
    end

    # read from ENV directly (see the initializers); the entries only document them
    it 'lists the encryption keys and the OTP key as secrets' do
      keys = %w[active_record_encryption_primary_key active_record_encryption_key_derivation_salt
                active_record_encryption_deterministic_key otp_secret_key]

      expect(keys.map { |key| described_class.get_item_definition(key)[:secret] }).to all(be(true))
    end
  end
end
