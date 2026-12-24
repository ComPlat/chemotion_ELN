# frozen_string_literal: true

require 'rails_helper'

RSpec.describe 'Import::ImportSamples' do
  let(:user_id) { create(:user).id }
  let(:collection_id) { create(:collection).id }
  let(:file_path) { 'spec/fixtures/import/sample_import_template.xlsx' }
  let(:file_name) { File.basename(file_path) }
  let(:attachment) do
    create(:attachment, :with_sample_import_template,
           created_by: user_id,
           created_for: user_id)
  end
  let(:importer) { Import::ImportSamples.new(attachment, collection_id, user_id, attachment.filename, 'sample') }
  let(:sample) { create(:sample) }

  before do
    stub_rest_request('BYHVGQHIAFURIL-UHFFFAOYSA-N')
    stub_rest_request('PNNRZXFUPQQZSO-UHFFFAOYSA-N')
    stub_rest_request('UHOVQNZJYSORNB-UHFFFAOYSA-N')
    stub_rest_request('YMWUJEATGCHHMB-UHFFFAOYSA-N')
    stub_rest_request('QPUYECUOLPXSFR-UHFFFAOYSA-N')
    stub_rest_request('AUHZEENZYGFFBQ-UHFFFAOYSA-N')
    stub_rest_request('RYYVLZVUVIJVGH-UHFFFAOYSA-N')
    stub_rest_request('KWMALILVJYNFKE-UHFFFAOYSA-N')
  end

  # Melting and boiling point cells are coerced by Import::ValueCoercion, which the SDF import shares.
  # Two of the cases this used to cover asserted a reversed range -- '[1.234, 1.0]' -- which Postgres
  # rejects outright, so the row carrying it was lost. They are now normalised instead.
  describe 'melting and boiling point cells' do
    let(:processed_row) { Import::ValueCoercion.range(unprocessed_row).first }

    context 'with single integer number' do
      let(:unprocessed_row) { '1' }

      it 'keeps the open upper bound the sample form renders as a bare number' do
        expect(processed_row).to eq '[1.0, Infinity]'
      end
    end

    context 'with single float number' do
      let(:unprocessed_row) { '1.234' }

      it 'returns single number' do
        expect(processed_row).to eq '[1.234, Infinity]'
      end
    end

    context 'with range float/float number' do
      let(:unprocessed_row) { '1.234-2.345' }

      it 'returns interval' do
        expect(processed_row).to eq '[1.234, 2.345]'
      end
    end

    context 'with range float/int number' do
      let(:unprocessed_row) { '1.234-1' }

      it 'orders the bounds so the row can be stored' do
        expect(processed_row).to eq '[1.0, 1.234]'
      end
    end

    context 'with invalide format' do
      let(:unprocessed_row) { '1.23.4-1' }

      it 'reports that the cell does not read as a number' do
        expect(Import::ValueCoercion.range(unprocessed_row).last).to include('does not read as a number')
      end
    end

    context 'with range float/negative int number' do
      let(:unprocessed_row) { '1.234--1' }

      it 'orders the bounds so the row can be stored' do
        expect(processed_row).to eq '[-1.0, 1.234]'
      end
    end
  end

  describe '.import sample' do
    let(:import_result) { importer.process }
    let(:unprocessed_row) { '1' }

    context 'with including 3 samples' do
      it 'sample import is successful' do
        expect(import_result[:status]).to eq 'ok'
      end

      it 'new molecules were imported in database' do
        import_result
        sample = Sample.find_by(name: 'Test 1')
        molecule_names = sample.molecule.molecule_names
        expect(molecule_names).to be_present
      end

      it 'schedules exactly one PubchemLookupJob for the whole import instead of one per molecule' do
        started_at = Time.current
        allow(PubchemLookupJob).to receive(:perform_later)

        import_result

        expect(PubchemLookupJob).to have_received(:perform_later).once
        expect(PubchemLookupJob).to have_received(:perform_later).with(nil, created_after: be >= started_at)
      end

      # The savepoint that makes a real (Postgres-level) collision survivable inside this
      # transaction is covered where it lives, in
      # spec/models/molecule_spec.rb '.find_or_create_by_molfile'.
    end
  end

  def stub_rest_request(identifier)
    stub_request(:get, "http://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/inchikey/#{identifier}/record/JSON")
      .with(
        headers: {
          'Accept' => '*/*',
          'Accept-Encoding' => 'gzip;q=1.0,deflate;q=0.6,identity;q=0.3',
          'Content-Type' => 'text/json',
          'User-Agent' => 'Ruby',
        },
      )
      .to_return(status: 200, body: '', headers: {})
  end

  describe '#format_molarity_value' do
    it 'returns nil if value is empty' do
      expect(importer.format_molarity_value('', 'value')).to be_nil
    end

    it 'returns the value as a float if type is value' do
      expect(importer.format_molarity_value('1.5', 'value')).to eq(1.5)
    end

    it 'returns M if the value contains m/L or M' do
      expect(importer.format_molarity_value('0.5 m/L', 'unit')).to eq('M')
      expect(importer.format_molarity_value('0.5 M', 'unit')).to eq('M')
    end

    it 'returns nil if the value does not contain a valid molarity unit' do
      expect(importer.format_molarity_value('0.5', 'unit')).to be_nil
    end
  end

  describe '#to_value_unit_format' do
    context 'when db_column is density' do
      it 'extracts the numerical value and unit when value contains valid density unit' do
        result = importer.to_value_unit_format('1.25 g/ml', 'density')
        expect(result).to eq({ value: 1.25, unit: 'g/ml' })
      end

      it 'returns nil for both value and unit when value does not contain a valid unit' do
        result = importer.to_value_unit_format('1.25 kg/L', 'density')
        expect(result).to eq({ value: nil, unit: nil })
      end
    end

    context 'when db_column is molarity' do
      it 'extracts the numerical value and unit when value contains valid molarity unit' do
        result = importer.to_value_unit_format('0.5 M', 'molarity')
        expect(result).to eq({ value: 0.5, unit: 'M' })
      end

      it 'returns expected value and unit if molarity unit is valid' do
        result = importer.to_value_unit_format('0.7 mol/L', 'molarity')
        expect(result).to eq({ value: 0.7, unit: 'M' })
      end
    end

    context 'when db_column is flash_point' do
      it 'extracts the numerical value and unit when value contains valid flash point unit' do
        result = importer.to_value_unit_format('100 °C', 'flash_point')
        expect(result).to eq({ value: 100, unit: '°C' })
      end

      it 'returns nil for both value and unit when value does not contain a valid flash point unit' do
        result = importer.to_value_unit_format('100 Koma', 'flash_point')
        expect(result).to eq({ value: nil, unit: nil })
      end
    end

    context 'when value is nil or empty' do
      it 'returns nil for both value and unit when value is nil' do
        result = importer.to_value_unit_format(nil, 'density')
        expect(result).to eq({ value: nil, unit: nil })
      end

      it 'returns nil for both value and unit when value is an empty string' do
        result = importer.to_value_unit_format('', 'density')
        expect(result).to eq({ value: nil, unit: nil })
      end
    end

    context 'when value does not contain a numerical value' do
      it 'returns nil for both value and unit when no numerical value is found' do
        result = importer.to_value_unit_format('abc g/ml', 'density')
        expect(result).to eq({ value: nil, unit: nil })
      end
    end
  end

  describe '#handle_sample_fields' do
    it 'update sample flash point attribute with expected values' do
      importer.handle_sample_fields(sample, 'flash_point', { value: 15, unit: '°C' })
      expect(sample['xref']['flash_point']['value']).to eq(15)
      expect(sample['xref']['flash_point']['unit']).to eq('°C')
    end

    it 'update sample molarity attribute with expected values' do
      importer.handle_sample_fields(sample, 'molarity', { value: 1.24, unit: 'M' })
      expect(sample['molarity_value']).to eq(1.24)
      expect(sample['molarity_unit']).to eq('M')
    end

    it 'update sample default attribute with expected values' do
      importer.handle_sample_fields(sample, 'refractive_index', 0.85)
      expect(sample['xref']['refractive_index']).to eq(0.85)
    end

    # Density arrives already parsed from Import::ValueCoercion, which also accepts a unit-less cell.
    it 'update sample density attribute with expected values' do
      importer.handle_sample_fields(sample, 'density', 2.24)
      expect(sample['density']).to eq(2.24)
    end
  end

  # The export selects some sample headers through SQL expressions (JSONB lookups, COALESCE
  # fallbacks). Re-importing such a sheet must still land each value in its sample attribute.
  describe 'headers exported as SQL expressions' do
    def import_cell(header, value)
      importer.send(:process_fields, sample, importer.send(:map_column_for, header), header,
                    { header => value }, sample.molecule)
    end

    it 'imports color into xref' do
      import_cell('color', 'blue')
      expect(sample.xref['color']).to eq('blue')
    end

    it 'imports state into xref physical_state' do
      import_cell('state', 'solid_powder')
      expect(sample.xref['physical_state']).to eq('solid_powder')
    end

    it 'imports particle size into xref' do
      import_cell('particle size', '20')
      expect(sample.xref['particle_size']).to eq('20')
    end

    it 'imports height as a number' do
      import_cell('height', '5')
      expect(sample.height).to eq(5.0)
    end

    it 'imports storage condition' do
      import_cell('storage condition', 'Glovebox')
      expect(sample.storage_condition).to eq('Glovebox')
    end

    it 'imports stabilizer' do
      import_cell('stabilizer', 'PVP')
      expect(sample.stabilizer).to eq('PVP')
    end

    it 'resolves every exported sample header to a plain column name' do
      ReportHelpers::EXP_MAP_ATTR[:sample].each_value do |map_column|
        next if map_column[1].nil? # internal selections that are never written as a sheet header

        header = map_column[1].delete('"')
        db_column = importer.send(:db_column_for, header, map_column)
        expect(db_column).to match(/\A[a-z_.]+\z/), "#{header.inspect} resolves to #{db_column.inspect}"
      end
    end
  end

  describe '#get_data_from_molfile' do
    context 'when the molfile has a PolymersList block' do
      let(:polymer_molfile) { "some ctab\n> <PolymersList>\ndata" }
      let(:resolved_molecule) { create(:molecule) }
      let(:resolver_result) do
        Import::PolymerMoleculeResolver::Result.new(
          molecule: resolved_molecule, raw_molfile: polymer_molfile, babel_info: {},
        )
      end

      it 'delegates to Import::PolymerMoleculeResolver and adapts its Result into a [molecule, raw_molfile] tuple' do
        allow(Import::PolymerMoleculeResolver).to receive(:call).and_return(resolver_result)

        molecule, raw_molfile = importer.get_data_from_molfile({ 'molfile' => polymer_molfile })

        expect(Import::PolymerMoleculeResolver).to have_received(:call)
          .with(polymer_molfile, defer_pubchem_lookup: importer.instance_variable_get(:@defer_pubchem_lookup))
        expect(molecule).to eq(resolved_molecule)
        expect(raw_molfile).to eq(polymer_molfile)
      end
    end

    context 'when the PolymersList block is empty' do
      # Ketcher emits an empty "> <PolymersList>" block for structures with no polymer at all.
      # Those must take the ordinary molecule path -- routing them through the resolver gives every
      # such row a synthetic POLYMER_<sha> inchikey. The following "> <TextNode>" block is the
      # regression case: it must not be read as PolymersList payload.
      let(:empty_polymer_molfile) do
        "some ctab\nM  END\n> <PolymersList>\n> <TextNode>\n0#0ce7f3#t_95_0#label\n> </TextNode>\n$$$$\n"
      end

      it 'does not delegate to Import::PolymerMoleculeResolver' do
        allow(Import::PolymerMoleculeResolver).to receive(:call)
        allow(Chemotion::OpenBabelService).to receive(:molecule_info_from_molfile).and_return({ inchikey: nil })

        importer.get_data_from_molfile({ 'molfile' => empty_polymer_molfile })

        expect(Import::PolymerMoleculeResolver).not_to have_received(:call)
      end
    end
  end

  describe '#assign_molecule_data' do
    let(:babel_info) do
      { inchikey: 'PARTIALMOL-UHFFFAOYSA-N', is_partial: true, formula: 'C7H8',
        mol_wt: 92.1384, mass: 92.0626, molfile: "partial\n", molfile_version: 'V2000' }
    end

    before { allow(PubchemLookupJob).to receive(:perform_later) }

    it 'returns [nil, molfile, true] when the inchikey is blank' do
      expect(importer.send(:assign_molecule_data, 'molfile', {}, '', {}, 0))
        .to eq([nil, 'molfile', true])
    end

    # get_data_from_smiles resolves the inchikey from the SMILES when babel_info's own is
    # blank. Dropping it on the floor would make find_or_create_by_molfile re-derive
    # babel_info and return nil if that second attempt is blank too, silently losing the row.
    it 'uses the caller-resolved inchikey when babel_info has none' do
      resolved = 'RESOLVEDKEY-UHFFFAOYSA-N'
      info = babel_info.merge(inchikey: nil)

      molecule, = importer.send(:assign_molecule_data, "molfile\n", info, resolved, {}, 0)

      expect(molecule).to be_present
      expect(molecule.inchikey).to eq(resolved)
    end

    # An R-group structure must be stored under the same tuple it was looked up by, or the
    # next import misses it and inserts a duplicate the finder can never see again.
    it 'stores a partial molecule under the is_partial/stripped-formula tuple it was found by' do
      molecule, = importer.send(:assign_molecule_data, "molfile\n", babel_info,
                                babel_info[:inchikey], {}, 0)

      expect(molecule.is_partial).to be true
      expect(molecule.sum_formular).to eq(SumFormula.new('C7H8').remove_fragment('CH3').valid.to_s)
      expect(Molecule.find_by(inchikey: babel_info[:inchikey], is_partial: molecule.is_partial,
                              sum_formular: molecule.sum_formular)).to eq(molecule)
    end

    it 'reuses that row on a second import of the same structure instead of duplicating it' do
      first, = importer.send(:assign_molecule_data, "molfile\n", babel_info, babel_info[:inchikey], {}, 0)

      expect do
        second, = importer.send(:assign_molecule_data, "molfile\n", babel_info, babel_info[:inchikey], {}, 0)
        expect(second.id).to eq(first.id)
      end.not_to change(Molecule, :count)
    end
  end

  describe '#check_required_component_fields' do
    before { allow(importer).to receive(:component_sheet_exists?).and_return(true) }

    # A components sheet exported only for the composition table holds the selected sample
    # identity columns and nothing else, so it carries no structure.
    it 'accepts a sheet holding only sample identity columns, short label and sample type included' do
      importer.instance_variable_set(:@component_header,
                                     ['sample name', 'short label', 'sample type', 'sample uuid'])
      expect { importer.send(:check_required_component_fields) }.not_to raise_error
    end

    it 'still asks for a structure when other component columns are present' do
      importer.instance_variable_set(:@component_header, ['sample uuid', 'molar mass'])
      expect { importer.send(:check_required_component_fields) }.to raise_error(/molfile, or Smiles/)
    end
  end

  describe 'composition table' do
    describe '#parse_composition_table_data' do
      it 'does nothing when workbook has no sample_composition_table sheet' do
        importer.read_file
        allow(importer.xlsx).to receive(:sheets).and_return(['Sample'])
        importer.send(:parse_composition_table_data)
        expect(importer.composition_table_data).to eq({})
      end

      context 'when sample_composition_table sheet is present' do # rubocop:disable RSpec/NestedGroups
        let(:comp_sheet) do
          sheet = instance_double(Roo::Excelx, 'comp_sheet')
          allow(sheet).to receive(:row).with(1).and_return(
            ['Sample UUID', 'Source', 'Weight ratio exp.', 'Molar Mass (g/mol)'],
          )
          allow(sheet).to receive(:row).with(2).and_return(
            ['uuid-abc', '50% Pd', 50.0, 106.4],
          )
          allow(sheet).to receive(:row).with(3).and_return(
            ['uuid-abc', '50% support', 50.0, 200.0],
          )
          allow(sheet).to receive(:last_row).and_return(3)
          sheet
        end

        before do
          importer.read_file
          allow(importer.xlsx).to receive(:sheets).and_return(%w[sheet1 sample_composition_table])
          allow(importer.xlsx).to receive(:sheet).with('sample_composition_table').and_return(comp_sheet)
          importer.send(:parse_composition_table_data)
        end

        # rubocop:disable RSpec/MultipleExpectations
        it 'parses rows into composition_table_data keyed by sample uuid' do
          expect(importer.composition_table_data.keys).to include('uuid-abc')
          rows = importer.composition_table_data['uuid-abc']
          expect(rows.size).to eq(2)
          expect(rows[0]).to eq(source: '50% Pd', weight_ratio_exp: 50.0, molar_mass: 106.4)
          expect(rows[1]).to eq(source: '50% support', weight_ratio_exp: 50.0, molar_mass: 200.0)
        end
        # rubocop:enable RSpec/MultipleExpectations
      end
    end

    describe '#imported_sample_type' do
      let(:uuid) { 'exported-sample-uuid' }
      let(:row) { { 'sample uuid' => uuid } }

      def type_for(row)
        importer.send(:imported_sample_type, row)
      end

      it 'keeps a re-imported HierarchicalMaterial sample hierarchical, though its components are listed' do
        importer.instance_variable_set(:@sample_with_components, [uuid])
        importer.instance_variable_set(:@composition_table_data, { uuid => [{ source: 'Pd' }] })
        expect(type_for(row)).to eq(Sample::SAMPLE_TYPE_HIERARCHICAL_MATERIAL)
      end

      it 'types a sample with listed components and no composition table as Mixture' do
        importer.instance_variable_set(:@sample_with_components, [uuid])
        expect(type_for(row)).to eq(Sample::SAMPLE_TYPE_MIXTURE)
      end

      it 'follows an explicit hierarchical sample type cell' do
        expect(type_for({ 'Sample Type' => 'hierarchical' })).to eq(Sample::SAMPLE_TYPE_HIERARCHICAL_MATERIAL)
      end

      it 'leaves the type alone for a plain sample row' do
        expect(type_for(row)).to be_nil
      end
    end

    describe '#assign_dimension_units' do
      # Every "<name> unit" column the sample export writes into sample_details, keyed by its header.
      let(:exported_unit_headers) do
        ReportHelpers::EXP_MAP_ATTR[:sample].each_with_object({}) do |(key, (expression, header)), map|
          next unless expression.start_with?("s.sample_details->>'") && key.to_s.end_with?('_unit')

          map[header.delete('"')] = key.to_s
        end
      end
      let(:new_sample) { Sample.new }

      def assign_units(row)
        importer.send(:assign_dimension_units, new_sample, row)
        new_sample.sample_details || {}
      end

      it 'reads back every unit header the export writes, including multi-word ones' do
        row = exported_unit_headers.keys.index_with { 'nm' }

        details = assign_units(row)

        expect(exported_unit_headers.keys).to include('sieve fraction unit', 'layer thickness unit')
        exported_unit_headers.each_value { |unit_key| expect(details[unit_key]).to eq('nm'), unit_key }
      end

      it 'keeps a non-default sieve fraction and layer thickness unit on re-import' do
        details = assign_units('sieve fraction unit' => 'mm', 'layer thickness unit' => 'nm')

        expect(details).to include('sieve_fraction_unit' => 'mm', 'layer_thickness_unit' => 'nm')
      end

      it 'still accepts the underscored header spelling' do
        expect(assign_units('layer_thickness_unit' => 'nm')).to include('layer_thickness_unit' => 'nm')
      end

      it 'leaves sample_details alone when the unit cell is blank' do
        expect(assign_units('sieve fraction unit' => ' ')).to be_empty
      end
    end

    describe '#apply_composition_table_data' do # rubocop:disable RSpec/MultipleMemoizedHelpers
      let(:sample_with_uuid) { create(:valid_sample) }
      let(:sample_uuid) { 'test-composition-uuid' }
      let(:row_with_uuid) { { 'sample uuid' => sample_uuid } }
      let(:dummy_molecule) { instance_double(Molecule, id: 1) }

      before do
        importer.instance_variable_set(:@composition_table_data, {
                                         sample_uuid => [
                                           { source: '60% Pd', weight_ratio_exp: 60.0, molar_mass: 106.4 },
                                           { source: '40% support', weight_ratio_exp: 40.0, molar_mass: 200.0 },
                                         ],
                                       })
        allow(Molecule).to receive(:find_or_create_dummy).and_return(dummy_molecule)
      end

      # rubocop:disable RSpec/MultipleExpectations
      it 'creates HierarchicalMaterial components with source, weight_ratio_exp, molar_mass' do
        importer.send(:apply_composition_table_data, sample_with_uuid, row_with_uuid)
        sample_with_uuid.reload
        hm = sample_with_uuid.components.where(name: Sample::SAMPLE_TYPE_HIERARCHICAL_MATERIAL).order(:position)
        expect(hm.count).to eq(2)
        expect(hm.first.component_properties['source']).to eq('60% Pd')
        expect(hm.first.component_properties['weight_ratio_exp']).to eq(60.0)
        expect(hm.first.component_properties['molar_mass']).to eq(106.4)
        expect(hm.second.component_properties['source']).to eq('40% support')
      end
      # rubocop:enable RSpec/MultipleExpectations

      it 'updates sample_type to HierarchicalMaterial when not already hierarchical or mixture' do
        sample_with_uuid.update!(sample_type: 'Micromolecule')
        importer.send(:apply_composition_table_data, sample_with_uuid, row_with_uuid)
        sample_with_uuid.reload
        expect(sample_with_uuid.sample_type).to eq(Sample::SAMPLE_TYPE_HIERARCHICAL_MATERIAL)
      end

      # A re-imported HM sample was first typed Mixture because its components are on the
      # components sheet; composition-table data only exists for HM samples.
      it 'turns a sample typed Mixture into HierarchicalMaterial' do
        sample_with_uuid.update!(sample_type: Sample::SAMPLE_TYPE_MIXTURE)
        importer.send(:apply_composition_table_data, sample_with_uuid, row_with_uuid)
        expect(sample_with_uuid.reload.sample_type).to eq(Sample::SAMPLE_TYPE_HIERARCHICAL_MATERIAL)
      end

      it 'does nothing when sample uuid is blank in row' do
        importer.send(:apply_composition_table_data, sample_with_uuid, { 'sample uuid' => '' })
        sample_with_uuid.reload
        expect(sample_with_uuid.components.where(name: Sample::SAMPLE_TYPE_HIERARCHICAL_MATERIAL).count).to eq(0)
      end

      # The export lists the rows by calc. wt.%, not by position, so the order differs from the
      # components' order.
      context 'when the sample already has its components' do # rubocop:disable RSpec/NestedGroups
        before do
          sample_with_uuid.update!(sample_type: Sample::SAMPLE_TYPE_HIERARCHICAL_MATERIAL)
          sample_with_uuid.components.create!(name: Sample::SAMPLE_TYPE_HIERARCHICAL_MATERIAL, position: 0,
                                              component_properties: { 'source' => '40% support',
                                                                      'template_id' => 70 })
          sample_with_uuid.components.create!(name: Sample::SAMPLE_TYPE_HIERARCHICAL_MATERIAL, position: 1,
                                              component_properties: { 'source' => '60% Pd', 'template_id' => 2 })
        end

        it 'puts each row on the component with the same source' do
          importer.send(:apply_composition_table_data, sample_with_uuid, row_with_uuid)

          by_template = sample_with_uuid.components.reload.to_h do |c|
            [c.component_properties['template_id'], c.component_properties.slice('source', 'molar_mass')]
          end
          expect(by_template).to eq(70 => { 'source' => '40% support', 'molar_mass' => 200.0 },
                                    2 => { 'source' => '60% Pd', 'molar_mass' => 106.4 })
        end
      end

      it 'notes on the row when the composition table cannot be applied' do
        allow(Molecule).to receive(:find_or_create_dummy).and_raise(StandardError, 'boom')
        importer.instance_variable_set(:@current_row_number, 2)

        importer.send(:apply_composition_table_data, sample_with_uuid, row_with_uuid)

        notes = importer.instance_variable_get(:@field_notes)[2]
        expect(notes.map { |n| n[:header] }).to include('composition table')
      end

      it 'does nothing when composition_table_data has no entry for sample uuid' do
        importer.instance_variable_set(:@composition_table_data, {})
        importer.send(:apply_composition_table_data, sample_with_uuid, row_with_uuid)
        sample_with_uuid.reload
        expect(sample_with_uuid.components.where(name: Sample::SAMPLE_TYPE_HIERARCHICAL_MATERIAL).count).to eq(0)
      end
    end
  end
end
