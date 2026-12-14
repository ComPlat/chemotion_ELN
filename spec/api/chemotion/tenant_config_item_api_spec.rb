# frozen_string_literal: true

require 'rails_helper'

describe Chemotion::TenantConfigItemAPI do
  include_context 'api request authorization context'

  let(:url) { '/api/v1/admin/tenant_config_items' }

  context 'when signed in as an admin' do
    let(:user) { create(:admin) }

    it 'lists every key with its fields', :aggregate_failures do
      get url

      expect(response).to have_http_status :ok
      item = parsed_json_response['items'].find { |setting| setting['key'] == 'converter.timeout' }
      expect(item).to eq('key' => 'converter.timeout', 'read_only' => false, 'description' => 'Timeout in seconds',
                         'value' => 300, 'secret' => false, 'secret_clearable' => nil, 'type' => 'Integer')
      expect(parsed_json_response['items'].pluck('key')).to include('shrine.store')
    end

    it 'saves the values of a section at once and audits each changed key', :aggregate_failures do
      put url, params: { values: { 'converter.timeout' => 60, 'converter.url' => 'http://converter.example' } },
               as: :json

      expect(response).to have_http_status :ok
      expect(parsed_json_response['items']).to contain_exactly(
        include('key' => 'converter.timeout', 'value' => 60),
        include('key' => 'converter.url', 'value' => 'http://converter.example'),
      )
      events = AuditEvent.where(action: 'config.changed')
      expect(events.map { |event| event.metadata['key'] }).to contain_exactly('converter.timeout', 'converter.url')
      expect(events).to all(have_attributes(actor_id: user.id))
    end

    it 'takes JSON values as they are' do
      rules = [{ 'source' => 'affiliation', 'match' => 'staff', 'group' => { 'name_abbreviation' => 'STF' } }]
      put url, params: { values: { 'identity.group_rules' => rules } }, as: :json

      expect(parsed_json_response['items'].first['value']).to eq(rules)
    end

    it 'never writes a secret value into the answer or the audit', :aggregate_failures do
      put url, params: { values: { 'compute_config.hmac_secret' => 'hmac-plain' } }, as: :json

      expect(response.body).not_to include('hmac-plain')
      expect(parsed_json_response['items'].first).to include('secret_clearable' => true, 'value' => '********')
      expect(AuditEvent.where(action: 'config.changed').to_json).not_to include('hmac-plain')
    end

    it 'does not audit the placeholder coming back' do
      put url, params: { values: { 'compute_config.hmac_secret' => 'hmac-plain' } }, as: :json

      expect { put url, params: { values: { 'compute_config.hmac_secret' => '********' } }, as: :json }
        .not_to(change { AuditEvent.where(action: 'config.changed').count })
    end

    it 'answers 422 with the invalid keys and stores nothing', :aggregate_failures do
      put url, params: { values: { 'converter.timeout' => 'sixty', 'shrine.store' => '/tmp',
                                   'converter.url' => 'http://converter.example' } }, as: :json

      expect(response).to have_http_status :unprocessable_entity
      expect(parsed_json_response['errors'].keys).to contain_exactly('converter.timeout', 'shrine.store')
      expect(TenantConfigItem.where(key: 'converter.url')).to be_empty
    end
  end

  context 'when signed in as a regular user' do
    let(:user) { create(:person) }

    it 'refuses access', :aggregate_failures do
      get url
      expect(response).to have_http_status :unauthorized

      put url, params: { values: { 'converter.timeout' => 60 } }, as: :json
      expect(response).to have_http_status :unauthorized
    end
  end
end
