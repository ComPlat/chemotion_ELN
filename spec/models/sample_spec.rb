# frozen_string_literal: true

# == Schema Information
#
# Table name: samples
#
#  id                  :integer          not null, primary key
#  ancestry            :string           default("/"), not null
#  boiling_point       :numrange
#  created_by          :integer
#  decoupled           :boolean          default(FALSE), not null
#  deleted_at          :datetime
#  density             :float            default(0.0)
#  deprecated_solvent  :string           default("")
#  description         :text             default("")
#  dry_solvent         :boolean          default(FALSE)
#  external_label      :string           default("")
#  identifier          :string
#  imported_readout    :string
#  impurities          :string           default("")
#  inventory_sample    :boolean          default(FALSE)
#  is_top_secret       :boolean          default(FALSE)
#  location            :string           default("")
#  melting_point       :numrange
#  metrics             :string           default("mmm")
#  molarity_unit       :string           default("M")
#  molarity_value      :float            default(0.0)
#  molecular_mass      :float
#  molfile             :binary
#  molfile_version     :string(20)
#  name                :string
#  purity              :float            default(1.0)
#  real_amount_unit    :string
#  real_amount_value   :float
#  sample_details      :jsonb
#  sample_svg_file     :string
#  sample_type         :string           default("Micromolecule")
#  short_label         :string
#  solvent             :jsonb
#  stereo              :jsonb
#  sum_formula         :string
#  target_amount_unit  :string           default("g")
#  target_amount_value :float            default(0.0)
#  xref                :jsonb
#  created_at          :datetime         not null
#  updated_at          :datetime         not null
#  fingerprint_id      :integer
#  molecule_id         :integer
#  molecule_name_id    :integer
#  user_id             :integer
#
# Indexes
#
#  index_samples_on_ancestry          (ancestry) WHERE (deleted_at IS NULL)
#  index_samples_on_deleted_at        (deleted_at)
#  index_samples_on_identifier        (identifier)
#  index_samples_on_inventory_sample  (inventory_sample)
#  index_samples_on_molecule_name_id  (molecule_name_id)
#  index_samples_on_sample_id         (molecule_id)
#  index_samples_on_short_label       (short_label)
#  index_samples_on_user_id           (user_id)
#
require 'rails_helper'
require Rails.root.join 'spec/concerns/taggable.rb'

