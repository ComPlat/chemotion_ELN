# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Ai::Forwardinf do
  describe '.svg' do
    let(:drawing) { Base64.decode64(described_class.svg('O=C(O)c1ccccc1')) }

    it 'returns a Base64-encoded SVG drawn locally' do
      expect(drawing).to include('<svg')
    end

    it 'crops the drawing to the molecule instead of the square frame' do
      expect(drawing).not_to include('viewBox="0 0 100 100"')
      expect(drawing).not_to include('width="200px"')
    end
  end

  describe '.retro' do
    it 'sends the defaults plus the changed settings to the tree builder' do
      allow(Ai::InferenceClient).to receive(:get_json).and_return('trees' => [], 'request' => {})
      allow(Ai::RetroFirstStep).to receive(:trees).and_return([])

      described_class.retro('CCO', max_ppg: 50)

      expect(Ai::InferenceClient).to have_received(:get_json).with(
        '/api/treebuilder/', hash_including(query: hash_including(smiles: 'CCO', max_ppg: 50, max_depth: 4))
      )
    end

    it 'falls back to the first steps when the tree has no reactions, and says so' do
      first_step = [{ 'smiles' => 'CCO', 'children' => [{ 'smiles' => 'C>>CCO', 'children' => [] }] }]
      allow(Ai::InferenceClient).to receive(:get_json).and_return('trees' => [], 'request' => {})
      allow(Ai::RetroFirstStep).to receive(:trees).with('CCO', avoid: nil).and_return(first_step)
      allow(described_class).to receive_messages(svg: 'svg', add_buyables: nil)

      result = described_class.retro('CCO')

      expect(result).to include('trees' => first_step, 'first_steps_only' => true)
    end

    it 'does not call the fallback when the tree already has reactions' do
      tree = { 'smiles' => 'CCO', 'children' => [{ 'smiles' => 'C>>CCO', 'children' => [] }] }
      allow(Ai::InferenceClient).to receive(:get_json).and_return('trees' => [tree], 'request' => {})
      allow(Ai::RetroFirstStep).to receive(:trees)
      allow(described_class).to receive_messages(svg: 'svg', add_buyables: nil)

      described_class.retro('CCO')

      expect(Ai::RetroFirstStep).not_to have_received(:trees)
    end
  end
end
