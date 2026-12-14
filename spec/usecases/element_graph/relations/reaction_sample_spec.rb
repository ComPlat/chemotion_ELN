# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Usecases::ElementGraph::Relations::ReactionSample do
  subject(:finder) { described_class.new }

  let(:reaction) { create(:reaction) }
  let(:sample) { create(:sample) }

  {
    reactions_starting_material_sample: ['starting_material', :sample_to_reaction],
    reactions_reactant_sample: ['reactant', :sample_to_reaction],
    reactions_solvent_sample: ['solvent', :sample_to_reaction],
    reactions_purification_solvent_sample: ['purification_solvent', :sample_to_reaction],
    reactions_product_sample: ['product', :reaction_to_sample],
  }.each do |factory_name, (relation, direction)|
    it "maps #{factory_name} to #{relation}" do
      create(factory_name, reaction: reaction, sample: sample)
      expected = if direction == :sample_to_reaction
                   "sample:#{sample.id}->reaction:#{reaction.id}:#{relation}"
                 else
                   "reaction:#{reaction.id}->sample:#{sample.id}:#{relation}"
                 end
      expect(finder.call('sample' => [sample.id]).map(&:key)).to eq([expected])
    end
  end

  context 'with a starting material and a product' do
    let(:product) { create(:sample) }

    before do
      create(:reactions_starting_material_sample, reaction: reaction, sample: sample)
      create(:reactions_product_sample, reaction: reaction, sample: product)
    end

    it 'finds the reactions of a sample' do
      expect(finder.call('sample' => [sample.id]).map(&:key))
        .to eq(["sample:#{sample.id}->reaction:#{reaction.id}:starting_material"])
    end

    it 'finds the samples of a reaction' do
      expect(finder.call('reaction' => [reaction.id]).map(&:key)).to contain_exactly(
        "sample:#{sample.id}->reaction:#{reaction.id}:starting_material",
        "reaction:#{reaction.id}->sample:#{product.id}:product",
      )
    end

    it 'ignores a soft-deleted link' do
      ReactionsSample.find_by(sample_id: sample.id).destroy
      expect(finder.call('sample' => [sample.id])).to eq([])
    end

    it 'skips unknown link types' do
      ReactionsSample.find_by(sample_id: sample.id).update_column(:type, 'ReactionsSample') # rubocop:disable Rails/SkipsModelValidations
      expect(finder.call('sample' => [sample.id])).to eq([])
    end

    it 'uses 1 query' do
      expect(count_queries { finder.call('sample' => [sample.id], 'reaction' => [reaction.id]) }).to eq(1)
    end

    it 'returns nothing for an empty frontier without querying' do
      expect(count_queries { expect(finder.call({})).to eq([]) }).to eq(0)
    end
  end
end
