# frozen_string_literal: true

require 'rails_helper'

RSpec.describe ServiceContract do
  def set(section, key, value)
    TenantConfigItem.find_or_initialize_by(key: "#{section}.#{key}").update!(value: value)
  end

  # The version pins are operator-only keys: ENV, not a tenant value.
  def pin_indigo(version)
    ENV['INDIGO_SERVICE__EXPECTED_VERSION'] = version
  end

  around do |example|
    saved = ENV.fetch('INDIGO_SERVICE__EXPECTED_VERSION', nil)
    example.run
  ensure
    saved.nil? ? ENV.delete('INDIGO_SERVICE__EXPECTED_VERSION') : ENV['INDIGO_SERVICE__EXPECTED_VERSION'] = saved
  end

  describe '.check_indigo' do
    before do
      set('indigo_service', 'indigo_service_url', 'http://indigo.example/')
      pin_indigo('1.35.0-rc.2')
    end

    it 'is ok when the served version matches the pin' do
      stub_request(:get, 'http://indigo.example/v2/indigo/info')
        .to_return(status: 200, body: { Indigo: { version: '1.35.0-rc.2' } }.to_json)
      expect(described_class.check(:indigo)).to include(ok: true, version: '1.35.0-rc.2')
    end

    it 'flags and audits a version mismatch' do
      stub_request(:get, 'http://indigo.example/v2/indigo/info')
        .to_return(status: 200, body: { Indigo: { version: '2.0.0' } }.to_json)
      result = nil
      expect { result = described_class.check(:indigo) }
        .to change { AuditEvent.where(action: 'config.service_version_mismatch').count }.by(1)
      expect(result).to include(ok: false, version: '2.0.0', expected: '1.35.0-rc.2')
    end

    it 'tolerates a v-prefix difference' do
      pin_indigo('v1.35.0-rc.2')
      stub_request(:get, 'http://indigo.example/v2/indigo/info')
        .to_return(status: 200, body: { Indigo: { version: '1.35.0-rc.2' } }.to_json)
      expect(described_class.check(:indigo)).to include(ok: true)
    end

    it 'accepts the build suffix Indigo reports after the release' do
      pin_indigo('1.46.0')
      stub_request(:get, 'http://indigo.example/v2/indigo/info')
        .to_return(status: 200, body: { Indigo: { version: '1.46.0.0-gb36d38f52-x86_64-linux-gnu-11.2.1' } }.to_json)
      expect(described_class.check(:indigo)).to include(ok: true)
    end

    it 'does not take a longer release number for the pinned one' do
      pin_indigo('1.46.0')
      stub_request(:get, 'http://indigo.example/v2/indigo/info')
        .to_return(status: 200, body: { Indigo: { version: '1.46.01' } }.to_json)
      expect(described_class.check(:indigo)).to include(ok: false)
    end

    it 'reports unreachable as a controlled failure' do
      stub_request(:get, 'http://indigo.example/v2/indigo/info').to_timeout
      expect(described_class.check(:indigo)).to include(ok: false, reachable: false)
    end

    it 'is unknown without a pin' do
      # unset would fall back to the yml pin — an empty value is how the operator disables the check
      pin_indigo('')
      stub_request(:get, 'http://indigo.example/v2/indigo/info')
        .to_return(status: 200, body: { Indigo: { version: '9.9' } }.to_json)
      expect(described_class.check(:indigo)).to include(ok: :unknown)
    end
  end

  describe '.check_converter (no version endpoint — reachability only)' do
    it 'is unknown-but-reachable when the endpoint answers' do
      set('converter', 'url', 'http://converter.example/')
      stub_request(:get, 'http://converter.example/').to_return(status: 401)
      expect(described_class.check(:converter)).to include(ok: :unknown, reachable: true)
    end

    it 'fails controlled when unreachable' do
      set('converter', 'url', 'http://converter.example/')
      stub_request(:get, 'http://converter.example/').to_timeout
      expect(described_class.check(:converter)).to include(ok: false, reachable: false)
    end

    it 'is unconfigured without a url' do
      expect(described_class.check(:converter)).to include(configured: false, ok: :unknown)
    end
  end

  describe '.check_all' do
    it 'returns one uniform result per service' do
      results = described_class.check_all
      expect(results.pluck(:service)).to contain_exactly(:converter, :spectra, :indigo, :ketcher)
      expect(results).to all(include(:configured, :reachable, :version, :expected, :ok))
    end
  end
end
