# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Auditable do
  let(:user) { create(:person) }

  it 'records an audit event with the given attributes', :aggregate_failures do
    auditor = Class.new { include Auditable }.new

    expect { auditor.audit!('test.done', actor: user, subject: user, meta: { a: 1 }) }
      .to change(AuditEvent, :count).by(1)
    expect(AuditEvent.order(:id).last)
      .to have_attributes(action: 'test.done', actor_id: user.id, subject_id: user.id)
  end

  it 'takes the actor from current_user where it exists (Grape endpoints)' do
    endpoint = Class.new do
      include Auditable
      attr_accessor :current_user
    end.new
    endpoint.current_user = user

    endpoint.audit!('test.done')

    expect(AuditEvent.order(:id).last).to have_attributes(actor_id: user.id)
  end

  it 'never raises into the caller' do
    expect { Class.new { include Auditable }.new.audit!(nil) }.not_to raise_error
  end
end
