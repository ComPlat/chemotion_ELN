# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Chemotion::SurfaceTemplates do
  describe '.size' do
    it 'returns the height and width of a template' do
      expect([described_class.size(95), described_class.size(96)]).to eq([[1.0, 1.0], [1.0, 2.0]])
    end

    it 'returns nil for an unknown template' do
      expect(described_class.size(99_999)).to be_nil
    end
  end

  describe '.data_uri' do
    it 'returns the template picture as base64 SVG' do
      uri = described_class.data_uri(95)
      expect(Base64.decode64(uri.delete_prefix('data:image/svg+xml;base64,')))
        .to eq(Rails.public_path.join('polymerShapes/basic/polymerBead.svg').binread)
    end

    it 'returns nil for an unknown template' do
      expect(described_class.data_uri(99_999)).to be_nil
    end
  end

  describe '.data_uri_size' do
    it 'is the length of the data URI of every template' do
      ids = described_class.ids
      expect(ids.map { |id| described_class.data_uri_size(id) })
        .to eq(ids.map { |id| described_class.data_uri(id).size })
    end

    it 'returns nil for an unknown template' do
      expect(described_class.data_uri_size(99_999)).to be_nil
    end
  end

  it 'has a picture and a size for every template in the catalogue' do
    ids = described_class.ids
    expect([ids.size, ids.all? { |id| described_class.data_uri(id) && described_class.size(id).all?(&:positive?) }])
      .to eq([95, true])
  end

  context 'when the catalogue cannot be read' do
    before { described_class.instance_variable_set(:@templates, nil) }
    after { described_class.instance_variable_set(:@templates, nil) }

    it 'tries again on the next call' do
      allow(File).to receive(:read).and_call_original
      allow(File).to receive(:read).with(described_class::CATALOGUE).and_raise(Errno::ENOENT)
      expect { described_class.size(95) }.to raise_error(Errno::ENOENT)

      allow(File).to receive(:read).with(described_class::CATALOGUE).and_call_original
      expect(described_class.size(95)).to eq([1.0, 1.0])
    end
  end

  # A template is drawn at about 50-100 px, and every picture with the shape embeds its photos, so the template
  # files keep their photos small (the editor's scripts/compact-shapes.ts made them so).
  it 'embeds no photo larger than 500 px in any template picture' do
    too_large = Rails.public_path.glob('polymerShapes/**/*.svg').flat_map do |path|
      path.read.scan(%r{data:image/png;base64,((?:[A-Za-z0-9+/=\s]|&#1[03];)+)}).map do |(text)|
        width, height = Base64.decode64(text.gsub(/&#1[03];|\s/, ''))[16, 8].unpack('NN')
        "#{path.basename} #{width}x#{height}" if [width, height].max > 500
      end
    end
    expect(too_large.compact).to eq([])
  end
end
