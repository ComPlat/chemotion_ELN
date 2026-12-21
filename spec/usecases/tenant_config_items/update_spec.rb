# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Usecases::TenantConfigItems::Update do
  let(:admin) { create(:admin) }

  def write(values)
    described_class.new(params: { values: values }, user: admin).perform!
  end

  def changed_keys
    AuditEvent.where(action: 'config.changed').map { |event| event.metadata['key'] }
  end

  # spec/rails_helper.rb sets UI_COMPONENTS__* and DATACOLLECTORS__* for the whole suite; here they must not be
  # operator values
  around do |example|
    names = %w[COMPUTE_CONFIG__SERVER UI_COMPONENTS__WEIGHING_TASKS DATACOLLECTORS__SERVICES]
    saved = names.index_with { |name| ENV.fetch(name, nil) }
    names.each { |name| ENV.delete(name) }
    example.run
  ensure
    saved.each { |name, value| value.nil? ? ENV.delete(name) : ENV[name] = value }
  end

  describe '#perform!' do
    it 'stores each value cast to the type of its key, one row per key', :aggregate_failures do
      write('converter.timeout' => '60', 'ui_components.weighing_tasks' => true)

      expect(changed_keys).to contain_exactly('converter.timeout', 'ui_components.weighing_tasks')
      expect(TenantConfigItem.find_by(key: 'converter.timeout')).to have_attributes(value: 60, updated_by: admin)
      expect(AppConfig.get('ui_components.weighing_tasks')).to be(true)
    end

    it 'removes a tenant value with nil' do
      write('converter.timeout' => 60)
      write('converter.timeout' => nil)

      expect(AppConfig.get('converter.timeout')).to eq(300)
    end

    it 'answers with the written keys as AppConfigItems, in their order', :aggregate_failures do
      items = write('converter.timeout' => '60', 'compute_config.hmac_secret' => 'hmac-plain')

      expect(items.map(&:key)).to eq(%w[converter.timeout compute_config.hmac_secret])
      expect(items.first.value).to eq(60)
    end

    it 'audits each changed key with the actor, never the value', :aggregate_failures do
      described_class.new(params: { values: { 'compute_config.hmac_secret' => 'hmac-plain' } },
                          user: admin).perform!

      event = AuditEvent.find_by(action: 'config.changed')
      expect(event).to have_attributes(actor_id: admin.id, metadata: include('key' => 'compute_config.hmac_secret'))
      expect(event.to_json).not_to include('hmac-plain')
    end

    it 'audits only the keys whose value changed' do
      write('identity.group_rules' => [{ 'source' => 'affiliation', 'match' => 'staff' }], 'converter.timeout' => 60)
      write('identity.group_rules' => [{ 'source' => 'affiliation', 'match' => 'staff' }], 'converter.timeout' => 90)

      expect(changed_keys.tally).to eq('identity.group_rules' => 1, 'converter.timeout' => 2)
    end

    it 'never stores the placeholder, and removes a secret with an empty value', :aggregate_failures do
      write('compute_config.hmac_secret' => 'hmac-plain')

      expect { write('compute_config.hmac_secret' => AppConfigItem::SECRET_PLACEHOLDER) }
        .not_to change(AuditEvent, :count)
      expect(AppConfig.get('compute_config.hmac_secret')).to eq('hmac-plain')

      write('compute_config.hmac_secret' => '')
      expect(TenantConfigItem.find_by(key: 'compute_config.hmac_secret')).to be_nil
    end

    it 'stores a secret encrypted' do
      write('compute_config.hmac_secret' => 'hmac-plain')

      record = TenantConfigItem.find_by(key: 'compute_config.hmac_secret')
      expect(record.read_attribute_before_type_cast(:encrypted_value).to_s).not_to include('hmac-plain')
    end

    it 'refuses a negative Integer and accepts 0', :aggregate_failures do
      expect { write('devise.allow_unconfirmed' => -5) }
        .to raise_error(described_class::Error) { |error|
          expect(error.errors).to eq('devise.allow_unconfirmed' => 'must be 0 or a positive integer')
        }

      write('devise.allow_unconfirmed' => '0')

      expect(TenantConfigItem.find_by(key: 'devise.allow_unconfirmed')&.value).to eq(0)
    end

    it 'names the expected kind of value in plain words' do
      expect { write('identity.group_rules' => { 'source' => 'github' }) }
        .to raise_error(described_class::Error) { |error|
          expect(error.errors).to eq('identity.group_rules' => 'must be an array')
        }
    end

    it 'collects every invalid value and stores nothing (all or nothing)', :aggregate_failures do
      ENV['COMPUTE_CONFIG__SERVER'] = 'https://operator.example'

      expect do
        write('converter.timeout' => 'sixty', 'ui_components.weighing_tasks' => 'yes', 'shrine.store' => '/tmp',
              'compute_config.server' => 'x', 'smtp.address' => 'mail.example')
      end.to raise_error(described_class::Error) { |error|
        expect(error.errors).to eq('converter.timeout' => 'must be a whole number',
                                   'ui_components.weighing_tasks' => 'must be true or false',
                                   'shrine.store' => 'is not a tenant setting',
                                   'compute_config.server' => 'is set by the operator')
      }
      expect(TenantConfigItem.find_by(key: 'smtp.address')).to be_nil
      expect(changed_keys).to be_empty
    end

    it 'does not count a blank variable as set by the operator for a typed key' do
      ENV['UI_COMPONENTS__WEIGHING_TASKS'] = ''

      write('ui_components.weighing_tasks' => true)

      expect(AppConfig.get('ui_components.weighing_tasks')).to be(true)
    end

    it 'never puts a value into an error message' do
      expect { write('converter.timeout' => 'sixty-secret') }
        .to raise_error(described_class::Error) { |error| expect(error.errors.to_json).not_to include('sixty-secret') }
    end
  end
end
