# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Usecases::ElementGraph::Relations::GenericElementLink do
  subject(:finder) { described_class.new }

  let(:element) { create(:element) }
  let(:sample) { create(:sample) }
  let(:wellplate) { create(:wellplate) }
  let(:sample_key) { "element:#{element.id}->sample:#{sample.id}:generic_sample" }
  let(:wellplate_key) { "element:#{element.id}->wellplate:#{wellplate.id}:generic_wellplate" }

  before do
    Labimotion::ElementsSample.create!(element_id: element.id, sample_id: sample.id)
    Labimotion::ElementsWellplate.create!(element_id: element.id, wellplate_id: wellplate.id)
  end

  def keys(edges)
    edges.map(&:key)
  end

  it 'finds the sample and wellplate from the element' do
    expect(keys(finder.call('element' => [element.id]))).to contain_exactly(sample_key, wellplate_key)
  end

  it 'finds the element from the sample' do
    expect(keys(finder.call('sample' => [sample.id]))).to eq([sample_key])
  end

  it 'finds the element from the wellplate' do
    expect(keys(finder.call('wellplate' => [wellplate.id]))).to eq([wellplate_key])
  end

  it 'does not duplicate edges when both ends are in the frontier' do
    edges = finder.call('element' => [element.id], 'sample' => [sample.id], 'wellplate' => [wellplate.id])
    expect(keys(edges)).to contain_exactly(sample_key, wellplate_key)
  end

  it 'ignores soft-deleted links' do
    Labimotion::ElementsSample.find_by(sample_id: sample.id).destroy
    Labimotion::ElementsWellplate.find_by(wellplate_id: wellplate.id).destroy
    expect(finder.call('element' => [element.id])).to eq([])
  end

  it 'returns nothing for an empty frontier' do
    expect(finder.call({})).to eq([])
    expect(finder.call('reaction' => [1])).to eq([])
  end

  it 'uses 2 queries' do
    expect(count_queries { finder.call('element' => [element.id], 'sample' => [sample.id]) }).to eq(2)
  end
end
