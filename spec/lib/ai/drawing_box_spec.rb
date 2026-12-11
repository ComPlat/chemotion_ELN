# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Ai::DrawingBox do
  describe '.view_box' do
    context 'with bonds and a label hanging off the left' do
      let(:drawing) do
        '<line x1="40.0" y1="60.0" x2="74.6" y2="40.0" />' \
          '<text x="22.0" y="53.0" font-size="16" >HO</text>'
      end

      it 'fits the bonds and the whole label with a small margin' do
        expect(described_class.view_box(drawing)).to eq('16.0 31.0 64.6 35.0')
      end
    end

    context 'with nothing drawn' do
      it 'returns nil' do
        expect(described_class.view_box('<svg></svg>')).to be_nil
      end
    end
  end
end
