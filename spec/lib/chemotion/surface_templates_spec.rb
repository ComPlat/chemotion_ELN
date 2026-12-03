# frozen_string_literal: true

require 'rails_helper'
require 'mini_magick'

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

  describe 'embedded photos' do
    let(:picture) do
      ->(id) { Base64.decode64(described_class.data_uri(id).delete_prefix('data:image/svg+xml;base64,')) }
    end
    let(:photos) { ->(svg) { svg.scan(%r{data:image/png;base64,((?:[A-Za-z0-9+/=\s]|&#1[03];)+)}).flatten } }
    let(:png) { ->(text) { MiniMagick::Image.read(Base64.decode64(text.gsub(/&#1[03];|\s/, ''))) } }
    let(:photo_ids) do
      described_class.ids.select { |id| described_class.picture_path(id).binread.include?('data:image/png;base64,') }
    end

    it 'are found in the catalogue' do
      expect(photo_ids.size).to eq(33)
    end

    it 'are sent at most 300 px wide or high' do
      sizes = photo_ids.flat_map { |id| photos.call(picture.call(id)).map { |text| png.call(text).dimensions } }
      expect(sizes.size).to eq(33)
      expect(sizes.flatten.max).to be <= 300
    end

    it 'keep their aspect ratio' do
      id = photo_ids.first
      original = png.call(photos.call(described_class.picture_path(id).binread).first)
      smaller = png.call(photos.call(picture.call(id)).first)
      expect(smaller.width.fdiv(smaller.height)).to be_within(0.01).of(original.width.fdiv(original.height))
    end

    it 'make every photo shape picture smaller than 300 kB' do
      expect(photo_ids.map { |id| described_class.data_uri_size(id) }.max).to be < 300_000
    end

    it 'leave the rest of the picture unchanged' do
      id = photo_ids.first
      without_photo = ->(svg) { svg.gsub(%r{data:image/png;base64,(?:[A-Za-z0-9+/=\s]|&#1[03];)+}, 'PHOTO') }
      expect(without_photo.call(picture.call(id))).to eq(without_photo.call(described_class.picture_path(id).binread))
    end

    context 'when a photo cannot be read' do
      before { described_class.instance_variable_set(:@pictures, nil) }
      after { described_class.instance_variable_set(:@pictures, nil) }

      it 'keeps the original picture' do
        id = photo_ids.first
        allow(MiniMagick::Image).to receive(:read).and_raise(MiniMagick::Error)
        expect(picture.call(id)).to eq(described_class.picture_path(id).binread)
      end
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
end
