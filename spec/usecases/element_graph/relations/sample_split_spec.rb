# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Usecases::ElementGraph::Relations::SampleSplit do
  subject(:finder) { described_class.new }

  let(:parent) { create(:sample) }
  let(:child) { create(:sample, parent: parent) }
  let(:grandchild) { create(:sample, parent: child) }

  def keys(edges)
    edges.map(&:key)
  end

  before { grandchild }

  it 'finds the child from the parent' do
    expect(keys(finder.call('sample' => [parent.id]))).to eq(["sample:#{parent.id}->sample:#{child.id}:split"])
  end

  it 'finds the parent from the child, and the grandchild only at the next level' do
    expect(keys(finder.call('sample' => [child.id]))).to contain_exactly(
      "sample:#{parent.id}->sample:#{child.id}:split",
      "sample:#{child.id}->sample:#{grandchild.id}:split",
    )
    expect(keys(finder.call('sample' => [parent.id]))).not_to include(match(/#{grandchild.id}/))
  end

  it 'does not duplicate an edge when both ends are in the frontier' do
    expect(keys(finder.call('sample' => [parent.id, child.id]))).to contain_exactly(
      "sample:#{parent.id}->sample:#{child.id}:split",
      "sample:#{child.id}->sample:#{grandchild.id}:split",
    )
  end

  it 'ignores soft-deleted children' do
    grandchild.destroy
    expect(keys(finder.call('sample' => [child.id]))).to eq(["sample:#{parent.id}->sample:#{child.id}:split"])
  end

  it 'returns nothing for an empty frontier' do
    expect(finder.call({})).to eq([])
    expect(finder.call('sample' => [])).to eq([])
  end

  it 'returns nothing for a sample without splits' do
    expect(finder.call('sample' => [create(:sample).id])).to eq([])
  end

  it 'uses at most 2 queries' do
    expect(count_queries { finder.call('sample' => [parent.id, child.id]) }).to be <= 2
  end
end
