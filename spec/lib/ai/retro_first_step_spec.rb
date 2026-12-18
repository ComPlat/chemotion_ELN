# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Ai::RetroFirstStep do
  let(:options) do
    [{ 'smiles' => 'CC(=O)O.CCO', 'plausibility' => 0.9, 'rank' => 1, 'rms_molwt' => 60.0,
       'necessary_reagent' => '', 'templates' => %w[t1] },
     { 'smiles' => 'CC(=O)Cl.CCO', 'plausibility' => 0.8, 'rank' => 2, 'rms_molwt' => 70.0,
       'necessary_reagent' => '', 'templates' => %w[t2] }]
  end

  before do
    post_response = instance_double(HTTParty::Response, body: { 'task_id' => 'abc-1' }.to_json)
    allow(Ai::InferenceClient).to receive_messages(
      request: post_response, get_json: { 'complete' => true, 'output' => options },
    )
  end

  describe '.trees' do
    it 'turns each option into a reaction under the target, with its starting materials as leaves' do
      tree = described_class.trees('CC(=O)OCC').first

      expect(tree['smiles']).to eq('CC(=O)OCC')
      expect(tree['children'].first).to include('smiles' => 'CC(=O)O.CCO>>CC(=O)OCC', 'rank' => 1, 'tforms' => %w[t1])
      expect(tree['children'].first['children'].pluck('smiles')).to eq(%w[CC(=O)O CCO])
    end

    it 'drops options that contain the molecule to avoid' do
      tree = described_class.trees('CC(=O)OCC', avoid: 'CC(=O)Cl').first

      expect(tree['children'].pluck('rank')).to eq([1])
    end

    it 'returns no tree when ASKCOS gives no options' do
      allow(Ai::InferenceClient).to receive(:get_json).and_return('complete' => true, 'output' => [])

      expect(described_class.trees('CCO')).to eq([])
    end

    it 'returns no tree when the task fails or the service is unreachable' do
      allow(Ai::InferenceClient).to receive(:get_json).and_return('failed' => true)
      expect(described_class.trees('CCO')).to eq([])

      allow(Ai::InferenceClient).to receive(:request).and_raise(Errno::ECONNREFUSED)
      expect(described_class.trees('CCO')).to eq([])
    end
  end
end
