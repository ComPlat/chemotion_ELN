# frozen_string_literal: true

# Append-only audit trail (who changed or accessed what), deliberately NOT paranoid: an audit trail that can be
# soft-deleted is not one. Guest events use actor_type 'guest' and a nil actor_id (guests have no users row).
# == Schema Information
#
# Table name: audit_events
#
#  id           :bigint           not null, primary key
#  action       :string           not null
#  actor_type   :string           not null
#  metadata     :jsonb            not null
#  subject_type :string
#  created_at   :datetime         not null
#  actor_id     :integer
#  subject_id   :integer
#
# Indexes
#
#  index_audit_events_on_action                       (action)
#  index_audit_events_on_actor_id                     (actor_id)
#  index_audit_events_on_actor_type                   (actor_type)
#  index_audit_events_on_created_at                   (created_at)
#  index_audit_events_on_subject_type_and_subject_id  (subject_type,subject_id)
#
class AuditEvent < ApplicationRecord
  ACTOR_TYPES = %w[user guest system].freeze

  validates :action, presence: true
  validates :actor_type, presence: true, inclusion: { in: ACTOR_TYPES }

  def readonly?
    !new_record?
  end

  class << self
    # Never raises into the caller: audit must not break the business flow.
    # actor: User, user id, :system, :guest or nil (unknown human, e.g. a failed login);
    # subject: record, [type, id] or nil; meta: Hash (jsonb), metadata['tenant'] is stamped in.
    def record(action:, actor: nil, subject: nil, meta: {})
      create!(
        action: action,
        metadata: metadata_with_tenant(meta),
        **actor_attributes(actor),
        **subject_attributes(subject),
      )
    rescue StandardError => e
      Rails.logger.warn("AuditEvent.record failed (action=#{action}): #{e.class}: #{e.message}")
      nil
    end

    # A failed sign-in, with the account the login named (nil if there is none, and
    # nothing of the typed input).
    def record_failed_login(login)
      actor = login.presence && User.find_for_authentication(login: login)
      record(action: 'auth.login_failed', actor: actor)
    end

    private

    def metadata_with_tenant(meta)
      meta = meta.presence || {}
      tenant = Tenant.identifier
      tenant ? meta.merge(tenant: tenant) : meta
    end

    def actor_attributes(actor)
      case actor
      when User then { actor_id: actor.id, actor_type: 'user' }
      when Integer then { actor_id: actor, actor_type: 'user' }
      when :system then { actor_id: nil, actor_type: 'system' }
      when :guest then { actor_id: nil, actor_type: 'guest' }
      when nil then { actor_id: nil, actor_type: 'user' }
      else raise ArgumentError, "unsupported actor: #{actor.inspect}"
      end
    end

    def subject_attributes(subject)
      case subject
      when ActiveRecord::Base then { subject_type: subject.class.name, subject_id: subject.id }
      when Array then { subject_type: subject[0].to_s, subject_id: subject[1] }
      when nil then {}
      else raise ArgumentError, "unsupported subject: #{subject.inspect}"
      end
    end
  end
end
