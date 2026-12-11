# frozen_string_literal: true

# audit!(action, ...) for models and Grape endpoints; like AuditEvent.record it never raises into the caller.
module Auditable
  extend ActiveSupport::Concern

  def audit!(action, actor: audit_actor, subject: nil, meta: {})
    AuditEvent.record(action: action, actor: actor, subject: subject, meta: meta)
  end

  private

  def audit_actor
    current_user if respond_to?(:current_user)
  end
end
