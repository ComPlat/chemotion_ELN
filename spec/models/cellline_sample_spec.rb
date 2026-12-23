# frozen_string_literal: true

# == Schema Information
#
# Table name: cellline_samples
#
#  id                   :bigint           not null, primary key
#  amount               :bigint
#  ancestry             :string           default("/"), not null
#  contamination        :string
#  deleted_at           :datetime
#  description          :string
#  name                 :string
#  passage              :integer
#  short_label          :string
#  unit                 :string
#  created_at           :datetime         not null
#  updated_at           :datetime         not null
#  cellline_material_id :bigint
#  cellline_sample_id   :bigint
#  user_id              :bigint
#
# Indexes
#
#  index_cellline_samples_on_ancestry  (ancestry) WHERE (deleted_at IS NULL)
#
require 'rails_helper'

RSpec.describe CelllineSample do
  let(:sample) { create(:cellline_sample) }

  context 'when empty cell line sample created' do
    it 'root container exists' do
      expect(sample.container).not_to be_nil
    end
  end

  describe '#analyses' do
    it 'returns the analysis containers of the root container' do
      expect(sample.analyses).not_to be_empty
      expect(sample.analyses.pluck(:container_type)).to all(eq('analysis'))
    end

    it 'returns an empty relation when no container is present' do
      expect(described_class.new.analyses).to be_empty
    end
  end

  describe '#material_name' do
    it 'returns the shared cell line material name' do
      expect(sample.material_name).to eq(sample.cellline_material.name)
    end

    it 'is distinct from the specific sample name' do
      expect(sample.material_name).not_to eq(sample.name)
    end
  end
end
