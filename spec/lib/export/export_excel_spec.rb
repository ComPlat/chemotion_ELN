# frozen_string_literal: true

require 'rails_helper'

RSpec.describe 'Export::ExportExcel' do
  let(:user) { create(:user) }
  let!(:collection) { create(:collection, user_id: user.id) }
  let(:exporter) { Export::ExportExcel.new }
  let(:sample_json) { create(:sample, collections: [collection]).as_json }

  before do
    stub_requests
  end

  describe '.filter_with_permission_and_detail_level' do
    let(:formated_value) { exporter.filter_with_permission_and_detail_level(sample_json) }
    let(:flash_point) { '{"value": 25, "unit": "°C"}' }
    let(:melting_point) { '[13.0]' }
    let(:refractive_index) { '1' }
    let(:molarity) { '2.45 M' }
    let(:headers) { '@headers =["melting pt", "flash point", "refractive index", "molarity"]' }

    before do
      sample_json['is_shared'] = 'f'
      sample_json['melting pt'] = melting_point
      sample_json['flash_point'] = flash_point
      sample_json['refractive_index'] = refractive_index
      sample_json['molarity_value'] = '2.45'
      sample_json['molarity_unit'] = 'M'
      exporter.instance_eval(headers, __FILE__, __LINE__)
    end

    context 'with integer melting point' do
      it 'db range string formatted correctly' do
        expect(formated_value).to eq ['13.0', '25 °C', '1', '2.45 M']
      end
    end

    context 'with float sample attributes' do
      let(:melting_point) { '[13.123,)' }

      it 'db range string formatted correctly' do
        expect(formated_value).to eq ['13.123', '25 °C', '1', '2.45 M']
      end
    end

    context 'with float melting point in a range and other sample attributes' do
      let(:melting_point) { '[1.0,100.01]' }

      it 'db range string formatted correctly' do
        expect(formated_value).to eq ['1.0 - 100.01', '25 °C', '1', '2.45 M']
      end
    end

    context 'with flash point in Fahrenheit' do
      let(:flash_point) { '{"value": 25, "unit": "°F"}' }

      it 'db range string formatted correctly' do
        expect(formated_value).to eq ['13.0', '25 °F', '1', '2.45 M']
      end
    end
  end

  describe '.header_key' do
    let(:samples) { instance_double(ActiveRecord::Result, columns: %w[s_id user_labels updated_at]) }

    before do
      exporter.instance_variable_set(:@samples, samples)
      exporter.generate_headers(:sample)
    end

    it 'displays underscored aliases with spaces' do
      expect(exporter.instance_variable_get(:@headers)).to include('user labels', 'updated at')
    end

    it 'maps a display header back to the result-set alias' do
      expect(exporter.header_key('user labels')).to eq 'user_labels'
    end

    it 'leaves a header that needs no mapping alone' do
      expect(exporter.header_key('sample uuid')).to eq 'sample uuid'
    end

    it 'emits the values of underscored columns in an owned row' do
      row = exporter.filter_with_permission_and_detail_level(
        'is_shared' => 'f', 'user_labels' => 'BUGREPRO-A', 'updated_at' => '2026-11-06 10:00',
      )

      expect(row).to include('BUGREPRO-A', '2026-11-06 10:00')
    end
  end

  describe '.get_image_from_svg' do
    let(:image_loading_result) { exporter.get_image_from_svg(image_path) }

    context 'when image is available' do
      let(:image_path) { Rails.root.join('spec/fixtures/images/molecule.svg') }

      it 'result hash is created' do
        expect(image_loading_result).not_to be_nil
      end

      it 'sizes of height are correct' do
        expect(image_loading_result[:height]).to be 200
      end

      it 'sizes of width are correct' do
        expect(image_loading_result[:width]).to be 200
      end

      it 'png file was created' do
        expect(File.exist?(image_loading_result[:path])).to be true
      end
    end
  end

  describe '#svg_path' do
    let(:sample) { create(:sample, collections: [collection]) }
    let(:molecule_picture) { Rails.public_path.join('images', 'molecules', "#{SecureRandom.hex(16)}.svg") }
    let(:row) { { 's_id' => sample.id, 'image' => nil, 'm_image' => molecule_picture.basename.to_s } }

    before { File.write(molecule_picture, '<svg xmlns="http://www.w3.org/2000/svg"/>') }

    after { FileUtils.rm_f(molecule_picture) }

    it 'is the picture of the molecule when the sample has none' do
      expect(exporter.svg_path(row)).to eq(molecule_picture.to_s)
    end

    it 'is not the picture of the molecule for a drawing with shapes' do
      molfile = Rails.root.join('spec/fixtures/surface_chemistry/pure.mol').read
      sample.update_columns(molfile: molfile) # rubocop:disable Rails/SkipsModelValidations
      expect(exporter.svg_path(row)).to be_nil
    end
  end

  # Guards used by the sheet generators to keep detail-level-restricted and top-secret shared
  # samples out of exports. exec_query type-casts, so is_shared/ts arrive as booleans and dl_s
  # as an integer; the predicates also accept the 'f'/'t' string forms defensively.
  describe 'shared-sample export guards' do
    describe '#withhold_shared_sample?' do
      it 'keeps a sample from the user\'s own collection' do
        expect(exporter.withhold_shared_sample?('is_shared' => false, 'dl_s' => 0)).to be false
      end

      it 'omits a shared sample below full detail level' do
        expect(exporter.withhold_shared_sample?('is_shared' => true, 'dl_s' => 0)).to be true
      end

      it 'keeps a shared sample at full detail level' do
        expect(exporter.withhold_shared_sample?('is_shared' => true, 'dl_s' => 10)).to be false
      end

      it 'omits a shared top-secret sample even at full detail level' do
        expect(exporter.withhold_shared_sample?('is_shared' => true, 'dl_s' => 10, 'ts' => true)).to be true
      end
    end

    describe '#hide_top_secret_sample?' do
      it 'hides a shared top-secret sample' do
        expect(exporter.hide_top_secret_sample?('is_shared' => true, 'ts' => true)).to be true
      end

      it 'keeps the owner\'s own top-secret sample' do
        expect(exporter.hide_top_secret_sample?('is_shared' => false, 'ts' => true)).to be false
      end
    end
  end
end

def stub_requests
  stub_request(:get, 'https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/inchikey/XLYOFNOQVPJJNP-UHFFFAOYSA-1/cids/TXT')
    .with(
      headers: {
        'Accept' => '*/*',
        'Accept-Encoding' => 'gzip;q=1.0,deflate;q=0.6,identity;q=0.3',
        'Content-Type' => 'text/plain',
        'User-Agent' => 'Ruby',
      },
    )
    .to_return(status: 200, body: '', headers: {})
end
