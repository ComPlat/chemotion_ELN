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

  describe 'composition table' do
    describe '#parse_component_source' do
      it 'returns zeros and original source for nil or empty' do
        expect(exporter.send(:parse_component_source, nil)).to eq(source: nil, component: nil, weight_ratio_calc: 0.0)
        expect(exporter.send(:parse_component_source, '')).to eq(source: '', component: nil, weight_ratio_calc: 0.0)
      end

      it 'extracts leading number as weight_ratio_calc when source contains %' do
        result = exporter.send(:parse_component_source, '50% Pd/C')
        expect(result[:source]).to eq('50% Pd/C')
        expect(result[:weight_ratio_calc]).to eq(50.0)
      end

      it 'returns 0.0 for weight_ratio_calc when source has % but no leading number' do
        result = exporter.send(:parse_component_source, 'Pd/C')
        expect(result[:weight_ratio_calc]).to eq(0.0)
      end

      it 'returns 0.0 for weight_ratio_calc when source has no % (alias-style)' do
        result = exporter.send(:parse_component_source, 't_10_0-something')
        expect(result[:source]).to eq('t_10_0-something')
        expect(result[:weight_ratio_calc]).to eq(0.0)
      end
    end

    describe '#build_composition_rows' do
      it 'returns empty rows and zero totals for empty components' do
        result = exporter.send(:build_composition_rows, [])
        expect(result[:rows]).to eq([])
        expect(result[:total_molar_calc]).to eq(0.0)
        expect(result[:total_molar_exp]).to eq(0.0)
      end

      # rubocop:disable RSpec/MultipleExpectations
      it 'builds one row and totals for a single component with % and molar_mass' do
        comps = [{ 'source' => '60% Pd', 'weight_ratio_exp' => 60.0, 'molar_mass' => 106.4 }]
        result = exporter.send(:build_composition_rows, comps)
        expect(result[:rows].size).to eq(1)
        expect(result[:rows][0][:source_alias]).to eq('60% Pd')
        expect(result[:rows][0][:weight_ratio_exp]).to eq(60.0)
        expect(result[:rows][0][:molar_mass]).to eq(106.4)
        expect(result[:rows][0]).to include(:molar_percent_calc, :molar_percent_exp)
        expect(result[:total_molar_calc]).to be_a(Float)
        expect(result[:total_molar_exp]).to be_a(Float)
      end
      # rubocop:enable RSpec/MultipleExpectations

      it 'splits remainder among components without weight ratio when one has %' do
        comps = [
          { 'source' => '40% A', 'weight_ratio_exp' => 40.0, 'molar_mass' => 100.0 },
          { 'source' => 'B-support', 'weight_ratio_exp' => 60.0, 'molar_mass' => 50.0 },
        ]
        result = exporter.send(:build_composition_rows, comps)
        expect(result[:rows].size).to eq(2)
        # Second component has no % so gets 100 - 40 = 60 as weight_ratio_calc_processed
        expect(result[:rows].map { |r| r[:weight_ratio_calc_processed] }).to include(40.0, 60.0)
      end

      it 'reads a decimal wt.% from the label' do
        expect(exporter.send(:parse_component_source, '0.5wt.% Pt')[:weight_ratio_calc]).to eq(0.5)
        expect(exporter.send(:parse_component_source, '2,5% Pd')[:weight_ratio_calc]).to eq(2.5)
      end

      it 'shares the remainder between the components that have no wt.%' do
        comps = [
          { 'source' => '20% Pt', 'weight_ratio_exp' => 0.0, 'molar_mass' => 195.0 },
          { 'source' => 'support-Al2O3', 'weight_ratio_exp' => 0.0, 'molar_mass' => 102.0 },
          { 'source' => 'support-SiO2', 'weight_ratio_exp' => 0.0, 'molar_mass' => 60.0 },
        ]
        result = exporter.send(:build_composition_rows, comps)
        expect(result[:rows].map { |r| r[:weight_ratio_calc_processed] }).to eq([20.0, 40.0, 40.0])
      end

      it 'gives no negative remainder when the explicit wt.% already exceed 100' do
        comps = [
          { 'source' => '60% Pt', 'weight_ratio_exp' => 0.0, 'molar_mass' => 195.0 },
          { 'source' => '50% Pd', 'weight_ratio_exp' => 0.0, 'molar_mass' => 106.0 },
          { 'source' => 'support-SiO2', 'weight_ratio_exp' => 0.0, 'molar_mass' => 60.0 },
        ]
        result = exporter.send(:build_composition_rows, comps)
        expect(result[:rows].map { |r| r[:weight_ratio_calc_processed] }).to eq([0.0, 50.0, 60.0])
      end

      it 'shows the smallest calc. mol ratio as 1, like the composition table' do
        comps = [
          { 'source' => '10% PtPdCe', 'weight_ratio_exp' => 0.0, 'molar_mass' => 610.0 },
          { 'source' => 'support-SiO2', 'weight_ratio_exp' => 0.0, 'molar_mass' => 60.0 },
        ]
        result = exporter.send(:build_composition_rows, comps)
        expect(result[:rows].map { |r| r[:molar_ratio_calc_mm] }).to eq([1.0, 91.5])
      end

      # Values from the composition-table Excel (Tabelle1, rows 27-32), listed in its row order.
      excel_sources = ['1% Rh', '1% Ga', '1% O', '97% SiO2'].freeze
      excel_components = [
        { 'source' => '1% Rh', 'weight_ratio_exp' => 1.9, 'molar_mass' => 102.0 },
        { 'source' => '1% Ga', 'weight_ratio_exp' => 6.0, 'molar_mass' => 69.0 },
        { 'source' => '1% O', 'weight_ratio_exp' => 2.1, 'molar_mass' => 16.0 },
        { 'source' => '97% SiO2', 'weight_ratio_exp' => 97.0, 'molar_mass' => 60.0 },
      ].freeze
      excel_column = lambda do |exporter, key|
        rows = exporter.send(:build_composition_rows, excel_components)[:rows]
        rows.sort_by { |r| excel_sources.index(r[:source_alias]) }.pluck(key)
      end

      it 'gives calc. mol% as a percentage, as in the Excel' do
        expect(excel_column.call(exporter, :molar_percent_calc)).to eq([0.58, 0.85, 3.67, 94.9])
      end

      it 'gives exp. mol% as a percentage, as in the Excel' do
        expect(excel_column.call(exporter, :molar_percent_exp)).to eq([1.0, 4.69, 7.08, 87.22])
      end

      it 'gives exp. mol ratio as exp. wt. / molar mass, as in the Excel' do
        expect(excel_column.call(exporter, :molar_ratio_exp_mm)).to eq([0.019, 0.087, 0.131, 1.617])
      end

      it 'sorts rows by weight_ratio_calc_processed' do
        comps = [
          { 'source' => '20% X', 'weight_ratio_exp' => 20.0, 'molar_mass' => 10.0 },
          { 'source' => '80% Y', 'weight_ratio_exp' => 80.0, 'molar_mass' => 10.0 },
        ]
        result = exporter.send(:build_composition_rows, comps)
        expect(result[:rows].map { |r| r[:weight_ratio_calc_processed] }).to eq([20.0, 80.0])
      end
    end

    describe '#generate_composition_table_components_sheet_with_samples' do
      it 'does nothing when samples is nil' do
        expect do
          exporter.generate_composition_table_components_sheet_with_samples('composition_table', nil)
        end.not_to raise_error
        xfile = exporter.instance_variable_get(:@xfile)
        expect(xfile.workbook.worksheets.map(&:name)).not_to include('composition_table')
      end

      it 'adds one row per sample when samples have no HierarchicalMaterial components' do
        samples = [
          { 'sample uuid' => 'uuid-1', 'sample name' => 'S1', 'short label' => 'S1', 'sample external label' => 'E1',
            'components' => '[]', 'is_shared' => 'f' },
        ]
        exporter.generate_composition_table_components_sheet_with_samples('sample_composition_table', samples)
        xfile = exporter.instance_variable_get(:@xfile)
        sheet = xfile.workbook.sheet_by_name('sample_composition_table')
        expect(sheet).to be_present
        # Header + 1 data row
        expect(sheet.rows.size).to eq(2)
      end

      it 'adds component rows when sample has HierarchicalMaterial components' do
        samples = [
          {
            'sample uuid' => 'uuid-1',
            'sample name' => 'S1',
            'short label' => 'S1',
            'sample external label' => 'E1',
            'is_shared' => 'f',
            'components' => [
              { 'name' => 'HierarchicalMaterial', 'source' => '50% Pd', 'weight_ratio_exp' => 50.0,
                'molar_mass' => 106.4 },
              { 'name' => 'HierarchicalMaterial', 'source' => '50% support', 'weight_ratio_exp' => 50.0,
                'molar_mass' => 200.0 },
            ].to_json,
          },
        ]
        exporter.generate_composition_table_components_sheet_with_samples('sample_composition_table', samples)
        xfile = exporter.instance_variable_get(:@xfile)
        sheet = xfile.workbook.sheet_by_name('sample_composition_table')
        expect(sheet).to be_present
        # Header + 2 component rows + 1 totals row
        expect(sheet.rows.size).to eq(4)
      end

      it 'names the mol columns as in the composition table and totals mol% to 100' do
        samples = [
          {
            'sample uuid' => 'uuid-1',
            'sample name' => 'S1',
            'short label' => 'S1',
            'sample external label' => 'E1',
            'is_shared' => 'f',
            'components' => [
              { 'name' => 'HierarchicalMaterial', 'source' => '10% Pt', 'weight_ratio_exp' => 9.0,
                'molar_mass' => 195.0 },
              { 'name' => 'HierarchicalMaterial', 'source' => '90% SiO2', 'weight_ratio_exp' => 91.0,
                'molar_mass' => 60.0 },
            ].to_json,
          },
        ]
        exporter.generate_composition_table_components_sheet_with_samples('sample_composition_table', samples)
        sheet = exporter.instance_variable_get(:@xfile).workbook.sheet_by_name('sample_composition_table')
        last_four = ->(row) { row.cells.last(4).map(&:value) }

        expect(last_four.call(sheet.rows.first)).to eq(['Calc. mol ratio', 'Calc. mol%', 'Exp. mol ratio', 'Exp. mol%'])
        expect(last_four.call(sheet.rows.last)).to eq([nil, 100.0, nil, 100.0])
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
