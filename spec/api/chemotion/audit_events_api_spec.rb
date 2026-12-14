# frozen_string_literal: true

require 'rails_helper'

describe Chemotion::AuditEventsAPI do
  include_context 'api request authorization context'

  let(:local) { create(:person) }

  before do
    AuditEvent.record(action: 'guest.login_denied', actor: :guest, meta: { federated_id: 'x#y' })
    AuditEvent.record(action: 'auth.login', actor: local)
    AuditEvent.record(action: 'config.changed', actor: :system)
  end

  context 'when signed in as an instance admin' do
    let(:user) { create(:admin) }

    it 'lists events newest first' do
      get '/api/v1/admin/audit_events'
      expect(response).to have_http_status :ok
      actions = parsed_json_response['audit_events'].pluck('action')
      expect(actions.first).to eq('config.changed')
      expect(actions).to include('guest.login_denied', 'auth.login')
    end

    it 'actor_type=guest returns only guest-stamped rows' do
      get '/api/v1/admin/audit_events', params: { actor_type: 'guest' }
      actions = parsed_json_response['audit_events'].pluck('action')
      expect(actions).to contain_exactly('guest.login_denied')
    end

    it 'filters by action' do
      get '/api/v1/admin/audit_events', params: { event_action: 'auth.login' }
      expect(parsed_json_response['audit_events'].pluck('action')).to eq(['auth.login'])
    end

    it 'serves the distinct action list' do
      get '/api/v1/admin/audit_events/actions'
      expect(parsed_json_response['actions']).to include('auth.login', 'guest.login_denied')
    end
  end

  context 'when signed in as a regular user' do
    let(:user) { local }

    it 'refuses access' do
      get '/api/v1/admin/audit_events'
      expect(response).to have_http_status :unauthorized
    end
  end
end
