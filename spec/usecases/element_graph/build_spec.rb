# frozen_string_literal: true

require 'rails_helper'

# rubocop:disable RSpec/MultipleMemoizedHelpers, RSpec/MultipleExpectations
RSpec.describe Usecases::ElementGraph::Build do
  let(:user) { create(:person) }
  let(:collection) { create(:collection, user: user) }
  let(:other_owner) { create(:person) }
  let(:foreign_collection) { create(:collection, user: other_owner) }

  let(:sample_a) { create(:sample, collections: [collection]) }
  let(:reaction) { create(:reaction, collections: [collection]) }
  let(:sample_b) { create(:sample, collections: [collection]) }
  let(:sample_c) { create(:sample, parent: sample_b, collections: [collection]) }
  let(:wellplate) { create(:wellplate, collections: [collection]) }
  let(:plan) do
    body = [{ 'id' => 'a', 'type' => 'sample', 'value' => { 'sample_id' => sample_b.id } }]
    create(:research_plan, body: body, collections: [collection])
  end
  let(:literature) { create(:literature) }

  def key(type, record)
    "#{type}:#{record.id}"
  end

  def build(element = sample_a, radius: 5)
    described_class.new(user: user, element: element, radius: radius).perform!
  end

  def node_keys(result)
    result[:nodes].map { |node| node[:id] }
  end

  before do
    create(:literal, user: user, literature: literature, element: sample_a)
    create(:reactions_starting_material_sample, reaction: reaction, sample: sample_a)
    create(:reactions_product_sample, reaction: reaction, sample: sample_b)
    create(:well, wellplate: wellplate, sample: sample_c, position_x: 1, position_y: 1)
    plan
  end

  it 'returns only the root and its neighbours at radius 1' do
    result = build(radius: 1)
    expect(node_keys(result))
      .to eq([key('sample', sample_a), key('literature', literature), key('reaction', reaction)])
    expect(result).to include(root: key('sample', sample_a), radius: 1, truncated: false)
  end

  it 'finds the whole chain at radius 5 with the BFS depth of every node' do
    result = build
    depths = result[:nodes].to_h { |node| [node[:id], node[:depth]] }
    expect(depths).to eq(
      key('sample', sample_a) => 0,
      key('literature', literature) => 1,
      key('reaction', reaction) => 1,
      key('sample', sample_b) => 2,
      key('research_plan', plan) => 3,
      key('sample', sample_c) => 3,
      key('wellplate', wellplate) => 4,
    )
    expect(result[:truncated]).to be false
  end

  it 'returns sorted nodes and edges with the contract fields' do
    result = build
    expect(result[:nodes].map { |n| [n[:depth], n[:type], n[:element_id]] }).to eq(
      result[:nodes].map { |n| [n[:depth], n[:type], n[:element_id]] }.sort,
    )
    expect(result[:edges].map { |e| e[:id] }).to eq(result[:edges].map { |e| e[:id] }.sort)
    expect(result[:edges]).to include(
      id: "sample:#{sample_a.id}->reaction:#{reaction.id}:starting_material",
      source: key('sample', sample_a), target: key('reaction', reaction), relation: 'starting_material'
    )
    expect(result[:edges].size).to eq(6)
  end

  it 'is stable between runs' do
    first = build
    expect(build).to eq(first)
  end

  it 'does not expand nodes at the radius, so edges between them are not shown' do
    result = build(radius: 3)
    expect(node_keys(result)).not_to include(key('wellplate', wellplate))
    expect(result[:edges].map { |e| e[:id] }).not_to include(a_string_including('wellplate'))
  end

  it 'can start from any node type' do
    result = build(wellplate, radius: 5)
    expect(result[:root]).to eq(key('wellplate', wellplate))
    expect(node_keys(result)).to include(key('sample', sample_a), key('literature', literature))
  end

  context 'with a sample shared at detail level 0' do
    before do
      sample_b.collections = [foreign_collection]
      create(:collection_share, collection: foreign_collection, shared_with: user, sample_detail_level: 0)
    end

    it 'shows it as restricted and does not expand it' do
      result = build
      restricted = result[:nodes].find { |node| node[:id] == key('sample', sample_b) }
      expect(restricted).to include(restricted: true, name: nil, depth: 2)
      expect(node_keys(result)).not_to include(key('sample', sample_c), key('research_plan', plan))
      expect(result[:edges].map { |e| e[:id] })
        .to include("reaction:#{reaction.id}->sample:#{sample_b.id}:product")
    end
  end

  it 'cuts the chain at a reaction the user cannot read' do
    reaction.collections = [foreign_collection]
    result = build
    expect(node_keys(result)).to contain_exactly(key('sample', sample_a), key('literature', literature))
    expect(result[:edges].map { |e| e[:relation] }).to eq(['reference'])
  end

  it 'leaves out elements of other users that are not shared' do
    plan.collections = [foreign_collection]
    expect(node_keys(build)).not_to include(key('research_plan', plan))
  end

  context 'with MAX_NODES stubbed to 3' do
    before { stub_const("#{described_class}::MAX_NODES", 3) }

    it 'truncates deterministically and drops edges to dropped nodes' do
      result = build
      expect(result[:truncated]).to be true
      expect(node_keys(result))
        .to eq([key('sample', sample_a), key('literature', literature), key('reaction', reaction)])
      expect(result[:edges].size).to eq(2)
    end
  end

  it 'is not truncated when the limit is exactly reached' do
    stub_const("#{described_class}::MAX_NODES", 7)
    result = build
    expect(result[:nodes].size).to eq(7)
    expect(result[:truncated]).to be false
  end

  it 'terminates on a cycle and keeps the edges that close it' do
    plan.update!(body: plan.body + [{ 'id' => 'b', 'type' => 'sample', 'value' => { 'sample_id' => sample_c.id } }])
    result = build
    expect(result[:nodes].size).to eq(7)
    expect(result[:edges].map { |e| e[:id] }).to include(
      "sample:#{sample_b.id}->sample:#{sample_c.id}:split",
      "research_plan:#{plan.id}->sample:#{sample_b.id}:research_plan_sample",
      "research_plan:#{plan.id}->sample:#{sample_c.id}:research_plan_sample",
    )
  end

  it 'maps a generic element root to the element type' do
    element = Labimotion::Element.new
    element.id = 4711
    allow_any_instance_of(Usecases::ElementGraph::Access).to receive(:full_detail?).and_return(false) # rubocop:disable RSpec/AnyInstance
    expect(build(element, radius: 2)).to include(root: 'element:4711', nodes: [])
  end

  it 'stays within the query budget for the full fixture at radius 5' do
    build # warm up caches
    queries = count_queries { build }
    puts "element graph full fixture queries: #{queries}" # rubocop:disable Rails/Output
    expect(queries).to be <= 80
  end
end
# rubocop:enable RSpec/MultipleMemoizedHelpers, RSpec/MultipleExpectations
