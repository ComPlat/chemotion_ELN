# frozen_string_literal: true

require 'rails_helper'

describe Chemotion::MetricsAPI do
  def stub_metrics_token(value)
    allow(ENV).to receive(:fetch).and_call_original
    allow(ENV).to receive(:fetch).with('METRICS__TOKEN', nil).and_return(value)
  end

  describe 'GET /api/v1/public/metrics' do
    context 'when metrics.token is not configured' do
      it 'responds 404 (feature off = invisible)' do
        stub_metrics_token(nil)
        get '/api/v1/public/metrics', params: { token: 'anything' }
        expect(response).to have_http_status(:not_found)
      end
    end

    context 'when metrics.token is configured' do
      before { stub_metrics_token('s3cret') }

      it 'responds 401 without a token' do
        get '/api/v1/public/metrics'
        expect(response).to have_http_status(:unauthorized)
      end

      it 'responds 401 with a wrong token' do
        get '/api/v1/public/metrics', headers: { 'X-Metrics-Token' => 'wrong' }
        expect(response).to have_http_status(:unauthorized)
      end

      it 'responds 401 with the correct token as query parameter' do
        get '/api/v1/public/metrics', params: { token: 's3cret' }
        expect(response).to have_http_status(:unauthorized)
      end

      it 'responds 200 with the X-Metrics-Token header' do
        get '/api/v1/public/metrics', headers: { 'X-Metrics-Token' => 's3cret' }
        expect(response).to have_http_status(:ok)
      end

      it 'renders Prometheus text format with the expected gauges', :aggregate_failures do
        create(:person)
        AuditEvent.record(action: 'spec.event')

        get '/api/v1/public/metrics', headers: { 'X-Metrics-Token' => 's3cret' }

        expect(response.media_type).to eq('text/plain')
        body = response.body
        expect(body).to match(/^app_info\{version="[^"]*",tenant="eln"\} 1$/)
        expect(body).to include("db_up 1\n")
        expect(body).to match(/^users_total \d+$/)
        expect(body).to match(/^active_users_24h \d+$/)
        expect(body).to match(/^delayed_jobs_queued \d+$/)
        expect(body).to match(/^delayed_jobs_failed \d+$/)
        expect(body).to match(/^audit_events_total [1-9]\d*$/)
        expect(body).to match(/^storage_used_bytes \d+$/)
      end

      it 'reports db_up 0 and no database gauges when the database is unreachable', :aggregate_failures do
        allow(ActiveRecord::Base.connection).to receive(:select_value).and_call_original
        allow(ActiveRecord::Base.connection).to receive(:select_value).with('SELECT 1')
                                                                      .and_raise(ActiveRecord::ConnectionNotEstablished)

        get '/api/v1/public/metrics', headers: { 'X-Metrics-Token' => 's3cret' }

        expect(response).to have_http_status(:ok)
        body = response.body
        expect(body).to include("db_up 0\n")
        expect(body).not_to match(/^users_total /)
        expect(body).not_to match(/^audit_events_total /)
      end
    end
  end
end
