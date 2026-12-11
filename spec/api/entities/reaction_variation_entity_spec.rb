# frozen_string_literal: true

require 'rails_helper'

# A variation stores only what it changes about its reaction (db/schemas/reaction_variations.schema.json).
# Stored data that does not quite fit - rows from before the conversion, missing or empty fields -
# must still serialize.
describe Entities::ReactionVariationEntity do
  subject(:serialized) { described_class.represent(variation).serializable_hash }

  let(:diff) { { _starting_materials: [nil, { _target_amount_value: 2.5 }] } }

  context 'when a row is complete' do
    let(:variation) do
      { id: 'a-uuid', idx: 3, group: [1, 2], analyses: [7], notes: 'note', data: diff }
    end

    it 'exposes the row and its diff as stored' do
      expect(serialized).to eq(id: 'a-uuid', idx: 3, group: [1, 2], analyses: [7], notes: 'note', data: diff)
    end
  end

  context 'when a row lacks its optional fields' do
    let(:variation) { { id: 'a-uuid', idx: nil } }

    it 'serializes it with empty values' do
      expect(serialized).to eq(id: 'a-uuid', idx: 0, group: [], analyses: [], notes: '', data: {})
    end
  end

  context 'when a row still has its id under uuid and its group as an object' do
    let(:variation) { { uuid: 'old-uuid', idx: 1, group: { group: 2, subgroup: 1 }, data: {} } }

    it 'serializes the id and the group the way the client reads them' do
      expect(serialized).to include(id: 'old-uuid', group: [2, 1])
    end
  end

  context 'when a row still holds values the conversion has not turned into a diff' do
    let(:legacy) { { startingMaterials: { '1' => { mass: { value: 1.0, unit: 'g' } } } } }
    let(:variation) { { id: 'a-uuid', idx: 0, data: {}, legacy_data: legacy } }

    it 'exposes them, so that saving the reaction keeps them' do
      expect(serialized[:legacy_data]).to eq(legacy)
    end
  end
end
