# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Usecases::ElementGraph::Relations::WellplateSample do
  subject(:finder) { described_class.new }

  let(:wellplate) { create(:wellplate) }
  let(:sample) { create(:sample) }
  let(:expected) { "sample:#{sample.id}->wellplate:#{wellplate.id}:well" }

  before { create(:well, wellplate: wellplate, sample: sample, position_x: 1, position_y: 1) }

  it 'finds the wellplate from a sample' do
    expect(finder.call('sample' => [sample.id]).map(&:key)).to eq([expected])
  end

  it 'finds the sample from a wellplate' do
    expect(finder.call('wellplate' => [wellplate.id]).map(&:key)).to eq([expected])
  end

  it 'ignores empty wells' do
    create(:well, wellplate: wellplate, sample: nil, position_x: 2, position_y: 1)
    expect(finder.call('wellplate' => [wellplate.id]).map(&:key)).to eq([expected])
  end

  it 'gives one edge for a sample in two wells of one plate' do
    create(:well, wellplate: wellplate, sample: sample, position_x: 2, position_y: 1)
    expect(finder.call('sample' => [sample.id]).map(&:key)).to eq([expected])
  end

  it 'ignores soft-deleted wells' do
    Well.find_by(sample_id: sample.id).destroy
    expect(finder.call('sample' => [sample.id])).to eq([])
  end

  it 'returns nothing for an empty frontier' do
    expect(finder.call({})).to eq([])
  end

  it 'uses 1 query' do
    expect(count_queries { finder.call('sample' => [sample.id], 'wellplate' => [wellplate.id]) }).to eq(1)
  end
end
