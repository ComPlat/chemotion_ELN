# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Usecases::ElementGraph::Relations::ResearchPlanLink do
  subject(:finder) { described_class.new }

  let(:sample) { create(:sample) }
  let(:reaction) { create(:reaction) }
  let(:body) do
    [
      { 'id' => 'a', 'type' => 'sample', 'value' => { 'sample_id' => sample.id } },
      { 'id' => 'b', 'type' => 'reaction', 'value' => { 'reaction_id' => reaction.id } },
      { 'id' => 'c', 'type' => 'richtext', 'value' => { 'ops' => [] } },
    ]
  end
  let!(:plan) { create(:research_plan, body: body) }
  let(:sample_key) { "research_plan:#{plan.id}->sample:#{sample.id}:research_plan_sample" }
  let(:reaction_key) { "research_plan:#{plan.id}->reaction:#{reaction.id}:research_plan_reaction" }

  it 'finds linked samples and reactions from a research plan' do
    expect(finder.call('research_plan' => [plan.id]).map(&:key)).to contain_exactly(sample_key, reaction_key)
  end

  it 'finds the research plan from a sample' do
    expect(finder.call('sample' => [sample.id]).map(&:key)).to eq([sample_key])
  end

  it 'finds the research plan from a reaction' do
    expect(finder.call('reaction' => [reaction.id]).map(&:key)).to eq([reaction_key])
  end

  it 'gives one edge when a sample is linked twice' do
    plan.update!(body: body + [{ 'id' => 'd', 'type' => 'sample', 'value' => { 'sample_id' => sample.id } }])
    expect(finder.call('sample' => [sample.id]).map(&:key)).to eq([sample_key])
  end

  it 'returns nothing for a body without links' do
    plan.update!(body: [{ 'id' => 'c', 'type' => 'richtext', 'value' => { 'ops' => [] } }])
    expect(finder.call('research_plan' => [plan.id], 'sample' => [sample.id])).to eq([])
  end

  it 'survives malformed bodies' do
    create(:research_plan, body: { 'not' => 'an array' })
    create(:research_plan, body: [{ 'type' => 'sample', 'value' => { 'sample_id' => 'abc' } }, 'text', nil])
    expect(finder.call('sample' => [sample.id]).map(&:key)).to eq([sample_key])
  end

  it 'ignores soft-deleted research plans' do
    plan.destroy
    expect(finder.call('sample' => [sample.id])).to eq([])
  end

  it 'returns nothing for an empty frontier' do
    expect(finder.call({})).to eq([])
  end

  it 'returns nothing without a query for other node types' do
    expect(count_queries { finder.call('wellplate' => [1]) }).to eq(0)
  end

  it 'uses 1 query' do
    expect(count_queries { finder.call('research_plan' => [plan.id], 'sample' => [sample.id]) }).to eq(1)
  end
end
