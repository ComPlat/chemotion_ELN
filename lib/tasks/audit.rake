# frozen_string_literal: true

namespace :audit do
  desc 'Delete audit events older than audit.retention_days (auth.*: audit.auth_retention_days). DRY_RUN=1 only counts.'
  task prune: :environment do
    dry_run = ENV['DRY_RUN'].present?
    result = AuditPruneJob.perform_now(dry_run: dry_run)

    if dry_run
      puts "audit:prune: #{result[:count]} row(s) older than #{result[:retention_days]}d (#{result[:cutoff]}) " \
           '— dry run, nothing deleted.'
      next
    end

    puts "audit:prune: deleted #{result[:deleted]} row(s) older than #{result[:retention_days]}d (#{result[:cutoff]})."
  end
end
