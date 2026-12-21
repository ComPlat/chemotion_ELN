# frozen_string_literal: true

require 'rails_helper'

RSpec.describe AppConfigItem do
  # A key of its own, so the ENV variables cannot collide with real settings.
  def item(type:, default_value: nil, secret: false)
    described_class.new(key: 'probe.setting',
                        item_definition: { 'type' => type, 'default_value' => default_value, 'secret' => secret })
  end

  around do |example|
    ENV.delete('PROBE__SETTING')
    example.run
  ensure
    ENV.delete('PROBE__SETTING')
  end

  describe '#value with a value from ENV (a string)' do
    it 'casts an Integer' do
      ENV['PROBE__SETTING'] = '60'

      expect(item(type: 'Integer', default_value: 300).value).to eq(60)
    end

    it 'casts a Boolean, and false wins over a true default', :aggregate_failures do
      ENV['PROBE__SETTING'] = 'false'
      expect(item(type: 'Boolean', default_value: true).value).to be(false)
    end

    it 'parses JSON and Arrays', :aggregate_failures do
      ENV['PROBE__SETTING'] = '{"text": ["doc"]}'
      expect(item(type: 'JSON').value).to eq(text: ['doc'])

      ENV['PROBE__SETTING'] = '[{"path": "/data"}]'
      expect(item(type: 'JSON').value).to eq([{ path: '/data' }])

      ENV['PROBE__SETTING'] = '[".txt", ".xy"]'
      expect(item(type: 'Array').value).to eq(['.txt', '.xy'])
    end

    it 'leaves a String as it is' do
      ENV['PROBE__SETTING'] = '0042'

      expect(item(type: 'String').value).to eq('0042')
    end
  end

  describe '#value with a value that does not parse' do
    it 'raises instead of falling back to the next tier' do
      ENV['PROBE__SETTING'] = 'sixty'

      expect { item(type: 'Integer', default_value: 300).value }.to raise_error(ArgumentError, /sixty/)
    end

    it 'raises on JSON that does not parse' do
      ENV['PROBE__SETTING'] = '{"a": 1'

      expect { item(type: 'JSON').value }.to raise_error(JSON::ParserError)
    end
  end

  describe 'a blank variable' do
    let(:stored) { instance_double(TenantConfigItem, unencrypted_value: tenant_stored) }
    let(:tenant_stored) { nil }

    def tenant_item(type:, default_value: nil)
      described_class.new(key: 'probe.setting', tenant_config_item: stored,
                          item_definition: { 'type' => type, 'default_value' => default_value,
                                             'available_for_tenant_admin' => true })
    end

    around do |example|
      ENV.delete('PROBE__SETTING__DEFAULT')
      example.run
    ensure
      ENV.delete('PROBE__SETTING__DEFAULT')
    end

    it 'counts as unset for an Integer, so the default applies', :aggregate_failures do
      ENV['PROBE__SETTING'] = ''
      expect(item(type: 'Integer', default_value: 300).value).to eq(300)

      ENV['PROBE__SETTING'] = '  '
      expect(item(type: 'Integer', default_value: 300).operator_value).to be_nil
    end

    context 'with a tenant value' do
      let(:tenant_stored) { 'true' }

      it 'leaves a Boolean to the tenant admin', :aggregate_failures do
        ENV['PROBE__SETTING'] = ''
        boolean = tenant_item(type: 'Boolean', default_value: false)

        expect(boolean.operator_value).to be_nil
        expect(boolean.value).to be(true)
      end
    end

    it 'counts as unset in the __DEFAULT variable too' do
      ENV['PROBE__SETTING__DEFAULT'] = ''

      expect(item(type: 'Integer', default_value: 300).value).to eq(300)
    end

    it 'is an empty value of its own for a String, which overrides the default', :aggregate_failures do
      ENV['PROBE__SETTING'] = ''
      string = item(type: 'String', default_value: 'http://converter:4000/')

      expect(string.operator_value).to eq('')
      expect(string.value).to eq('')
    end
  end

  describe '#tenant_value' do
    let(:stored) do
      instance_double(TenantConfigItem, encrypted_value: 'from-encrypted', unencrypted_value: 'from-plain')
    end

    def tenant_item(secret:)
      described_class.new(key: 'probe.setting', tenant_config_item: stored,
                          item_definition: { 'available_for_tenant_admin' => true, 'secret' => secret })
    end

    it 'reads the column matching the secret flag, without asking TenantConfigItem#value', :aggregate_failures do
      allow(stored).to receive(:value)

      expect(tenant_item(secret: true).tenant_value).to eq('from-encrypted')
      expect(tenant_item(secret: false).tenant_value).to eq('from-plain')
      expect(stored).not_to have_received(:value)
    end

    it 'ignores a stored value for a key the tenant may not set' do
      item = described_class.new(key: 'probe.setting', tenant_config_item: stored,
                                 item_definition: { 'available_for_tenant_admin' => false })

      expect(item.tenant_value).to be_nil
    end
  end

  describe '#value with typed values' do
    it 'uses a typed YAML default as it is' do
      expect(item(type: 'Integer', default_value: 300).value).to eq(300)
    end

    it 'parses a JSON default written as a string in app_config.yml' do
      expect(item(type: 'JSON', default_value: '{"text": ["doc"]}').value).to eq(text: ['doc'])
    end

    it 'gives a YAML map default symbol keys as well' do
      definition = item(type: 'JSON', default_value: [{ 'name' => 'mailcollector' }])

      expect(definition.value).to eq([{ name: 'mailcollector' }])
    end
  end
end
