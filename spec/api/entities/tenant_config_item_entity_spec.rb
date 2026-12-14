# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Entities::TenantConfigItemEntity do
  let(:admin) { create(:admin) }

  def setting(key)
    described_class.represent(AppConfig.new.get_item(key)).serializable_hash
  end

  def write(values)
    Usecases::TenantConfigItems::Update.new(params: { values: values }, user: admin).perform!
  end

  # spec/rails_helper.rb sets UI_COMPONENTS__* and DATACOLLECTORS__* for the whole suite; here they must not be
  # operator values
  around do |example|
    names = %w[COMPUTE_CONFIG__SERVER COMPUTE_CONFIG__HMAC_SECRET COMPUTE_CONFIG__HMAC_SECRET__DEFAULT
               UI_COMPONENTS__WEIGHING_TASKS DATACOLLECTORS__SERVICES]
    saved = names.index_with { |name| ENV.fetch(name, nil) }
    names.each { |name| ENV.delete(name) }
    example.run
  ensure
    saved.each { |name, value| value.nil? ? ENV.delete(name) : ENV[name] = value }
  end

  it 'describes a key with the fields of the admin surface' do
    expect(setting('ui_components.weighing_tasks')).to eq(
      key: 'ui_components.weighing_tasks', read_only: false, description: nil, value: false,
      secret: false, secret_clearable: nil, type: 'Boolean'
    )
  end

  it 'marks a key the tenant may not set as read_only', :aggregate_failures do
    expect(setting('shrine.store')).to include(read_only: true)
    expect(setting('smtp.address')).to include(read_only: false)
  end

  it 'marks a key the operator sets hard as read_only' do
    ENV['COMPUTE_CONFIG__SERVER'] = 'https://operator.example'

    expect(setting('compute_config.server')).to include(value: 'https://operator.example', read_only: true)
  end

  it 'answers nil for a key without a value' do
    expect(setting('compute_config.server')).to include(value: nil)
  end

  describe 'a secret' do
    it 'is nil while it is not set' do
      expect(setting('compute_config.hmac_secret')).to include(value: nil, secret: true)
    end

    it 'shows the placeholder once set, never its value', :aggregate_failures do
      write('compute_config.hmac_secret' => 'hmac-plain')

      expect(setting('compute_config.hmac_secret')).to include(value: AppConfigItem::SECRET_PLACEHOLDER, secret: true)
      items = Usecases::TenantConfigItems::List.new(params: {}, user: admin).perform!
      expect(described_class.represent(items).to_json).not_to include('hmac-plain')
    end
  end

  describe 'secret_clearable' do
    def clearable
      setting('compute_config.hmac_secret')[:secret_clearable]
    end

    it 'is true for a secret stored as tenant value' do
      write('compute_config.hmac_secret' => 'hmac-plain')

      expect(clearable).to be(true)
    end

    it 'is false for a secret the operator sets (ENV)' do
      ENV['COMPUTE_CONFIG__HMAC_SECRET'] = 'operator-secret'

      expect(clearable).to be(false)
    end

    # value is the placeholder and the key is not read_only, yet clearing would not remove the default
    it 'is false for a secret that only has a default', :aggregate_failures do
      ENV['COMPUTE_CONFIG__HMAC_SECRET__DEFAULT'] = 'default-secret'

      expect(setting('compute_config.hmac_secret'))
        .to include(value: AppConfigItem::SECRET_PLACEHOLDER, read_only: false, secret_clearable: false)
    end

    it 'is false for an unset secret' do
      expect(clearable).to be(false)
    end

    it 'is nil for a key that is not secret' do
      expect(setting('smtp.address')).to include(secret_clearable: nil)
    end
  end
end
