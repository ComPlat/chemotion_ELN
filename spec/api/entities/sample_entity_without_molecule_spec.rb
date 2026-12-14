# frozen_string_literal: true

require 'rails_helper'

# POST /api/v1/samples saves a sample that is neither decoupled nor given a molfile or molecule_id
# with molecule_id NULL; the entity is used for every row of the collection's sample list.
describe Entities::SampleEntity do
  let(:sample) { create(:sample) }

  before { sample.update_columns(molecule_id: nil, molfile: nil) } # rubocop:disable Rails/SkipsModelValidations

  it 'represents a sample without a molecule in the list' do
    expect do
      described_class.represent(
        sample.reload,
        detail_levels: { Sample => 10 },
        displayed_in_list: true,
      ).serializable_hash
    end.not_to raise_error
  end
end
