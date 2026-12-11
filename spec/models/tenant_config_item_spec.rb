# frozen_string_literal: true

# == Schema Information
#
# Table name: tenant_config_items
#
#  id                :bigint           not null, primary key
#  encrypted_value   :jsonb
#  key               :string           not null
#  unencrypted_value :jsonb
#  created_at        :datetime         not null
#  updated_at        :datetime         not null
#  updated_by_id     :bigint
#
# Indexes
#
#  index_tenant_config_items_on_key            (key) UNIQUE
#  index_tenant_config_items_on_updated_by_id  (updated_by_id)
#
# Foreign Keys
#
#  fk_rails_...  (updated_by_id => users.id)
#
require 'rails_helper'

RSpec.describe TenantConfigItem do
  let(:admin) { create(:admin) }

  it 'stores a secret key encrypted and a plain key unencrypted', :aggregate_failures do
    secret = described_class.create!(key: 'converter.secret_key', value: 'basic-auth-pw')
    plain = described_class.create!(key: 'converter.url', value: 'http://converter:4000/')

    expect(secret.reload).to have_attributes(value: 'basic-auth-pw', unencrypted_value: nil)
    # read the column as stored — going through the model would decrypt it
    stored = described_class.connection.select_value(
      "SELECT encrypted_value::text FROM tenant_config_items WHERE id = #{secret.id}",
    )
    expect(stored).not_to include('basic-auth-pw')
    expect(plain.reload).to have_attributes(value: 'http://converter:4000/', encrypted_value: nil)
  end

  it 'refuses a key that is not available for the tenant', :aggregate_failures do
    # operator-only: the allowlist decides which server paths the app reads
    item = described_class.new(key: 'datacollectors.localcollectors', value: [{ path: '/' }])

    expect(item).not_to be_valid
    expect(item.errors[:key]).to be_present
  end

  it 'refuses a key that app_config.yml does not define' do
    expect(described_class.new(key: 'no.such.key', value: 'x')).not_to be_valid
  end

  it 'records who changed the value' do
    item = described_class.create!(key: 'converter.url', value: 'http://converter:4000/', updated_by: admin)

    expect(item.reload.updated_by).to eq(admin)
  end
end
