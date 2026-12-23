# frozen_string_literal: true

require 'rails_helper'

describe CodePdf do
  let(:config) do
    build(:attributes_set, from: 'json/printingConfig/defaultConfig',
                           fixtures_dir: Rails.public_path)
  end
  let(:sample) { build(:sample) }
  let(:code_log) { build(:code_log, source: 'sample', source_id: sample.id) }
  let(:instance) { described_class.allocate }
  let(:valid_svg_path) { Rails.root.join('spec/fixtures/svg/cyclo.test.svg') }

  describe '#image_data_getter' do
    before do
      allow(sample).to receive_messages(
        full_svg_path: valid_svg_path,
        code_log: code_log,
      )
      allow(instance).to receive_messages(
        iterate: nil,
      )
    end

    it 'returns the image data size' do
      result = nil
      allow(instance).to receive(:image_data_getter).and_wrap_original do |original_method|
        result = original_method.call
      end
      instance.send(:initialize, [sample], element_type: 'sample', display_sample: true, **config['Data Matrix code'])
      expect(instance).to have_received :image_data_getter

      expect(result).to include('94pt', '107pt', valid_svg_path)
    end

    it 'returns the dummy image set' do
      result = nil
      allow(sample).to receive_messages(
        full_svg_path: nil,
      )
      allow(instance).to receive(:image_data_getter).and_wrap_original do |original_method|
        result = original_method.call
      end
      instance.send(:initialize, [sample], element_type: 'sample', display_sample: true, **config['Data Matrix code'])
      expect(result).to include('180', '180')
    end
  end

  describe 'rendering several elements' do
    let(:samples) { Array.new(3) { |i| build(:sample, id: 100 + i, name: "sample-#{i}") } }
    let(:rendered) { [] }

    before do
      samples.each_with_index do |s, i|
        allow(s).to receive_messages(
          code_log: build(:code_log, source: 'sample', source_id: s.id, value: ((10**39) + i).to_s),
          # the middle sample has no structure image, so its page is sized from the dummy image
          full_svg_path: i == 1 ? nil : valid_svg_path,
        )
        # read once per label, so it records the order the labels are drawn in
        allow(s).to receive(:showed_name) do
          rendered << s.id
          "molecule-#{i}"
        end
      end
    end

    ['QR code', 'Bar code'].each do |template|
      it "renders one page per element, in the given order (#{template})" do
        pdf = described_class.new(samples.reverse, element_type: 'sample', display_sample: true, **config[template])

        expect(pdf.page_count).to eq 3
        expect(rendered).to eq samples.reverse.map(&:id)
        expect(pdf.render).to start_with('%PDF')
      end
    end

    it 'renders a single page for a single element' do
      pdf = described_class.new([samples.first], element_type: 'sample', **config['QR code'])

      expect(pdf.page_count).to eq 1
    end
  end
end
