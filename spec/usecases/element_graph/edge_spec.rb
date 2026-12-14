# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Usecases::ElementGraph::Edge do
  subject(:edge) do
    described_class.new(source_type: 'sample', source_id: 12, target_type: 'reaction', target_id: 7,
                        relation: 'starting_material')
  end

  it 'builds the node keys' do
    expect(edge.source_key).to eq('sample:12')
    expect(edge.target_key).to eq('reaction:7')
  end

  it 'builds the edge id' do
    expect(edge.key).to eq('sample:12->reaction:7:starting_material')
  end
end
