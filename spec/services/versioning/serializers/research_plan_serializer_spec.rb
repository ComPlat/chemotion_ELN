# frozen_string_literal: true

require 'rails_helper'

# PUT /research_plans takes body as an Array of anything, so it can hold null entries, and a field stored as sent can
# have no value.
RSpec.describe Versioning::Serializers::ResearchPlanSerializer do
  let(:user) { create(:person) }
  let(:research_plan) { create(:research_plan, creator: user) }

  def body_versions
    record = ResearchPlan.with_log_data.find(research_plan.id)
    described_class.call(record, ['Research plan']).filter_map { |entry| entry[:changes]['body'] }
  end

  it 'serializes the versions of a body that holds null entries' do
    as_request do
      research_plan.update!(body: [nil, { 'id' => 'f1', 'type' => 'sample', 'value' => nil }])
    end

    new_value = body_versions.last[:new_value]
    expect(new_value.flatten.pluck(:title)).to eq(['Sample'])
  end
end
