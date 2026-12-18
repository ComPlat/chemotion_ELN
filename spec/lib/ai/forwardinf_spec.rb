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
end
