# frozen_string_literal: true

require 'rails_helper'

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

  describe '.without_data_blocks' do
    it 'keeps the end of the connection table when an empty PolymersList comes before it', :aggregate_failures do
      ctab = build(:molfile, type: :cubane).sub('M  END', "> <PolymersList>\nM  END")
      result = described_class.without_data_blocks(ctab)
      expect(result).to include('M  END')
      expect(result).not_to include('PolymersList')
    end
  end

  describe '.service_chain' do
    it 'starts with the given service, or with Ketcher' do
      chains = [nil, '', 'ketcher', :indigo, 'INDIGO', :open_babel].map { |s| described_class.service_chain(s).first }
      expect(chains).to eq(%i[ketcher ketcher ketcher indigo indigo open_babel])
    end
  end
end
