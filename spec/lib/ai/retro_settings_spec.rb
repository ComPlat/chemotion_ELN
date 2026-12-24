# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Ai::RetroSettings do
  describe '.options' do
    it 'keeps values inside the allowed ranges and rounds them' do
      options = described_class.options(max_ppg: 99_999, expansion_time: '5', max_depth: 3.6, max_branching: 25)

      expect(options).to eq(max_ppg: 1000, expansion_time: 10, max_depth: 4, max_branching: 25)
    end

    it 'ignores settings it does not know and blank values' do
      expect(described_class.options(max_ppg: '', filter_threshold: 0.9, 'max_depth' => 2)).to eq(max_depth: 2)
    end

    it 'passes one SMILES to avoid' do
      expect(described_class.options(forbidden_molecule: ' C#CCN ')).to eq(forbidden_molecules: 'C#CCN')
    end

    it 'drops anything that is not a SMILES' do
      expect(described_class.options(forbidden_molecule: 'CCO&max_ppg=1')).to eq({})
    end
  end
end