RSpec.describe Sample do
  describe 'MOF molecule validation' do
    let(:sample) do
      build(:sample, sample_type: described_class::SAMPLE_TYPE_MOF, creator: build_stubbed(:user),
                     collections: [build_stubbed(:collection)], molecule: nil, molfile: nil)
    end

    it 'rejects a missing molecule before the create callbacks run' do
      allow(sample).to receive(:check_molecule_name).and_call_original

      expect { sample.save! }.to raise_error(ActiveRecord::RecordInvalid, /Molecule can't be blank/)
      expect(sample).not_to have_received(:check_molecule_name)
    end

    it 'requires a resolved molecule even when a molfile is supplied' do
      sample.molfile = build(:molfile, type: :water)

      expect(sample).not_to be_valid
      expect(sample.errors[:molecule]).to include("can't be blank")
    end

    it 'rejects a nonexistent molecule reference' do
      sample.molecule_id = -1

      expect(sample).not_to be_valid
      expect(sample.errors[:molecule]).to include("can't be blank")
    end

    it 'accepts a resolved molecule without requiring a redundant sample molfile' do
      sample.molecule = build_stubbed(:molecule)

      expect(sample).to be_valid
    end

    it 'also requires a molecule when validating an update' do
      expect(sample.valid?(:update)).to be(false)
      expect(sample.errors[:molecule]).to include("can't be blank")
    end

    [Sample::SAMPLE_TYPE_MICROMOLECULE, Sample::SAMPLE_TYPE_MIXTURE].each do |sample_type|
      it "does not add the MOF molecule requirement to #{sample_type}" do
        sample.sample_type = sample_type

        expect(sample).to be_valid
      end
    end
  end

  describe 'MOF component cleanup' do
    let(:sample) { create(:sample, sample_type: described_class::SAMPLE_TYPE_MIXTURE) }
    let!(:component) { create(:component, sample: sample) }

    it 'removes only this sample\'s components when switching to MOF' do
      other_mixture = create(:sample, sample_type: described_class::SAMPLE_TYPE_MIXTURE)
      other_component = create(:component, sample: other_mixture)

      sample.update!(sample_type: described_class::SAMPLE_TYPE_MOF)

      expect(sample.reload.components).to be_empty
      expect(other_mixture.reload.components).to contain_exactly(other_component)
      expect(Molecule.exists?(component.component_properties['molecule_id'])).to be(true)
    end

    it 'keeps components when saving a mixture' do
      sample.update!(name: 'Updated mixture')

      expect(sample.reload.components).to contain_exactly(component)
    end

    it 'removes legacy components on the next MOF save' do
      sample.update!(sample_type: described_class::SAMPLE_TYPE_MOF)
      legacy_component = create(:component, sample: sample)

      sample.update!(name: 'Updated MOF')

      expect(sample.reload.components).to be_empty
      expect(Component.exists?(legacy_component.id)).to be(false)
    end

    it 'keeps components when the type change fails validation' do
      expect do
        sample.update!(sample_type: described_class::SAMPLE_TYPE_MOF, purity: 2)
      end.to raise_error(ActiveRecord::RecordInvalid)

      expect(sample.reload.sample_type).to eq(described_class::SAMPLE_TYPE_MIXTURE)
      expect(sample.components).to contain_exactly(component)
    end

    it 'rolls back component removal with the sample update' do
      described_class.transaction do
        sample.update!(sample_type: described_class::SAMPLE_TYPE_MOF)
        raise ActiveRecord::Rollback
      end

      expect(sample.reload.sample_type).to eq(described_class::SAMPLE_TYPE_MIXTURE)
      expect(sample.components).to contain_exactly(component)
    end
  end

  describe 'creation' do
    let(:sample) { create(:sample) }

    it 'is possible to create a valid sample' do
      expect(sample.valid?).to be(true)
    end

    it 'has molecule_name_id' do
      expect(sample.molecule_name_id).not_to be_blank
    end
  end

  describe 'taggable' do
    # it_behaves_like 'taggable_element_before_and_after_create'
    # it_behaves_like 'taggable_element_before_and_after_collection_update'
    # it_behaves_like 'taggable_reaction_sample_before_and_after_update'
    it_behaves_like 'taggable_element_before_and_after_analyses_update'
  end

  describe 'after creation' do
    let(:sample)  { create(:sample) }
    let(:samples) { create_list(:sample, 500) }

    it 'has a CodeLog' do
      expect(sample.code_log.value).to match(/\d{40}/)
      expect(sample.code_log.id).to match(
        /^[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/i,
      )
    end
  end

  describe 'deletion' do
    let(:sample) { create(:sample) }
    let(:starting_material_reaction) { create(:reaction) }
    let(:wellplate)  { create(:wellplate) }
    let(:well)       { create(:well, sample: sample, wellplate: wellplate) }
    let(:collection) { create(:collection) }

    before do
      # CollectionsSample.create!(sample: sample, collection: collection)
      ReactionsStartingMaterialSample.create!(sample: sample, reaction: starting_material_reaction)
      sample.destroy
      wellplate.reload
    end

    # TODO: check that the associations are not destroyed
    it 'does not destroy associations for reaction' do
      expect(collection.collections_samples).to eq []
      expect(sample.reactions_starting_material_samples).to eq []
      # expect(reaction1.reactions_starting_material_samples).to eq sample.reactions_starting_material_samples
      # expect(reaction1.reactions_reactant_samples).to eq sample
      # expect(reaction2.reactions_product_samples).to eq sample
      # expect(wellplate.wells).to eq []
    end

    it 'only soft deletes sample' do
      expect(described_class.with_deleted).to eq [sample]
    end

    it 'also destroys corresponding CodeLog' do
      expect(CodeLog.where(source: 'sample', source_id: sample.id)).to be_empty
    end
  end

  describe 'for_ui_state scope' do
    let(:first_collection) { create(:collection) }
    let(:second_collection) { create(:collection) }
    let(:first_sample) { create(:sample) }
    let(:second_sample) { create(:sample) }
    let(:third_sample) { create(:sample) }

    let(:ui_state) do
      {
        all: true,
        included_ids: [],
        excluded_ids: [],
        collection_id: first_collection.id,
      }
    end

    before do
      CollectionsSample.create!(collection: first_collection, sample: first_sample)
      CollectionsSample.create!(collection: first_collection, sample: second_sample)
      CollectionsSample.create!(collection: second_collection, sample: third_sample)
    end

    it 'returns samples according to ui_state' do
      expect(described_class.for_ui_state(ui_state)).to contain_exactly(first_sample, second_sample)
    end
  end

  context 'when updating molfile' do
    let(:molfile) do
      <<~MOLFILE
        H2O Water 7732185
        ##CCCBDB 8251509:58
        Geometry Optimized at HF/STO-3G
          3  2  0  0  0  0  0  0  0  0    V2000
            0.0000    0.0000    0.1271 O  0000000000000000000
            0.0000    0.7580   -0.5085 H  0000000000000000000
            0.0000   -0.7580   -0.5085 H  0000000000000000000
          1  2  1  0     0  0
          1  3  1  0     0  0
        M  END
      MOLFILE
    end
    let(:sample) { build(:sample, molfile: molfile) }
    # PubChem-derived fields (iupac_name/names) are no longer populated synchronously at save
    # time — enrichment is deferred to the async job (C2). Only the babel-derived structure
    # data is available immediately.
    let(:mol_attributes) do
      {
        'boiling_point' => nil,
        'density' => 0.0,
        'inchikey' => 'XLYOFNOQVPJJNP-UHFFFAOYSA-N',
        'inchistring' => 'InChI=1S/H2O/h1H2',
        'melting_point' => nil,
        'molecular_weight' => 18.01528,
        #  "molecule_svg_file" => "XLYOFNOQVPJJNP-UHFFFAOYSA-N.svg", #todo
        'molfile' => molfile.rstrip,
        'sum_formular' => 'H2O',
      }
    end

    before do
      sample.collections << build(:collection)
      sample.creator = build(:person)
    end

    it 'creates a molecule' do
      sample.save!
      molecule = sample.molecule
      expect(molecule).to be_present
    end

    it 'retrieves molecule information' do
      sample.save!
      molecule = sample.molecule
      mol_attributes.each do |k, v|
        expect(molecule.attributes[k]).to eq(v)
      end
    end

    it 'defers PubChem-derived names to async enrichment' do
      sample.save!
      molecule = sample.molecule

      # not populated synchronously on the create path (C2)
      expect(molecule.iupac_name).to be_nil

      # the async enrich path (PubchemLookupJob -> Molecule#enrich_from_pubchem) backfills
      # the iupac_name column and molecule_names records.
      molecule.enrich_from_pubchem
      expect(molecule.reload.iupac_name).to eq('oxidane')
      expect(molecule.molecule_names.where(description: 'iupac_name').pluck(:name)).to include('water', 'oxidane')
    end

    it 'binds molecule_name to the sum formula while enrichment is still pending' do
      sample.save!

      expect(sample.molecule_name.description).to eq('sum_formular')
      expect(sample.molecule_name.name).to eq('H2O')
    end

    # Sample's before_create :check_molecule_name runs while iupac_name is still nil, and
    # #update_molecule_name only re-evaluates when molecule_id changes — so without the
    # re-point in #assign_pubchem_names_and_cid! the sample would show and export as H2O
    # forever, even after enrichment supplied the real name.
    it 're-points molecule_name to the IUPAC row once enrichment lands' do
      sample.save!

      sample.molecule.enrich_from_pubchem

      expect(sample.reload.molecule_name.description).to eq('iupac_name')
      expect(sample.molecule_name.name).to eq('oxidane')
    end

    it 'leaves a user-chosen molecule_name alone when enrichment lands' do
      sample.save!
      chosen = sample.molecule.molecule_names.create!(name: 'my label', description: 'defined by user 1')
      sample.update_columns(molecule_name_id: chosen.id) # rubocop:disable Rails/SkipsModelValidations

      sample.molecule.enrich_from_pubchem

      expect(sample.reload.molecule_name_id).to eq(chosen.id)
    end

    # find_or_create_by returns an unsaved record when MoleculeName's SAFE_NAME_REGEX rejects
    # the name, and PubChem does return names carrying zero-width/bidi characters. Re-pointing
    # to its nil id would unbind every sample of the molecule without raising, since
    # belongs_to :molecule_name is optional.
    # Sample is multisearchable against molecule_iupac_name, and that document is built from an
    # after_save callback. Deferred enrichment means the name is nil when the sample is saved,
    # and neither update_columns nor update_all fires a Sample save — so without an explicit
    # rebuild the sample stays unfindable by its IUPAC name in global search, permanently.
    it 'refreshes the search document so the sample is findable by its IUPAC name' do
      sample.save!
      expect(PgSearch.multisearch('oxidane').where(searchable: sample)).to be_empty

      sample.molecule.enrich_from_pubchem

      expect(PgSearch.multisearch('oxidane').where(searchable: sample)).not_to be_empty
    end

    it 'leaves bindings untouched when the IUPAC name fails validation' do
      sample.save!
      before = sample.molecule_name_id
      expect(before).to be_present

      sample.molecule.assign_pubchem_names_and_cid!(
        cid: '962', iupac_name: "oxi\u200Ddane", names: [],
      )

      expect(sample.reload.molecule_name_id).to eq(before)
    end

    # #Fixme : now file are anonymised
    # it 'should create the molecule svg file' do
    #  expect(File).to receive(:new)
    #  .with('public/images/molecules/XLYOFNOQVPJJNP-UHFFFAOYSA-N.svg','w+').and_call_original
    #  sample.save
    # end
  end

  context 'when creating sample with multiple_R molfile and can failure' do
    let(:multiple_r_molfile) { file_fixture('structures/molfiles/multiple_R.mol').read }
    let(:sample) { build(:sample, molfile: multiple_r_molfile, molecule: nil) }
    let(:molecule) { create(:molecule, cano_smiles: '') }
    let(:babel_info) do
      {
        inchikey: 'KU141-INDEX-INCHIKEY',
        is_partial: false,
        version: 'V3000',
        cano_smiles: '',
      }
    end

    before do
      sample.collections << build(:collection)
      sample.creator = build(:person)
      allow(Chemotion::OpenBabelService).to receive(:molecule_info_from_molfile).and_return(babel_info)
      allow(Molecule).to receive(:find_or_create_by_molfile).and_return(molecule)
      allow(Fingerprint).to receive(:find_or_create_by_molfile).and_return(nil)
      allow(sample).to receive(:attach_svg)
    end

    it 'creates the sample and keeps canonical smiles empty' do
      expect(sample.save).to be(true)
      expect(sample.molecule).to eq(molecule)
      expect(sample.molecule.cano_smiles).to eq('')
    end
  end

  context 'when counting samples created by user' do
    let(:user) { create(:person) }

    before do
      create_list(:sample, 3, creator: user)
    end

    it 'associates the samples with its creator' do
      expect(described_class.last.creator).to eq(user)
      expect(user.samples_created.count).to eq(3)
    end

    it 'counts samples created by user' do
      user.reload
      expect(user.counters['samples'].to_i).to eq(3)
    end
  end

  context 'when counting subsamples created per sample' do
    let(:sample) { create(:sample) }

    before do
      create_list(:sample, 3, parent: sample)
    end

    it 'associates the subsamples with its parent' do
      expect(sample.children.count).to eq(3)
    end
  end

  describe '#create_subsample' do
    let(:user) { create(:person) }
    let(:collection) { create(:collection, user: user) }
    let(:sample) { create(:sample, creator: user, collections: [collection]) }

    it 'drops the inventory label and keeps the other xref entries' do
      sample.update_columns(xref: { 'inventory_label' => 'INV-1', 'cas' => '50-00-0' }) # rubocop:disable Rails/SkipsModelValidations

      subsample = sample.create_subsample(user, [collection.id])

      expect(subsample.xref).to eq('inventory_label' => nil, 'cas' => '50-00-0')
      expect(sample.reload.xref['inventory_label']).to eq('INV-1')
    end

    context 'when the sample has no xref (created before it defaulted to {})' do
      before { sample.update_columns(xref: nil) } # rubocop:disable Rails/SkipsModelValidations

      it 'creates the subsample' do
        subsample = sample.create_subsample(user, [collection.id])

        expect(subsample).to be_persisted
        expect(subsample.parent).to eq(sample)
        expect(subsample.xref).to eq('inventory_label' => nil)
      end
    end
  end

  describe 'unit conversion' do
    let(:sample) { create(:sample) }

    context 'when given l & molarity' do
      before do
        sample.target_amount_value = 0.001991
        sample.target_amount_unit = 'l'
        sample.molarity_value = 1.23
        sample.density = 0
        sample.save!
      end

      it 'returns correct values' do
        expect(sample.amount_g.round(3)).to eq(0.044)
        expect(sample.amount_ml.round(3)).to eq(1.991)
        expect(sample.amount_mmol.round(3)).to eq(2.449)
      end
    end

    context 'when given l' do
      before do
        sample.target_amount_value = 0.002231
        sample.target_amount_unit = 'l'
        sample.molarity_value = 0
        sample.density = 0
        sample.save!
      end

      it 'returns correct values' do
        expect(sample.amount_g.round(3)).to eq(0.0)
        expect(sample.amount_ml.round(3)).to eq(2.231)
        expect(sample.amount_mmol.round(3)).to eq(0.0)
      end
    end

    context 'when given mol' do
      before do
        sample.target_amount_value = 0.00119
        sample.target_amount_unit = 'mol'
        sample.molarity_value = 0
        sample.density = 0
        sample.save!
      end

      it 'returns correct values' do
        expect(sample.amount_g.round(3)).to eq(0.021)
        expect(sample.amount_ml.round(3)).to eq(0.0)
        expect(sample.amount_mmol.round(3)).to eq(1.19)
      end
    end
  end

  describe 'create private note' do
    let(:reaction) { create(:reaction) }
    let(:note1) do
      create(:private_note, content: 'Note 1', noteable_id: reaction.id, noteable_type: 'Reaction')
    end

    before do
      reaction.update(private_notes: [note1])
    end

    it 'is possible to create a valid private note' do
      expect(reaction.private_notes).not_to be_nil
    end

    context 'when content is valid' do
      let(:n) { reaction.private_notes[0] }

      it 'is content valid' do
        expect(n.content).to eq note1.content
      end
    end
  end

  describe 'auto_set_short_label' do
    let(:sample) { create(:sample) }

    context 'when short label is "NEW SAMPLE"' do
      before do
        sample.short_label = 'NEW SAMPLE'
        sample.save!
        sample.send :auto_set_short_label
      end

      it 'short label is the user label' do
        expected_short_label = "#{sample.creator.name_abbreviation}-#{sample.creator.counters['samples']}"
        expect(sample.short_label).to eq expected_short_label
      end
    end
  end

  describe '#convert_amount_to_mol' do
    let(:molecule) { create(:molecule, molecular_weight: 100.0) }
    let(:sample) { create(:sample, molecule: molecule, purity: 1.0, density: 1.2, molarity_value: 0.5) }

    context 'with grams unit' do
      it 'converts grams to moles using molecular weight and purity' do
        result = sample.convert_amount_to_mol(200, 'g')
        expect(result).to eq(2.0) # (200g * 1.0) / 100g/mol = 2.0 mol
      end

      it 'returns nil when molecular weight is missing' do
        sample.molecule.update(molecular_weight: nil)
        result = sample.convert_amount_to_mol(200, 'g')
        expect(result).to be_nil
      end

      it 'applies purity in conversion' do
        sample.update(purity: 0.8)
        result = sample.convert_amount_to_mol(100, 'g')
        expect(result).to eq(0.8) # (100g * 0.8) / 100g/mol = 0.8 mol
      end
    end

    context 'with mol unit' do
      it 'returns the amount as-is for mol unit' do
        result = sample.convert_amount_to_mol(2.5, 'mol')
        expect(result).to eq(2.5)
      end
    end

    context 'with liters unit and molarity with density' do
      it 'converts liters to moles using density' do
        result = sample.convert_amount_to_mol(2.0, 'l')
        expect(result).to eq(24)
      end

      it 'convert using density when molarity is zero' do
        sample.update(molarity_value: 0.0)
        result = sample.convert_amount_to_mol(2.0, 'l')
        expect(result).to eq(24)
      end
    end

    context 'with liters unit but no molarity' do
      before { sample.update(molarity_value: 0.0) }

      it 'converts liters to moles using density and molecular weight' do
        result = sample.convert_amount_to_mol(1.0, 'l')
        # 1.0L * 1.2g/ml * 1000 * 1.0 / 100g/mol = 12.0 mol
        expect(result).to eq(12.0)
      end

      it 'returns nil when density is missing' do
        sample.update(density: 0.0)
        result = sample.convert_amount_to_mol(1.0, 'l')
        expect(result).to be_nil
      end
    end

    context 'with invalid inputs' do
      it 'returns nil for nil amount' do
        result = sample.convert_amount_to_mol(nil, 'g')
        expect(result).to be_nil
      end

      it 'returns nil for non-finite amount' do
        result = sample.convert_amount_to_mol(Float::INFINITY, 'g')
        expect(result).to be_nil
      end

      it 'returns nil for unknown unit' do
        result = sample.convert_amount_to_mol(100, 'unknown')
        expect(result).to be_nil
      end
    end
  end

  describe '#coerce_amount' do
    let(:sample) { create(:sample) }

    it 'converts valid numeric strings to float' do
      result = sample.send(:coerce_amount, '123.45')
      expect(result).to eq(123.45)
    end

    it 'converts integers to float' do
      result = sample.send(:coerce_amount, 100)
      expect(result).to eq(100.0)
    end

    it 'returns nil for nil input' do
      result = sample.send(:coerce_amount, nil)
      expect(result).to be_nil
    end

    it 'returns nil for non-finite numbers' do
      result = sample.send(:coerce_amount, Float::INFINITY)
      expect(result).to be_nil
    end
  end

  describe 'unit conversion helper methods' do
    let(:molecule) { create(:molecule, molecular_weight: 180.0) }
    let(:sample) { create(:sample, molecule: molecule, purity: 0.9, density: 1.1, molarity_value: 2.0) }

    describe '#convert_liters_to_moles' do
      it 'uses molarity when available' do
        sample.update(density: 0.0)
        result = sample.send(:convert_liters_to_moles, 0.5)
        expect(result).to eq(1.0) # 0.5L * 2.0mol/L = 1.0 mol
      end

      it 'uses density and molecular weight when no molarity' do
        sample.update(molarity_value: 0.0)
        result = sample.send(:convert_liters_to_moles, 1.0)
        # 1.0L * 1.1g/ml * 1000 * 0.9 / 180g/mol = 5.5 mol
        expect(result).to eq(5.5)
      end
    end

    describe '#convert_grams_to_moles' do
      it 'converts grams using molecular weight and purity' do
        result = sample.send(:convert_grams_to_moles, 200)
        expect(result).to eq(1.0) # (200g * 0.9) / 180g/mol = 1.0 mol
      end
    end

    describe '#valid_molecular_weight?' do
      it 'returns true for valid molecular weight' do
        result = sample.send(:valid_molecular_weight?)
        expect(result).to be true
      end

      it 'returns false when molecule is nil' do
        molecule.update(molecular_weight: nil)
        result = sample.send(:valid_molecular_weight?)
        expect(result).to be false
      end

      it 'returns false when molecular weight is zero' do
        sample.molecule.update(molecular_weight: 0.0)
        result = sample.send(:valid_molecular_weight?)
        expect(result).to be false
      end
    end
  end

  describe 'the picture of a sample with shapes' do
    let(:pictures) { [] }
    let(:molfile) { Rails.root.join('spec/fixtures/surface_chemistry/pure.mol').read }
    let(:other_molfile) { Rails.root.join('spec/fixtures/surface_chemistry/mixed.mol').read }
    let(:sample) { create(:sample, creator: create(:person), molecule: create(:molecule, is_partial: true)) }
    let(:client_svg) { '<svg xmlns="http://www.w3.org/2000/svg"><title>epam-ketcher-ssc</title><image/></svg>' }

    def composed(molfile)
      key = Chemotion::SurfaceSvgComposer.new(Chemotion::SurfaceDrawing.new(molfile)).key
      %(<svg xmlns="http://www.w3.org/2000/svg" data-surface-key="#{key}"><image/></svg>)
    end

    def picture_file(name)
      Rails.public_path.join('images', 'samples', name).tap { |path| pictures << path }
    end

    # What the dialog leaves behind: a temporary file that the client names when it saves the sample.
    def upload(svg)
      name = "TMPFILE#{SecureRandom.hex(32)}.svg"
      File.write(picture_file(name), svg)
      name
    end

    def stored
      sample.sample_svg_file && File.read(picture_file(sample.sample_svg_file))
    end

    before do
      allow(PubChem).to receive_messages(fetch_record_from_inchikey: [nil, :not_found], get_molfile_by_smiles: nil)
      allow(Molecule).to receive(:svg_reprocess) { |_svg, source| composed(source) }
      sample.update!(molfile: molfile)
      stored
    end

    after { pictures.each { |path| FileUtils.rm_f(path) } }

    it 'is drawn from the molfile' do
      expect(Chemotion::SurfaceSvgComposer.current?(stored, molfile)).to be(true)
    end

    it 'is not the picture that the client sent' do
      sample.update!(molfile: other_molfile, sample_svg_file: upload(client_svg))
      expect(Chemotion::SurfaceSvgComposer.current?(stored, other_molfile)).to be(true)
    end

    it 'is not a new picture that the client sent for the same molfile' do
      sample.update!(sample_svg_file: upload(client_svg))
      expect(Chemotion::SurfaceSvgComposer.current?(stored, molfile)).to be(true)
    end

    it 'is not drawn again when the dialog already had it drawn', :aggregate_failures do
      RSpec::Mocks.space.proxy_for(Molecule).reset
      allow(Molecule).to receive(:svg_reprocess)
      sample.update!(molfile: other_molfile, sample_svg_file: upload(composed(other_molfile)))
      expect(Chemotion::SurfaceSvgComposer.current?(stored, other_molfile)).to be(true)
      expect(Molecule).not_to have_received(:svg_reprocess)
    end

    it 'is removed when the new drawing cannot be drawn', :aggregate_failures do
      allow(Molecule).to receive(:svg_reprocess).and_return(nil)
      sample.update!(molfile: other_molfile, sample_svg_file: upload(client_svg))
      expect(sample.reload.sample_svg_file).to be_nil
      expect(sample.molfile).to eq(other_molfile)
    end

    context 'when it cannot be drawn again (no Indigo, or a drawing the composer refuses)' do
      before do
        File.write(picture_file(sample.sample_svg_file), client_svg) # a picture from before this editor
        allow(Molecule).to receive(:svg_reprocess).and_return(nil)
      end

      it 'stays on a split, as on the sample it was split from', :aggregate_failures do
        user = create(:person)
        split = sample.create_subsample(user, [create(:collection, user: user).id])
        expect(split.reload.sample_svg_file).to eq(sample.sample_svg_file)
        expect(Molecule).to have_received(:svg_reprocess).at_least(:once)
      end

      it 'stays when the client sends none for the same molfile' do
        name = sample.sample_svg_file
        sample.update!(sample_svg_file: nil)
        expect(sample.reload.sample_svg_file).to eq(name)
      end

      it 'is not replaced by a picture that the client sent for the same molfile', :aggregate_failures do
        name = sample.sample_svg_file
        tmp = upload(client_svg)
        sample.update!(sample_svg_file: tmp)
        expect(sample.reload.sample_svg_file).to eq(name)
        expect(picture_file(tmp)).not_to exist
      end
    end

    it 'removes the temporary file of the client once the picture is drawn' do
      tmp = upload(client_svg)
      sample.update!(molfile: other_molfile, sample_svg_file: tmp)
      expect(picture_file(tmp)).not_to exist
    end

    it 'is drawn on the next save when there was none' do
      sample.update_columns(sample_svg_file: nil) # rubocop:disable Rails/SkipsModelValidations
      sample.reload.update!(name: 'renamed')
      expect(Chemotion::SurfaceSvgComposer.current?(stored, molfile)).to be(true)
    end

    it 'is not replaced by the picture of the molecule, which other samples share', :aggregate_failures do
      sample.molecule.update!(is_partial: false)
      sample.update_columns(sample_svg_file: nil) # rubocop:disable Rails/SkipsModelValidations
      expect(sample.molecule.molecule_svg_file).to be_present
      expect(sample.get_svg_path).to be_nil
      allow(sample.molecule).to receive(:current_svg_full_path).and_return('molecule.svg')
      expect(sample.current_svg_full_path).to be_nil
    end

    context 'with an R group but no shapes' do
      let(:molfile) { build(:molfile, type: :cubane) }
      let(:drawn) { '<svg xmlns="http://www.w3.org/2000/svg"><circle/></svg>' }

      before { allow(Molecule).to receive(:svg_reprocess).and_return(drawn) }

      it 'is drawn when there is none, as a partial molecule has no picture of its own' do
        sample.update_columns(sample_svg_file: nil) # rubocop:disable Rails/SkipsModelValidations
        sample.reload.update!(name: 'renamed')
        expect(stored).to include('<circle')
      end

      it 'is a new picture that the client sent for the same molfile' do
        sample.update!(sample_svg_file: upload(client_svg))
        expect(stored).to include('epam-ketcher-ssc')
      end

      it 'stays when it cannot be drawn again' do
        name = sample.sample_svg_file
        allow(Molecule).to receive(:svg_reprocess).and_return(nil)
        sample.update!(molfile: "#{molfile}\n")
        expect([name.present?, sample.sample_svg_file]).to eq([true, name])
      end
    end

    it 'stays as it is when neither the drawing nor the picture changes' do
      name = sample.sample_svg_file
      File.write(picture_file(name), client_svg)
      sample.update!(name: 'renamed')
      expect([sample.sample_svg_file, stored]).to eq([name, client_svg])
    end

    it 'is drawn for a mixed drawing whose molecule is not partial' do
      sample.molecule.update!(is_partial: false)
      sample.update!(molfile: other_molfile, sample_svg_file: upload(client_svg))
      expect(Chemotion::SurfaceSvgComposer.current?(stored, other_molfile)).to be(true)
    end
  end

  describe '#get_svg_path — polymer auto-heal' do
    # rubocop:disable Rails/SkipsModelValidations -- update_column intentionally bypasses
    # save callbacks here, to set up a stale/blank sample_svg_file precondition without
    # triggering the very regen_polymer_svg_if_stale callback under test.
    before do
      allow(PubChem).to receive_messages(
        fetch_record_from_inchikey: [nil, :not_found],
        get_molfile_by_smiles: nil,
      )
    end

    let(:user)     { create(:person) }
    let(:molecule) { create(:molecule, is_partial: true) }
    let(:polymer_molfile) do
      <<~MOLFILE
        null


          1  0  0  0  0  0  0  0  0  0999 V2000
            2.0250   -2.0250    0.0000 R#   0  0  0  0  0  0  0  0  0  0  0  0
        M  END

        > <PolymersList>
        0/95/1.00-1.00
        $$$$
      MOLFILE
    end

    let(:sample) do
      create(:sample,
             created_by: user.id,
             molecule: molecule,
             molfile: polymer_molfile)
    end

    let(:svg_with_image) do
      '<svg xmlns="http://www.w3.org/2000/svg">' \
        '<image href="data:image/svg+xml;base64,ZmFrZQ==" width="10"/></svg>'
    end
    let(:svg_without_image) { '<svg xmlns="http://www.w3.org/2000/svg"><text x="5" y="5">A</text></svg>' }

    context 'when sample_svg_file is nil' do
      before { sample.update_column(:sample_svg_file, nil) }

      it 'returns nil — SVG will be generated on next save' do
        expect(sample.get_svg_path).to be_nil
      end
    end

    context 'when sample_svg_file is present but SVG lacks <image> (stale)' do
      let(:svg_file_name) { "#{SecureRandom.hex(64)}.svg" }

      before do
        sample.update_column(:sample_svg_file, svg_file_name)
        allow(File).to receive(:exist?).with(anything).and_call_original
        allow(File).to receive(:exist?)
          .with(Rails.public_path.join('images', 'samples', svg_file_name).to_s)
          .and_return(true)
        allow(File).to receive(:read)
          .with(Rails.public_path.join('images', 'samples', svg_file_name).to_s)
          .and_return(svg_without_image)
      end

      # B1 fix: get_svg_path is now a pure getter — regen deferred to before_save.
      it 'returns the cached path without triggering regeneration on the read path' do
        expect(sample.get_svg_path).to eq("/images/samples/#{svg_file_name}")
      end

      it 'does not call update_column on a read' do
        allow(sample).to receive(:update_column)
        sample.get_svg_path
        expect(sample).not_to have_received(:update_column)
      end

      # regen_polymer_svg_if_stale is gated on molecule_id_changed? || molfile_changed? ||
      # sample_svg_file.blank? — a real Ketcher save always dirties molfile (Ketcher's own
      # serializer stamps a live timestamp into the molfile header on every save), so this
      # simulates that real-edit path rather than an untouched attribute save.
      it 'triggers regen via regen_polymer_svg_if_stale on a save that touches molfile' do
        allow(Molecule).to receive(:svg_reprocess).and_return(svg_with_image)
        allow(sample).to receive(:attach_svg)
        allow(File).to receive(:write).and_call_original
        sample.molfile = "#{polymer_molfile}\n"
        sample.save!
        # regen_polymer_svg_if_stale writes SVG to a TMPFILE and passes the
        # filename to attach_svg (to avoid File.basename corrupting SVG XML).
        expect(sample).to have_received(:attach_svg).with(
          a_string_matching(/\ATMPFILE[0-9a-f]{64}\.svg\z/),
        )
      end

      it 'does not regen on a save that touches neither molfile nor molecule_id' do
        # attach_svg is also its own separate before_save callback (unconditional, unrelated
        # to polymer staleness), so it still fires either way — the thing this gate actually
        # skips is polymer_svg_needs_regen?'s disk read and the Molecule.svg_reprocess call
        # that would follow it.
        allow(Molecule).to receive(:svg_reprocess).and_return(svg_with_image)
        allow(sample).to receive(:attach_svg)
        sample.name = 'renamed sample'
        sample.save!
        expect(Molecule).not_to have_received(:svg_reprocess)
      end
    end

    # B2 fix: polymer_sample_svg_path returns nil — showing the backbone molecule SVG
    # would display the wrong compound for a polymer sample.
    context 'when sample_svg_file is nil and svg_reprocess returns blank' do
      let(:mol_svg) { 'molecule.svg' }

      before do
        sample.update_column(:sample_svg_file, nil)
        allow(molecule).to receive(:molecule_svg_file).and_return(mol_svg)
        allow(Molecule).to receive(:svg_reprocess).and_return(nil)
      end

      it 'returns nil rather than the wrong backbone molecule SVG' do
        path = sample.get_svg_path
        expect(path).to be_nil
      end
    end

    context 'when sample_svg_file is present and svg_reprocess returns blank' do
      let(:svg_file_name) { "#{SecureRandom.hex(64)}.svg" }
      let(:mol_svg) { 'molecule.svg' }

      before do
        sample.update_column(:sample_svg_file, svg_file_name)
        allow(molecule).to receive(:molecule_svg_file).and_return(mol_svg)
        allow(Molecule).to receive(:svg_reprocess).and_return(nil)
      end

      it 'returns the cached sample SVG, not the molecule SVG' do
        path = sample.get_svg_path
        expect(path).to eq("/images/samples/#{svg_file_name}")
        expect(path).not_to include('/images/molecules/')
      end
    end

    context 'when sample_svg_file is present and SVG contains <image>' do
      let(:svg_file_name) { "#{SecureRandom.hex(64)}.svg" }

      before do
        sample.update_column(:sample_svg_file, svg_file_name)
        allow(File).to receive(:exist?).with(anything).and_call_original
        allow(File).to receive(:exist?)
          .with(Rails.public_path.join('images', 'samples', svg_file_name).to_s)
          .and_return(true)
        allow(File).to receive(:read)
          .with(Rails.public_path.join('images', 'samples', svg_file_name).to_s)
          .and_return(svg_with_image)
      end

      it 'returns the cached path without regenerating' do
        expect(sample.get_svg_path).to eq("/images/samples/#{svg_file_name}")
      end
    end

    context 'when molecule is not partial (non-polymer sample)' do
      let(:plain_molecule) { create(:molecule, is_partial: false) }
      let(:plain_sample) do
        create(:sample,
               created_by: user.id,
               molecule: plain_molecule,
               sample_svg_file: "#{SecureRandom.hex(64)}.svg")
      end

      # Force eager creation before File.read is mocked, to avoid profile.rb
      # reading its CHMO fixture file while the mock is active.
      before { plain_sample }

      it 'returns cached path directly without reading the file' do
        allow(File).to receive(:read)
        plain_sample.get_svg_path
        expect(File).not_to have_received(:read)
      end
    end
    # rubocop:enable Rails/SkipsModelValidations
  end
end
