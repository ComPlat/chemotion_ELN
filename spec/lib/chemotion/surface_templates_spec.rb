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

  describe '.keep_proportions?' do
    # The pictures of these templates were cropped to their own proportions; a surface is stretched on purpose.
    it 'is true only for the templates whose pictures were cropped' do
      expect(described_class.ids.select { |id| described_class.keep_proportions?(id) })
        .to match_array([*10..22, *31..53])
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

  describe 'template proportions' do
    def root_tag(template_id)
      described_class.picture_path(template_id).read[/<svg\b[^>]*>/m]
    end

    def attribute(tag, name)
      tag[/\s#{name}="([^"]+)"/, 1]
    end

    def picture_ratio(tag)
      _x, _y, width, height = attribute(tag, 'viewBox').split(/[\s,]+/).map(&:to_f)
      width / height
    end

    # A file whose width and height do not match its viewBox is drawn with empty bands in Chromium and stretched
    # in Firefox, so the shape looks different in the two browsers.
    it 'draws every template across its whole box' do
      off = described_class.ids.reject do |id|
        tag = root_tag(id)
        next true if tag.include?('preserveAspectRatio="none"')

        ratio = Float(attribute(tag, 'width')) / Float(attribute(tag, 'height'))
        ((picture_ratio(tag) - ratio) / ratio).abs < 0.01
      end
      expect(off.map { |id| described_class.picture_path(id).basename.to_s }).to eq([])
    end

    # Semantic templates are pictures: a new shape gets a box with the picture's own proportions.
    it "gives every semantic template a box with its picture's proportions" do
      off = described_class.ids.select { |id| described_class.templates[id][:category] == 'semantic' }.reject do |id|
        height, width = described_class.size(id)
        picture = picture_ratio(root_tag(id))
        (((width / height) - picture) / picture).abs <= 0.05
      end
      expect(off.map { |id| "#{id} #{described_class.size(id).reverse.join('x')}" }).to eq([])
    end
  end
end
