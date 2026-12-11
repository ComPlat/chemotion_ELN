# frozen_string_literal: true

class AuditPruneJob < ApplicationJob
  queue_as :audit_prune

  # auth.* rows (failed logins) have their own, shorter window.
  def perform(dry_run: false)
    config = AppConfig.new
    days = config.get_value('audit.retention_days')
    auth_days = config.get_value('audit.auth_retention_days')
    check_retention!(days, auth_days)
    cutoff = days.days.ago
    scope = AuditEvent.where(created_at: ...cutoff)
                      .or(AuditEvent.where('action LIKE ?', 'auth.%').where(created_at: ...auth_days.days.ago))
    result = { retention_days: days, auth_retention_days: auth_days, cutoff: cutoff }
    return result.merge(count: scope.count, deleted: 0) if dry_run

    deleted = scope.delete_all
    AuditEvent.record(action: 'audit.pruned', actor: :system,
                      meta: { retention_days: days, auth_retention_days: auth_days, deleted: deleted,
                              cutoff: cutoff.iso8601 })
    result.merge(count: deleted, deleted: deleted)
  end

  private

  # 0 or a negative window would delete the whole audit trail, so the job refuses loudly instead.
  def check_retention!(days, auth_days)
    return if days.positive? && auth_days.positive?

    raise ArgumentError, 'audit retention must be at least 1 day ' \
                         "(retention_days: #{days}, auth_retention_days: #{auth_days}); nothing deleted"
  end
end
