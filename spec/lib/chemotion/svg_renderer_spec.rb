# frozen_string_literal: true

require 'rails_helper'
require 'nokogiri'

RSpec.describe Chemotion::SvgRenderer do
  describe '.render_svg_from_molfile' do
    let(:shapes) { Rails.root.join('spec/fixtures/surface_chemistry/pure.mol').read }
    let(:plain) { "#{build(:molfile, type: :cubane)}\n> <PolymersList>\n\n$$$$\n" }
    let(:svg) { '<svg xmlns="http://www.w3.org/2000/svg"><circle/></svg>' }

    before do
      allow(described_class).to receive_messages(indigo_service: svg, ketcher_service: svg, open_babel_service: svg)
      allow(Chemotion::SurfaceSvgComposer).to receive(:render).and_return('composed')
    end

    it 'lets the composer draw a molfile with shapes, whatever service is asked for' do
      pictures = [nil, :indigo, :ketcher].map do |service|
        described_class.render_svg_from_molfile(shapes, service: service)
      end
      expect(pictures).to eq(%w[composed composed composed])
    end

    it 'has no other service draw a molfile with shapes when the composer cannot', :aggregate_failures do
      allow(Chemotion::SurfaceSvgComposer).to receive(:render).and_return(nil)
      expect(described_class.render_svg_from_molfile(shapes)).to be_nil
      %i[indigo_service ketcher_service open_babel_service].each do |service|
        expect(described_class).not_to have_received(service)
      end
    end

    it 'draws a molfile with an empty PolymersList as before', :aggregate_failures do
      labelled = plain.sub('$$$$', "> <TextNode>\n0#key#t_95_0#Si\n> </TextNode>\n$$$$")
      expect(described_class.render_svg_from_molfile(labelled)).to include('<circle')
      expect(described_class).to have_received(:ketcher_service)
        .with(satisfy { |struct| struct.exclude?('PolymersList') && struct.exclude?('TextNode') })
      expect(Chemotion::SurfaceSvgComposer).not_to have_received(:render)
    end
  end

  describe '.service_chain' do
    it 'starts with the given service, or with Ketcher' do
      chains = [nil, '', 'ketcher', :indigo, 'INDIGO', :open_babel].map { |s| described_class.service_chain(s).first }
      expect(chains).to eq(%i[ketcher ketcher ketcher indigo indigo open_babel])
    end
  end

  # Indigo before 1.49 names glyph definitions "glyph-0-1". Indigo 1.49 prefixes every render with a
  # random token ("i2d35c239-glyph-0-1"), and Chemotion::Sanitizer may append "_<8 hex>" to either form.
  # Polymer injection must work with all of them.
  glyph_id_styles = {
    'legacy' => 'glyph-0-1',
    'legacy remapped by the sanitizer' => 'glyph-0-1_1a2b3c4d',
    'prefixed (Indigo 1.49)' => 'i2d35c239-glyph-0-1',
    'prefixed and remapped' => 'i2d35c239-glyph-0-1_1a2b3c4d',
    'upper-case legacy' => 'GLYPH-0-1',
  }

  def glyph_svg(glyph_id, extra_defs: '')
    <<~SVG
      <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="10" height="10" viewBox="0 0 10 10">
        <defs>
          #{extra_defs}
          <g id="#{glyph_id}"><circle cx="0" cy="0" r="1"/></g>
        </defs>
        <use x="3" y="4" xlink:href="##{glyph_id}" href="##{glyph_id}"/>
        <use x="3" y="6" xlink:href="##{glyph_id}" href="##{glyph_id}"/>
      </svg>
    SVG
  end

  describe '.glyph_id?' do
    glyph_id_styles.each do |style, id|
      it "accepts the #{style} id" do
        expect(described_class.glyph_id?(id)).to be(true)
      end
    end

    ['', nil, 'glyphicon-1', 'path-0-1', 'some-glyphs', 'a-b-glyph-0-1'].each do |id|
      it "rejects #{id.inspect}" do
        expect(described_class.glyph_id?(id)).to be(false)
      end
    end
  end

  describe '.find_r_glyph_id' do
    glyph_id_styles.each do |style, id|
      it "finds the referenced glyph with a #{style} id" do
        doc = Nokogiri::XML(glyph_svg(id))

        expect(described_class.find_r_glyph_id(doc)).to eq(id)
      end
    end

    it 'skips glyph definitions that no <use> element references' do
      svg = glyph_svg('i2d35c239-glyph-0-1', extra_defs: '<g id="i2d35c239-glyph-0-0"><circle r="1"/></g>')

      expect(described_class.find_r_glyph_id(Nokogiri::XML(svg))).to eq('i2d35c239-glyph-0-1')
    end

    it 'ignores definitions that are not glyphs' do
      svg = glyph_svg('i2d35c239-glyph-0-1', extra_defs: '<g id="clip-0"><circle r="1"/></g>')

      expect(described_class.find_r_glyph_id(Nokogiri::XML(svg))).to eq('i2d35c239-glyph-0-1')
    end

    it 'returns nil when the SVG defines no glyph' do
      svg = '<svg xmlns="http://www.w3.org/2000/svg"><defs><g id="clip-0"/></defs></svg>'

      expect(described_class.find_r_glyph_id(Nokogiri::XML(svg))).to be_nil
    end
  end

  describe '.inject_polymer_shapes with Indigo glyph ids' do
    let(:bounds) { { min_x: 0, max_x: 10, min_y: 0, max_y: 10, sx: 10, sy: 10 } }
    let(:icon_data) { 'data:image/svg+xml;base64,ZmFrZQ==' }
    let(:polymer_data) do
      {
        polymers: [
          { atom_index: 0, template_id: 5, height: 2.0, width: 2.0 },
          { atom_index: 1, template_id: 6, height: 2.0, width: 2.0 },
        ],
        text_by_index: { 0 => 'LabelA', 1 => 'LabelB' },
      }
    end

    before do
      allow(described_class).to receive_messages(
        find_svg_bounds: bounds,
        load_surface_template_lookup: {
          5 => { category: 'cat', icon_name: 'icon5' },
          6 => { category: 'cat', icon_name: 'icon6' },
        },
        load_template_svg_data_uri: icon_data,
      )
      allow(described_class).to receive(:expand_svg_viewbox_to_include)
    end

    glyph_id_styles.each do |style, id|
      it "replaces the <use> glyphs with images and labels for a #{style} id" do # rubocop:disable RSpec/MultipleExpectations
        result = described_class.inject_polymer_shapes(glyph_svg(id), '', polymer_data)
        doc = Nokogiri::XML(result)

        expect(doc.xpath('//*[local-name()="image"]').size).to eq(2)
        expect(doc.xpath('//*[local-name()="tspan"]').map(&:text)).to include('LabelA', 'LabelB')
        expect(doc.xpath('//*[local-name()="use"]')).to be_empty
        expect(doc.at_xpath("//*[local-name()='g' and @id='#{id}']")).to be_nil
      end
    end
  end

  describe '.remove_r_or_a_placeholder_glyphs' do
    # one injected image of 4x4 centered on (3, 5); its removal radius is 4 * 0.6
    let(:occupied) { [{ x: 1.0, y: 3.0, width: 4.0, height: 4.0 }] }

    glyph_id_styles.each do |style, id|
      it "removes the placeholder <use> near an injected image for a #{style} id" do
        doc = Nokogiri::XML(glyph_svg(id).sub('<use x="3" y="6"', '<use x="30" y="60"'))

        described_class.remove_r_or_a_placeholder_glyphs(doc, occupied)

        remaining = doc.xpath('//*[local-name()="use"]').map { |u| u['x'] }
        expect(remaining).to eq(['30'])
      end
    end

    it 'keeps <use> elements that do not reference a glyph' do
      doc = Nokogiri::XML(<<~SVG)
        <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
          <use x="3" y="5" xlink:href="#clip-0" href="#clip-0"/>
        </svg>
      SVG

      described_class.remove_r_or_a_placeholder_glyphs(doc, occupied)

      expect(doc.xpath('//*[local-name()="use"]').size).to eq(1)
    end
  end
end
