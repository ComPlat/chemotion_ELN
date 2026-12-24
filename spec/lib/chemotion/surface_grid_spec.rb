# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Chemotion::SurfaceGrid do
  let(:grid) { described_class.new(10.0) }

  it 'finds everything within reach of a point, also across cells and below zero', :aggregate_failures do
    grid.add('a', [[9.9, 0.0]])
    grid.add('b', [[-0.1, -9.9]])
    expect(grid.near([19.9, 0.0])).to eq(['a'])
    expect(grid.near([0.0, 0.0])).to eq(%w[a b])
    expect(grid.near([9.9, -10.0])).to eq(%w[a b])
  end

  it 'leaves out what is far away' do
    grid.add('a', [[0.0, 0.0]])
    expect(grid.near([30.0, 0.0])).to eq([])
  end

  it 'returns an item once, in the order in which the items were first added', :aggregate_failures do
    grid.add('a', [[1.0, 1.0], [2.0, 2.0]])
    grid.add('b', [[1.0, 1.0]])
    grid.add('a', [[1.0, 1.0]])
    expect(grid.near([0.0, 0.0])).to eq(%w[a b])
  end

  it 'tells equal items apart, and still finds items that changed', :aggregate_failures do
    first = [1]
    second = [1]
    grid.add(first, [[0.0, 0.0]])
    grid.add(second, [[0.0, 0.0]])
    first << 2
    found = grid.near([0.0, 0.0])
    expect(found.size).to eq(2)
    expect(found.first).to equal(first)
    expect(found.last).to equal(second)
  end
end
