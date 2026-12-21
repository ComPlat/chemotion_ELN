# frozen_string_literal: true

module Chemotion
  # Per-tenant operational metrics in Prometheus text format, hand-rolled: a few gauges do not justify a client gem.
  # Public path, but token-gated: 404 while metrics.token is unset (a disabled feature stays invisible),
  # otherwise the scraper must send the token as X-Metrics-Token.
  class MetricsAPI < Grape::API
    format :txt
    content_type :txt, 'text/plain'

    helpers do
      def prometheus_body
        version = Chemotion::Application.config.version['version'].to_s.gsub('"', '\"')
        tenant = Tenant.identifier
        db_up = database_ready?
        lines = [
          '# TYPE app_info gauge',
          %(app_info{version="#{version}",tenant="#{tenant}"} 1),
          '# TYPE db_up gauge',
          "db_up #{db_up ? 1 : 0}",
        ]
        lines.concat(database_metrics) if db_up
        "#{lines.join("\n")}\n"
      end

      def database_ready?
        ActiveRecord::Base.connection.select_value('SELECT 1') == 1
      rescue ActiveRecord::ConnectionNotEstablished, ActiveRecord::StatementInvalid, PG::Error
        false
      end

      # Cheap COUNT/SUM queries only — this endpoint is scraped periodically.
      def database_metrics
        [
          "users_total #{Person.count}",
          "active_users_24h #{User.where(current_sign_in_at: 24.hours.ago..).count}",
          "delayed_jobs_queued #{Delayed::Job.where(failed_at: nil).count}",
          "delayed_jobs_failed #{Delayed::Job.where.not(failed_at: nil).count}",
          "audit_events_total #{AuditEvent.count}",
          "storage_used_bytes #{User.sum(:used_space).to_i}",
        ]
      end

      def metrics_token_supplied
        headers['X-Metrics-Token'].presence
      end
    end

    namespace :public do
      desc 'Prometheus metrics (active only when metrics.token is configured)'
      get :metrics do
        configured = AppConfig.get('metrics.token')
        error!('404 Not Found', 404) if configured.blank?

        supplied = metrics_token_supplied
        unless supplied && ActiveSupport::SecurityUtils.secure_compare(supplied, configured)
          error!('401 Unauthorized', 401)
        end

        prometheus_body
      end
    end
  end
end
