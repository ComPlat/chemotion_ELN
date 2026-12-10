# frozen_string_literal: true

# == Schema Information
#
# Table name: residues
#
#  id           :integer          not null, primary key
#  custom_info  :hstore
#  residue_type :string
#  created_at   :datetime         not null
#  updated_at   :datetime         not null
#  sample_id    :integer
#
# Indexes
#
#  index_residues_on_sample_id  (sample_id)
#
require 'rails_helper'

RSpec.describe Residue do
  describe 'validation' do
    it 'accepts a polymer residue whose loading is not set yet' do
      residue = described_class.new(
        residue_type: 'polymer',
        custom_info: { 'formula' => 'CH', 'loading' => nil, 'loading_type' => 'external', 'external_loading' => '0.0' },
      )

      expect(residue).to be_valid
    end

    it 'persists the loading as a string' do
      residue = create(:residue)

      expect(residue.reload.custom_info['loading']).to eq('2')
    end
  end
end
