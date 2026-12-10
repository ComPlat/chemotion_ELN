# frozen_string_literal: true

require 'rails_helper'

RSpec.describe AuditPruneJob do
  let!(:old_event) { event_at(400) }
  let!(:recent_event) { event_at(10) }

  around do |example|
    keys = %w[AUDIT__RETENTION_DAYS AUDIT__AUTH_RETENTION_DAYS]
    saved = keys.index_with { |key| ENV.fetch(key, nil) }
    keys.each { |key| ENV.delete(key) }
    example.run
  ensure
    saved.each { |key, value| value.nil? ? ENV.delete(key) : ENV[key] = value }
  end

  def event_at(days_ago, action: 'role.granted')
    event = AuditEvent.record(action: action, actor: :system)
    AuditEvent.where(id: event.id).update_all(created_at: days_ago.days.ago) # rubocop:disable Rails/SkipsModelValidations
    event
  end

  it 'deletes only rows older than the default 365-day window', :aggregate_failures do
    described_class.perform_now

    expect(AuditEvent.exists?(old_event.id)).to be false
    expect(AuditEvent.exists?(recent_event.id)).to be true
  end

  it 'records an audit.pruned system event with the count', :aggregate_failures do
    described_class.perform_now

    event = AuditEvent.where(action: 'audit.pruned').last
    expect(event.actor_type).to eq('system')
    expect(event.metadata['deleted']).to eq(1)
    expect(event.metadata['retention_days']).to eq(365)
  end

  it 'takes the retention window from AUDIT__RETENTION_DAYS', :aggregate_failures do
    ENV['AUDIT__RETENTION_DAYS'] = '5'

    described_class.perform_now

    expect(AuditEvent.exists?(recent_event.id)).to be false
    expect(AuditEvent.where(action: 'audit.pruned').last.metadata['retention_days']).to eq(5)
  end

  # A typo in the operator's ENV must not wipe the audit trail.
  context 'with a retention window below 1 day' do
    %w[0 -1].each do |days|
      it "refuses AUDIT__RETENTION_DAYS=#{days} and deletes nothing", :aggregate_failures do
        ENV['AUDIT__RETENTION_DAYS'] = days

        expect { described_class.perform_now }.to raise_error(ArgumentError, /at least 1 day/)
        expect(AuditEvent.where(id: [old_event.id, recent_event.id]).count).to eq(2)
        expect(AuditEvent.where(action: 'audit.pruned')).not_to exist
      end
    end

    it 'refuses AUDIT__AUTH_RETENTION_DAYS=0 and deletes nothing', :aggregate_failures do
      ENV['AUDIT__AUTH_RETENTION_DAYS'] = '0'

      expect { described_class.perform_now }.to raise_error(ArgumentError, /auth_retention_days: 0/)
      expect(AuditEvent.where(id: [old_event.id, recent_event.id]).count).to eq(2)
    end
  end

  # auth.* rows (failed logins) are kept 30 days.
  describe 'auth.* events' do
    let!(:old_failed_login) { event_at(31, action: 'auth.login_failed') }
    let!(:recent_failed_login) { event_at(29, action: 'auth.login_failed') }
    let!(:old_role_event) { event_at(31) }

    it 'deletes them after 30 days and keeps other rows of the same age', :aggregate_failures do
      described_class.perform_now

      expect(AuditEvent.exists?(old_failed_login.id)).to be false
      expect(AuditEvent.exists?(recent_failed_login.id)).to be true
      expect(AuditEvent.exists?(old_role_event.id)).to be true
    end

    it 'takes their window from AUDIT__AUTH_RETENTION_DAYS', :aggregate_failures do
      ENV['AUDIT__AUTH_RETENTION_DAYS'] = '20'

      result = described_class.perform_now

      expect(AuditEvent.exists?(recent_failed_login.id)).to be false
      expect(result[:auth_retention_days]).to eq(20)
    end
  end
end
