# frozen_string_literal: true

require 'rails_helper'

# How each item is shown (read_only, placeholder, secret_clearable): spec/api/entities/tenant_config_item_entity_spec.rb
RSpec.describe Usecases::TenantConfigItems::List do
  let(:admin) { create(:admin) }

  describe '#perform!' do
    it 'holds every key of config/app_config.yml as AppConfigItem, sorted by key', :aggregate_failures do
      items = described_class.new(params: {}, user: admin).perform!

      expect(items).to all(be_a(AppConfigItem))
      expect(items.map(&:key)).to eq(items.map(&:key).sort)
      expect(items.map(&:key)).to match_array(AppConfig.new.configuration_items.map(&:key))
    end

    it 'lists only the asked keys, in their order, without unknown ones' do
      keys = %w[smtp.address no.such_key converter.timeout]
      items = described_class.new(params: { keys: keys }, user: admin).perform!

      expect(items.map(&:key)).to eq(%w[smtp.address converter.timeout])
    end
  end
end
