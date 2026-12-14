# frozen_string_literal: true

require 'rails_helper'

load Rails.root.join('db/migrate/20261120123254_migrate_matrice_configs_to_tenant_config_items.rb').to_s

RSpec.describe 'migration 20261120123254: MigrateMatriceConfigsToTenantConfigItems' do # rubocop:disable RSpec/DescribeClass
  let(:migration) { MigrateMatriceConfigsToTenantConfigItems.new }

  # Written through the migration's plain table class: the app model would move secrets out of configs
  def matrice(name, configs)
    MigrateMatriceConfigsToTenantConfigItems::Matrice.where(name: name).delete_all
    MigrateMatriceConfigsToTenantConfigItems::Matrice.create!(name: name, label: name, enabled: true, configs: configs)
  end

  def stored(key)
    TenantConfigItem.find_by(key: key)
  end

  describe '#up' do
    it 'skips what the matrices were seeded with', :aggregate_failures do
      matrice('computedProp', { 'server' => '', 'hmac_secret' => '', 'receiving_secret' => '', 'allowed_uids' => [],
                                'parameter_descriptions' => { 'server' => 'address url of the service' } })
      matrice('userProvider', {})
      matrice('chemdrawEditor', { 'editor' => 'chemdraw' })

      expect { migration.up }.not_to change(TenantConfigItem, :count)
    end

    it 'copies real settings with their type', :aggregate_failures do
      matrice('computedProp', { 'server' => 'https://compute.example.org', 'allowed_uids' => [1, 2] })
      matrice('userProvider', { 'github' => { 'enable' => true, 'client_id' => 'gh-id' },
                                'orcid' => { 'enable' => false, 'sandbox' => true } })

      migration.up

      expect(stored('compute_config.server').value).to eq('https://compute.example.org')
      expect(stored('compute_config.allowed_uids').value).to eq([1, 2])
      expect(stored('omniauth.github.enable').value).to be(true)
      expect(stored('omniauth.github.client_id').value).to eq('gh-id')
      expect(stored('omniauth.orcid.sandbox').value).to be(true)
    end

    it 'skips a value equal to the yml default' do
      matrice('userProvider', { 'orcid' => { 'enable' => false } })

      migration.up

      expect(stored('omniauth.orcid.enable')).to be_nil
    end

    it 'stores secrets encrypted', :aggregate_failures do
      matrice('computedProp', { 'hmac_secret' => 'hmac-plain' })
      matrice('fastInput', { 'cas_api_key' => 'cas-plain' })

      migration.up

      item = stored('compute_config.hmac_secret')
      expect(item.value).to eq('hmac-plain')
      expect(item.unencrypted_value).to be_nil
      expect(item.ciphertext_for(:encrypted_value)).not_to include('hmac-plain')
      expect(stored('fast_input.cas_api_key').value).to eq('cas-plain')
    end

    it 'keeps a value the tenant has already set' do
      TenantConfigItem.create!(key: 'inference.url', value: 'https://tenant.example.org')
      matrice('reactionPrediction', { 'url' => 'https://matrice.example.org', 'port' => '' })

      migration.up

      expect(stored('inference.url').value).to eq('https://tenant.example.org')
    end

    it 'turns enabled extra_rules into the devise settings', :aggregate_failures do
      matrice('userProvider', { 'extra_rules' => { 'enable' => true, 'disable_signup' => true,
                                                   'disable_db_login' => true } })

      migration.up

      expect(stored('devise.sign_up_enabled').value).to be(false)
      expect(stored('devise.db_login_enabled').value).to be(false)
    end

    it 'skips extra_rules that were not enabled or not set' do
      matrice('userProvider', { 'extra_rules' => { 'enable' => false, 'disable_signup' => true,
                                                   'disable_db_login' => false } })

      expect { migration.up }.not_to change(TenantConfigItem, :count)
    end

    it 'ignores deleted matrices' do
      matrice('reactionPrediction', { 'url' => 'https://matrice.example.org' }).update!(deleted_at: Time.current)

      migration.up

      expect(stored('inference.url')).to be_nil
    end
  end

  describe '#down' do
    it 'removes the copied items and keeps the ones the tenant changed', :aggregate_failures do
      matrice('computedProp', { 'server' => 'https://compute.example.org', 'hmac_secret' => 'hmac-plain' })
      matrice('reactionPrediction', { 'url' => 'https://matrice.example.org' })
      migration.up
      stored('inference.url').update!(value: 'https://changed.example.org')

      migration.down

      expect(stored('compute_config.server')).to be_nil
      expect(stored('compute_config.hmac_secret')).to be_nil
      expect(stored('inference.url').value).to eq('https://changed.example.org')
    end
  end
end
