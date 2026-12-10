# frozen_string_literal: true

require 'rails_helper'

# A variations row written through PUT /api/v1/reactions (variations: [Hash], free form), by an import or by older
# code can carry a product cell without its aux hash. The reaction list and the reaction page both expose the
# variations, so the entity must not raise on such a row.
describe Entities::ReactionVariationEntity do
  subject(:represented) { described_class.represent(row).serializable_hash }

  let(:row) do
    {
      id: 1,
      uuid: 'f0e1d2c3-0000-4000-8000-000000000001',
      properties: {},
      metadata: {},
      products: { '42': { mass: { value: 1.0, unit: 'g' } } },
    }
  end

  it 'represents a product cell without aux' do
    expect { represented }.not_to raise_error
    expect(represented[:products]).to have_key(:'42')
  end
end
