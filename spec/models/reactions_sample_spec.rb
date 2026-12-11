# frozen_string_literal: true

# == Schema Information
#
# Table name: reactions_samples
#
#  id                          :integer          not null, primary key
#  coefficient                 :float            default(1.0)
#  conversion_rate             :float
#  deleted_at                  :datetime
#  equivalent                  :float
#  gas_phase_data              :jsonb
#  gas_type                    :integer          default("off")
#  position                    :integer
#  reference                   :boolean
#  show_label                  :boolean          default(FALSE), not null
#  type                        :string
#  waste                       :boolean          default(FALSE)
#  weight_percentage           :float
#  weight_percentage_reference :boolean          default(FALSE)
#  created_at                  :datetime
#  updated_at                  :datetime
#  reaction_id                 :integer
#  sample_id                   :integer
#
# Indexes
#
#  index_reactions_samples_on_live_sample_id  (sample_id) UNIQUE WHERE (deleted_at IS NULL)
#  index_reactions_samples_on_reaction_id     (reaction_id)
#  index_reactions_samples_on_sample_id       (sample_id)
#  index_reactions_samples_on_sample_id_type  (sample_id,type)
#
require 'rails_helper'

RSpec.describe ReactionsSample do
  describe 'coefficient default' do
    it 'sets a missing coefficient to 1' do
      reactions_sample = create(:reactions_reactant_sample, coefficient: nil)

      expect(reactions_sample.reload.coefficient).to eq(1.0)
    end

    it 'sets a zero coefficient to 1' do
      reactions_sample = create(:reactions_reactant_sample, coefficient: 0)

      expect(reactions_sample.reload.coefficient).to eq(1.0)
    end

    it 'keeps a positive coefficient' do
      reactions_sample = create(:reactions_reactant_sample, coefficient: 2.5)

      expect(reactions_sample.reload.coefficient).to eq(2.5)
    end
  end
end
