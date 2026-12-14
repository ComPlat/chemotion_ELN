# frozen_string_literal: true

require 'rails_helper'

# rubocop:disable RSpec/MultipleMemoizedHelpers
RSpec.describe Usecases::ElementGraph::Relations::ResearchPlanTable do
  subject(:finder) { described_class.new(access) }

  let(:user) { create(:person) }
  let(:access) { Usecases::ElementGraph::Access.new(user) }
  let(:collection) { create(:collection, user: user) }
  let(:other_collection) { create(:collection, user: create(:person)) }
  let!(:sample) { sample_with_label('SL-1', collection) }
  let!(:reaction) { create(:reaction, collections: [collection]).tap { |r| relabel(r, 'RL-1') } }
  let(:columns) do
    [
      { 'field' => 'c1', 'colId' => 'c1', 'linkType' => 'sample' },
      { 'field' => 'c2', 'colId' => 'c2', 'linkType' => 'reaction' },
      { 'field' => 'c3', 'colId' => 'c3' },
    ]
  end
  let(:rows) { [{ 'c1' => 'SL-1', 'c2' => 'RL-1', 'c3' => 'SL-1' }] }
  let(:body) { [{ 'id' => 'a', 'type' => 'table', 'value' => { 'columns' => columns, 'rows' => rows } }] }
  let!(:plan) { create(:research_plan, body: body) }
  let(:sample_key) { "research_plan:#{plan.id}->sample:#{sample.id}:research_plan_table_sample" }
  let(:reaction_key) { "research_plan:#{plan.id}->reaction:#{reaction.id}:research_plan_table_reaction" }

  def table_field(value)
    { 'type' => 'table', 'value' => value }
  end

  def relabel(element, label)
    element.update_column(:short_label, label) # rubocop:disable Rails/SkipsModelValidations
  end

  def sample_with_label(label, collection)
    create(:sample, collections: [collection]).tap { |s| relabel(s, label) }
  end

  it 'links the sample and reaction of link columns from a research plan' do
    expect(finder.call('research_plan' => [plan.id]).map(&:key)).to contain_exactly(sample_key, reaction_key)
  end

  it 'links nothing for a non-link column with the same text' do
    plan.update!(body: [{ 'type' => 'table', 'value' => { 'columns' => columns, 'rows' => [{ 'c3' => 'SL-1' }] } }])
    expect(finder.call('research_plan' => [plan.id], 'sample' => [sample.id])).to eq([])
  end

  it 'finds the research plan from a sample and from a reaction' do
    expect(finder.call('sample' => [sample.id]).map(&:key)).to eq([sample_key])
    expect(finder.call('reaction' => [reaction.id]).map(&:key)).to eq([reaction_key])
  end

  it 'matches labels exactly, ignoring surrounding blanks only' do
    plan.update!(body: [{ 'type' => 'table', 'value' => { 'columns' => columns,
                                                          'rows' => [{ 'c1' => ' SL-1 ', 'c2' => 'rl-1' }] } }])
    expect(finder.call('research_plan' => [plan.id]).map(&:key)).to eq([sample_key])
    expect(finder.call('sample' => [sample.id]).map(&:key)).to eq([sample_key])
  end

  it 'links nothing for a short label the user cannot read' do
    sample_with_label('SL-2', other_collection)
    plan.update!(body: [{ 'type' => 'table', 'value' => { 'columns' => columns, 'rows' => [{ 'c1' => 'SL-2' }] } }])
    expect(finder.call('research_plan' => [plan.id])).to eq([])
  end

  it 'links nothing for an ambiguous short label' do
    sample_with_label('SL-1', collection)
    expect(finder.call('research_plan' => [plan.id]).map(&:key)).to eq([reaction_key])
    expect(finder.call('sample' => [sample.id])).to eq([])
  end

  it 'ignores an unreadable duplicate of a short label' do
    sample_with_label('SL-1', other_collection)
    expect(finder.call('research_plan' => [plan.id]).map(&:key)).to contain_exactly(sample_key, reaction_key)
  end

  it 'survives malformed bodies' do
    create(:research_plan, body: { 'not' => 'an array' })
    create(:research_plan, body: ['text', nil, { 'type' => 'table' }, { 'type' => 'table', 'value' => 'x' },
                                  table_field('columns' => 'x', 'rows' => 'y'),
                                  table_field('columns' => [nil, 'a', { 'linkType' => 'sample' }], 'rows' => [nil]),
                                  table_field('columns' => columns, 'rows' => [nil, 'r', { 'c1' => 5, 'c2' => [1] }])])
    keys = finder.call('research_plan' => ResearchPlan.pluck(:id), 'sample' => [sample.id]).map(&:key)
    expect(keys).to contain_exactly(sample_key, reaction_key)
  end

  it 'ignores soft-deleted research plans' do
    plan.destroy
    expect(finder.call('sample' => [sample.id])).to eq([])
  end

  it 'returns nothing without access' do
    expect(described_class.new.call('research_plan' => [plan.id])).to eq([])
  end

  it 'returns nothing without a query for an empty frontier or other node types' do
    expect(count_queries { finder.call({}) }).to eq(0)
    expect(count_queries { finder.call('wellplate' => [1]) }).to eq(0)
  end

  it 'uses at most 7 queries regardless of the number of plans and labels' do
    10.times do |i|
      sample_with_label("X-#{i}", collection)
      create(:research_plan, body: [{ 'type' => 'table', 'value' => { 'columns' => columns,
                                                                      'rows' => [{ 'c1' => "X-#{i}" }] } }])
    end
    plan_ids = ResearchPlan.pluck(:id)
    expect(count_queries { finder.call('research_plan' => plan_ids, 'sample' => [sample.id]) }).to be <= 7
    expect(count_queries { finder.call('research_plan' => plan_ids[0..1], 'sample' => [sample.id]) }).to be <= 7
  end
end
# rubocop:enable RSpec/MultipleMemoizedHelpers
