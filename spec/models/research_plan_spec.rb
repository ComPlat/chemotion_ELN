# frozen_string_literal: true

# == Schema Information
#
# Table name: research_plans
#
#  id          :integer          not null, primary key
#  body        :jsonb
#  created_by  :integer          not null
#  deleted_at  :datetime
#  name        :string           not null
#  short_label :string
#  created_at  :datetime         not null
#  updated_at  :datetime         not null
#
require 'rails_helper'

RSpec.describe ResearchPlan, type: :model do
  describe 'creation' do
    let(:research_plan) { create(:research_plan) }

    it 'is possible to create a valid research plan' do
      expect(research_plan.valid?).to be(true)
    end

    it 'is invalid if name is blank' do
      research_plan.name = nil
      expect(research_plan.valid?).to be(false)
    end

    it 'is invalid if creator is blank' do
      research_plan.creator = nil
      expect(research_plan.valid?).to be(false)
    end

    it 'has correct short label' do
      expected_label = "#{research_plan.creator.name_abbreviation}-RP1"
      expect(research_plan.short_label).to eq(expected_label)
    end
  end

  # POST /api/v1/research_plans takes body as optional, so a plan can be saved with body NULL.
  describe '#svg_files' do
    let(:research_plan) { create(:research_plan) }

    it 'lists no svg files for a plan without a body' do
      research_plan.update_column(:body, nil) # rubocop:disable Rails/SkipsModelValidations
      expect(research_plan.reload.svg_files).to eq([])
    end

    # PUT /api/v1/research_plans takes body as an Array of anything: null entries and fields without a value.
    it 'lists the svg files of a body with null entries and ketcher fields without a value' do
      research_plan.update_column(:body, [ # rubocop:disable Rails/SkipsModelValidations
        nil,
        { 'id' => 'f1', 'type' => 'ketcher', 'value' => nil },
        { 'id' => 'f2', 'type' => 'ketcher', 'value' => { 'svg_file' => 'k.svg' } },
      ])
      expect(research_plan.reload.svg_files).to eq(['k.svg'])
    end
  end
end
