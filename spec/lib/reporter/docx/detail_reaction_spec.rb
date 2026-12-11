# frozen_string_literal: true

require 'rails_helper'

# rubocop:disable RSpec/MultipleMemoizedHelpers, RSpec/IndexedLet, Style/OpenStructUse
# rubocop:disable RSpec/BeforeAfterAll, RSpec/MultipleExpectations
describe 'Reporter::Docx::DetailReaction' do
  include_context 'reaction report setup'
  let(:svg_fixt_path) { Rails.root.join('spec/fixtures/images/molecule.svg') }
  let(:svg_image_path) { Rails.public_path.join('images/molecules/molecule.svg') }

  let(:tit)   { 'According to General Procedure N' }
  let(:sta)   { 'Planned' }
  let(:sol)   { 'correct solvent' }
  let(:pur)   { '{TLC, Distillation}' }
  let(:rf)    { 'correct tlc_rf' }
  let(:t_sol) { 'correct tlc_solvents' }
  let(:t_des) { 'correct tlc_description' }
  let!(:correct_obsv) { 'correct observation' }
  let(:obs)   { { 'ops' => [{ 'insert' => "#{correct_obsv}\n" }] } }
  let(:des)   { { 'ops' => [{ 'insert' => 'correct description' }] } }
  let(:prev_index) { 5 }
  let(:equiv) { 0.88 }
  let(:d1)    { 'Damage to environment' }
  let(:d2)    { 'Explosive (Class 1)' }
  let(:role)  { 'parts' }
  let(:dangerous) { "{\"#{d1}\", \"#{d2}\"}" }
  let(:user) { create(:user) }
  let(:gp)   { create(:group, users: [user]) }
  let(:collection) { create(:collection, user: user) }
  let(:reaction) do
    create(:reaction, name: tit,
                      status: sta,
                      solvent: sol,
                      description: des,
                      purification: pur,
                      rf_value: rf,
                      tlc_solvents: t_sol,
                      tlc_description: t_des,
                      observation: obs,
                      role: role,
                      dangerous_products: dangerous,
                      collections: [collection])
  end
  let(:sample1) do
    create(
      :sample,
      name: 'Sample 1',
      real_amount_value: 5.0,
      real_amount_unit: 'g',
      metrics: 'nmm',
      collections: [collection],
    )
  end
  let(:sample2) { create(:sample, name: 'Sample 2', collections: [collection]) }
  let(:sample3) { create(:sample, name: 'Sample 3', collections: [collection]) }
  let(:sample4) { create(:sample, name: 'Solvent', collections: [collection]) }
  let(:correct_content) { 'analysis contents (true for report)' }
  let(:non_breaking_space) { ' ' }
  let(:inverse) { '{"attributes":{"color":"black","script":"super"},"insert":"-1"}' }
  let!(:sbmm) { create(:uniprot_sbmm) }
  let!(:sbmm_sample) do
    create(
      :sequence_based_macromolecule_sample,
      user: user,
      sequence_based_macromolecule: sbmm,
      amount_as_used_mass_value: 1.5,
      amount_as_used_mass_unit: 'g',
      amount_as_used_mol_value: 0.002,
      amount_as_used_mol_unit: 'mol',
    )
  end

  let(:reaction_serialized) do
    create(:reactions_starting_material_sample, reaction: reaction, sample: sample1, equivalent: equiv)
    create(:reactions_product_sample, reaction: reaction, sample: sample2, equivalent: equiv, position: 1)
    create(:reactions_product_sample, reaction: reaction, sample: sample3, equivalent: equiv, position: 2)
    create(:reactions_solvent_sample, reaction: reaction, sample: sample4, equivalent: equiv)
    ReactionsReactantSbmmSample.create!(
      reaction: reaction,
      sequence_based_macromolecule_sample: sbmm_sample,
      show_label: true,
    )
    reaction.reload
    con = reaction.products[0].container.children[0].children[0]
    con.extended_metadata['report'] = true
    con.extended_metadata['content'] = "{\"ops\":
      [
        {\"insert\": \"  \\n\"},
        #{inverse},
        {\"insert\": \"#{correct_content} #{non_breaking_space} \"},
        {\"insert\": \" #{non_breaking_space} ;#{non_breaking_space} \\n\"}
      ]
    }"
    con.save!

    Entities::ReactionReportEntity.represent(
      reaction,
      current_user: build(:user),
      detail_levels: ElementDetailLevelCalculator.new(user: user, element: reaction).detail_levels,
    ).serializable_hash
  end
  let(:serial) { '1a' }
  let(:mol_serials) do
    mol = sample1.molecule
    mol2 = sample2.molecule
    mol3 = sample3.molecule
    [
      {
        'mol' => {
          'id' => mol.id,
          'svgPath' => mol.molecule_svg_file,
          'sumFormula' => mol.sum_formular,
          'iupacName' => mol.iupac_name,
        },
        'value' => serial,
      },
      {
        'mol' => {
          'id' => mol2.id,
          'svgPath' => mol2.molecule_svg_file,
          'sumFormula' => mol2.sum_formular,
          'iupacName' => mol2.iupac_name,
        },
        'value' => serial,
      },
      {
        'mol' => {
          'id' => mol3.id,
          'svgPath' => mol3.molecule_svg_file,
          'sumFormula' => mol3.sum_formular,
          'iupacName' => mol3.iupac_name,
        },
        'value' => serial,
      },
    ]
  end
  let(:target) do
    Reporter::Docx::DetailReaction.new(
      reaction: OpenStruct.new(reaction_serialized),
      mol_serials: mol_serials,
      index: prev_index,
      si_rxn_settings: all_si_rxn_settings,
    )
  end

  before do
    `ln -s #{svg_fixt_path} #{Rails.public_path.join('images/molecules')} ` unless File.exist?(svg_image_path)
  end

  after(:all) do
    fp = Rails.public_path.join('images/molecules/molecule.svg')
    FileUtils.rm(fp, force: true)
  end

  describe '.content' do
    let(:content) { target.content }

    it 'returns a Hash' do
      expect(content.class).to eq(Hash)
    end

    it 'has a png image & a bin file' do
      expect(content[:equation_reaction].class).to eq(Sablon::Chem::Definition)
      expect(content[:equation_reaction].img.name.split('.').last).to eq('png')
      expect(content[:equation_reaction].ole.name.split('.').last).to eq('bin')
    end

    it 'has a correct status' do
      expect(content[:status].name).to include('png')
      expect(content[:status].name).to include(sta.downcase)
    end

    it 'has correct content' do
      sbmm_reactant = content[:reactants].find { |r| r[:short_label] == sbmm_sample.short_label }

      expect(content[:title]).to eq(tit)
      expect(content[:solvents]).to eq("#{sample4.preferred_label} (55.5ml)")
      expect(content[:reactants].pluck(:short_label)).to include(sbmm_sample.short_label)
      expect(sbmm_reactant[:mass_unit]).to eq('g')
      expect(sbmm_reactant[:vol_unit]).to eq('l')
      expect(sbmm_reactant[:mmol_unit]).to eq('mol')
      expect(content[:description]).to eq(
        Sablon.content(:html, Reporter::Delta.new(des).getHTML),
      )
      expect(content[:observation]).to eq(
        Sablon.content(:html, Reporter::Delta.new(obs).getHTML),
      )
      expect(content[:tlc_rf]).to eq(rf)
      expect(content[:tlc_solvent]).to eq(t_sol)
      expect(content[:tlc_description]).to eq(t_des)
      expect(content[:short_label]).to eq(reaction.short_label)
      # expect(content[:products_html].class).to eq(Sablon::Content::HTML)
      # expect(content[:synthesis_html].class).to eq(Sablon::Content::HTML)

      pur.tr('{}', '').split(',').each do |p|
        expect(content[:purification]).to include(p)
      end
    end
  end

  describe '#capitalize_first_letter' do
    it 'capitalizes the first letter, after anything that is not a letter' do
      expect(target.send(:capitalize_first_letter, '(2s)-butanol')).to eq('(2S)-butanol')
      expect(target.send(:capitalize_first_letter, 'ethanol')).to eq('Ethanol')
    end

    # Used to raise NoMethodError on nil >= 0, failing the whole report.
    it 'returns a name without a letter as it is' do
      expect(target.send(:capitalize_first_letter, '123')).to eq('123')
      expect(target.send(:capitalize_first_letter, '  ')).to eq('  ')
      expect(target.send(:capitalize_first_letter, '')).to eq('')
    end
  end

  # A variation stores only what it changes about the reaction, so the report has to resolve the
  # two: see db/schemas/reaction_variations.schema.json. The attribute names below carry the leading
  # underscore the client's models put on everything they wrap in an accessor, which is what ends up
  # in the diff.
  describe '.content variations' do
    let(:variation) { target.content[:variations].first }

    before do
      reaction.update!(
        temperature: { 'valueUnit' => '°C', 'userText' => '20', 'data' => [] },
        duration: '2 Hour(s)',
        variations: [
          {
            'id' => SecureRandom.uuid,
            'idx' => 0,
            'group' => [1, 0],
            'analyses' => [],
            'notes' => 'ran it colder',
            'data' => {
              'id' => SecureRandom.uuid,
              '_temperature' => { 'userText' => '-78' },
              # sample1 has a real amount, which is the one the client edits.
              '_starting_materials' => [
                { '_real_amount_value' => 0.042, '_real_amount_unit' => 'g' },
              ],
            },
          },
        ],
      )
    end

    it 'falls back to the reaction for what the variation does not change' do
      expect(variation['duration']).to eq('2 Hour(s)')
    end

    it 'merges a partial change into the value it overrides' do
      # Only the text is overridden, so the unit is still the reaction's.
      expect(variation['temperature']).to eq('-78 °C')
    end

    it 'returns the group and the notes of the variation' do
      expect(variation['group']).to eq('1.0')
      expect(variation['notes']).to eq('ran it colder')
    end

    # The values the material has in the variation - the reaction's with the variation's changes on
    # top - the way the Variations tab shows them, not just what the variation changed.
    it 'lists a changed material with the amounts it has in the variation' do
      # sample1's metrics show its mass in g.
      expect(variation['startingMaterials'].first).to include('mass: 0.0420 g;')
      expect(variation['startingMaterials'].first).to include('amount:', 'volume:')
    end

    it 'lists an unchanged material with the reaction\'s own amounts' do
      expect(variation['products'].first).to include('mass:', 'volume:', 'amount:', 'yield: 88')
    end

    it 'lists a material only the variation has' do
      extra = create(:sample, name: 'Extra', collections: [collection], target_amount_value: 0.5,
                              target_amount_unit: 'g')
      # The reaction's one starting material is sample1; the entry after it is the variation's own.
      data = reaction.variations.first['data']
      data['_starting_materials'] << { 'id' => extra.id, 'name' => 'Extra', '_target_amount_value' => 0.25,
                                       '_target_amount_unit' => 'g', '_metrics' => 'mmmm' }
      reaction.update_columns(variations: reaction.variations) # rubocop:disable Rails/SkipsModelValidations

      expect(variation['startingMaterials'].last).to include('mass: 250', 'mg')
    end
  end

  describe 'private methods' do
    it 'has correct data' do
      expect(target.send(:title)).to eq(tit)
      expect(target.send(:gp_title_delta)).to eq(
        [
          { 'attributes' => { 'font-size' => 13 }, 'insert' => "3.#{prev_index + 1} " },
          { 'attributes' => { 'font-size' => 13 }, 'insert' => "#{tit} " },
          { 'attributes' => { 'font-size' => 13 }, 'insert' => "(#{reaction.short_label})" },
        ],
      )
      expect(target.send(:synthesis_title_delta)).to eq(
        [
          { 'attributes' => { 'bold' => true, 'font-size' => 13 },
            'insert' => sample2.molecule_name_hash[:label].to_s },
          { 'attributes' => { 'font-size' => 13 }, 'insert' => ' (' },
          { 'attributes' => { 'font-size' => 13, 'bold' => 'true' }, 'insert' => serial },
          { 'attributes' => { 'font-size' => 13 }, 'insert' => ')' },
          { 'attributes' => { 'font-size' => 13 }, 'insert' => ', ' },
          { 'attributes' => { 'bold' => true, 'font-size' => 13 },
            'insert' => sample3.molecule_name_hash[:label].to_s },
          { 'attributes' => { 'font-size' => 13 }, 'insert' => ' (' },
          { 'attributes' => { 'font-size' => 13, 'bold' => 'true' }, 'insert' => serial },
          { 'attributes' => { 'font-size' => 13 }, 'insert' => ')' },
        ],
      )
      expect(target.send(:products_delta)).to eq(
        [
          { 'insert' => 'Name ' },
          { 'insert' => '{P1|' },
          { 'attributes' => { 'bold' => 'true', 'font-size' => 12 }, 'insert' => '1a' },
          { 'insert' => '}' },
          { 'insert' => ': ' },
          { 'attributes' => { 'bold' => false, 'font-size' => 12 },
            'insert' => sample2.molecule_name_hash[:label].to_s },
          { 'insert' => '; ' },
          { 'insert' => 'Formula: ' },
          { 'insert' => 'H' },
          { 'attributes' => { 'script' => 'sub' }, 'insert' => '2' },
          { 'insert' => 'O' },
          { 'insert' => '; ' },
          { 'insert' => 'CAS: - ; ' },
          { 'insert' => 'Molecular Mass: 18.0153; ' },
          { 'insert' => 'Exact Mass: 18.0106; ' },
          { 'insert' => 'EA: ' },
          { 'insert' => 'H, 11.19; O, 88.81' },
          { 'insert' => '.' },
          { 'insert' => "\n" },
          { 'insert' => "Smiles: #{sample2.molecule.cano_smiles}" },
          { 'insert' => "\n" },
          { 'insert' => "InChIKey: #{sample2.molecule.inchikey}" },
          { 'insert' => "\n" },
          { 'insert' => "\n" },
          { 'insert' => 'Name ' },
          { 'insert' => '{P2|' },
          { 'attributes' => { 'bold' => 'true', 'font-size' => 12 }, 'insert' => '1a' },
          { 'insert' => '}' },
          { 'insert' => ': ' },
          { 'attributes' => { 'bold' => false, 'font-size' => 12 },
            'insert' => sample3.molecule_name_hash[:label].to_s },
          { 'insert' => '; ' },
          { 'insert' => 'Formula: ' },
          { 'insert' => 'H' },
          { 'attributes' => { 'script' => 'sub' }, 'insert' => '2' },
          { 'insert' => 'O' },
          { 'insert' => '; ' },
          { 'insert' => 'CAS: - ; ' },
          { 'insert' => 'Molecular Mass: 18.0153; ' },
          { 'insert' => 'Exact Mass: 18.0106; ' },
          { 'insert' => 'EA: ' },
          { 'insert' => 'H, 11.19; O, 88.81' },
          { 'insert' => '.' },
          { 'insert' => "\n" },
          { 'insert' => "Smiles: #{sample3.molecule.cano_smiles}" },
          { 'insert' => "\n" },
          { 'insert' => "InChIKey: #{sample3.molecule.inchikey}" },
          { 'insert' => "\n" },
          { 'insert' => "\n" },
        ],
      )
      expect(target.send(:synthesis_delta)).to eq(
        [
          { 'insert' => "#{tit}: " },
          { 'insert' => "\n" },
          { 'insert' => 'correct description' },
          { 'insert' => "\n" },
          { 'insert' => '{A|' },
          { 'attributes' => { 'bold' => 'true', 'font-size' => 12 }, 'insert' => serial },
          { 'insert' => '} ' },
          { 'attributes' => { 'bold' => false, 'font-size' => 12 },
            'insert' => sample1.molecule_name_hash[:label].to_s },
          { 'insert' => ' (5.00 g, 278 mmol, 0.880 equiv); ' },
          { 'insert' => '{S1' },
          { 'insert' => '} ' },
          { 'attributes' => { 'bold' => false, 'font-size' => 12 }, 'insert' => sample4.preferred_label },
          { 'insert' => ' (56 ml); ' },
          { 'insert' => 'Yield ' },
          { 'insert' => '{P1|' },
          { 'attributes' => { 'bold' => 'true', 'font-size' => 12 }, 'insert' => serial },
          { 'insert' => "} = #{(equiv * 100).to_i}% (0.00 g, 0.00 mmol)" },
          { 'insert' => '; ' },
          { 'insert' => '{P2|' },
          { 'attributes' => { 'bold' => 'true', 'font-size' => 12 }, 'insert' => serial },
          { 'insert' => "} = #{(equiv * 100).to_i}% (0.00 g, 0.00 mmol)" },
          { 'insert' => '.' },
          { 'insert' => "\n" },
          { 'insert' => correct_obsv.to_s },
          { 'insert' => '. ' },
          { 'attributes' => { 'italic' => 'true' }, 'insert' => 'R' },
          { 'attributes' => { 'italic' => 'true', 'script' => 'sub' }, 'insert' => 'f' },
          { 'insert' => " = #{rf} (" },
          { 'insert' => t_sol.to_s },
          { 'insert' => ').' },
          { 'insert' => "\n" },
          { 'attributes' => { 'color' => 'black', 'script' => 'super' }, 'insert' => '-1' },
          { 'insert' => correct_content },
          { 'insert' => '.' },
          { 'insert' => "\n" },
          { 'insert' => "\n" },
          { 'attributes' => { 'bold' => 'true' }, 'insert' => 'Attention! ' },
          { 'insert' => 'The reaction includes the use of dangerous chemicals, ' \
                        "which have the following classification: #{d1}, #{d2}." },
        ],
      )
    end

    context 'when building displayed_solvents' do
      let(:solvent_real_only) do
        {
          preferred_label: 'DCM',
          target_amount_value: 0,
          real_amount_value: 5.0,
          amount_ml: 0.0,
          real_amount_ml: 5.0,
        }
      end
      let(:solvent_target_only) do
        {
          preferred_label: 'EtOH',
          target_amount_value: 3.0,
          real_amount_value: nil,
          amount_ml: 3.0,
          real_amount_ml: 0.0,
        }
      end
      let(:solvent_both) do
        {
          preferred_label: 'THF',
          target_amount_value: 2.0,
          real_amount_value: 4.5,
          amount_ml: 2.0,
          real_amount_ml: 4.5,
        }
      end

      def detail_for(solvents)
        Reporter::Docx::DetailReaction.new(
          reaction: OpenStruct.new(solvents: solvents),
          mol_serials: [],
          index: prev_index,
          si_rxn_settings: all_si_rxn_settings,
        )
      end

      it 'uses real_amount_ml when only real amount is set' do
        expect(detail_for([solvent_real_only]).send(:displayed_solvents)).to eq('DCM (5.00ml)')
      end

      it 'falls back to target amount_ml when real amount is zero/nil' do
        expect(detail_for([solvent_target_only]).send(:displayed_solvents)).to eq('EtOH (3.00ml)')
      end

      it 'prefers real over target when both are set' do
        expect(detail_for([solvent_both]).send(:displayed_solvents)).to eq('THF (4.50ml)')
      end
    end

    context 'when calculating_amount_mmol' do
      let(:valid_vessel_size) { { 'amount' => 10, 'unit' => 'ml' } }
      let!(:reaction_with_valid_vessel_size) { create(:reaction, vessel_size: valid_vessel_size) }
      let!(:first_serialized_reaction) { create_reaction_report(reaction_with_valid_vessel_size, sample3) }
      let(:invalid_vessel_size) { { 'amount' => nil, 'unit' => nil } }
      let!(:reaction_with_nil_vessel_size) { create(:reaction, vessel_size: invalid_vessel_size) }
      let(:other_product) { create(:sample, name: 'Sample 3', collections: [collection]) }
      let!(:second_serialized_reaction) { create_reaction_report(reaction_with_nil_vessel_size, other_product) }
      let!(:report_one) do
        Reporter::Docx::DetailReaction.new(
          reaction: OpenStruct.new(first_serialized_reaction),
          mol_serials: mol_serials,
          index: prev_index,
          si_rxn_settings: all_si_rxn_settings,
        )
      end
      let!(:report_two) do
        Reporter::Docx::DetailReaction.new(
          reaction: OpenStruct.new(second_serialized_reaction),
          mol_serials: mol_serials,
          index: prev_index,
          si_rxn_settings: all_si_rxn_settings,
        )
      end

      it 'calculates amount in mmol for a product material of type gas' do
        expect(report_one.content[:products][0][:mol]).to eq('3.58')
      end

      it 'calculates amount in mmol of a product material of type gas for a reaction with nil values of vessel size' do
        expect(report_two.content[:products][0][:mol]).to eq('0.00')
      end
    end

    # Regression: mixture-component and product values arrive from stored JSON and can be
    # numeric strings or non-numeric placeholders ('n.d.', redacted '***'). Un-coerced
    # arithmetic on them crashed docx generation (ComPlat/chemotion_ELN#3170), and blindly
    # coercing the product equivalent with to_f silently rendered a placeholder as a
    # misleading '0%'. These lock in the coercion + honest placeholder rendering.
    context 'when coercing untrusted numeric fields from stored JSON' do
      def detail
        Reporter::Docx::DetailReaction.new(
          reaction: OpenStruct.new(weight_percentage: false),
          mol_serials: [],
          index: prev_index,
          si_rxn_settings: all_si_rxn_settings,
        )
      end

      def product_material(equivalent)
        {
          molecule: { molecular_weight: 100.0, iupac_name: 'p', sum_formular: 'H2O' },
          molecule_name_hash: { label: 'p' },
          name: 'P',
          sample_type: 'micromolecule',
          gas_type: nil,
          metrics: 'mmmm',
          real_amount_g: 1.0,
          real_amount_ml: 0.0,
          real_amount_mmol: 10.0,
          amount_g: 1.0,
          amount_ml: 0.0,
          amount_mmol: 10.0,
          density: 0.0,
          decoupled: false,
          sum_formula: 'H2O',
          conversion_rate: nil,
          weight_percentage: nil,
          components: nil,
          equivalent: equivalent,
        }
      end

      def mixture_sample(rel_mol_weight:, amount_mol: '0.5', reference_changed: false)
        OpenStruct.new(
          sample_type: Sample::SAMPLE_TYPE_MIXTURE,
          sample_details: { 'reference_component_changed' => reference_changed },
          components: [
            { 'component_properties' => {
              'reference' => true,
              'relative_molecular_weight' => rel_mol_weight,
              'amount_mol' => amount_mol,
            } },
          ],
        )
      end

      describe '#material_hash product equivalent' do
        it 'renders a numeric equivalent as a percentage' do
          expect(detail.send(:material_hash, product_material(0.85), true)[:equiv]).to eq('85%')
        end

        it 'renders a non-numeric placeholder verbatim instead of a misleading 0%' do
          expect(detail.send(:material_hash, product_material('n.d.'), true)[:equiv]).to eq('n.d.')
        end

        it 'renders a nil equivalent as 0%' do
          expect(detail.send(:material_hash, product_material(nil), true)[:equiv]).to eq('0%')
        end

        it 'does not raise on a redacted placeholder equivalent' do
          expect { detail.send(:material_hash, product_material('***'), true) }.not_to raise_error
        end
      end

      describe '#calculate_mixture_amount_mol' do
        it 'divides by a numeric-string relative_molecular_weight without raising' do
          sample = mixture_sample(rel_mol_weight: '150.0')

          expect { detail.send(:calculate_mixture_amount_mol, sample, 5.0) }.not_to raise_error
          expect(detail.send(:calculate_mixture_amount_mol, sample, 5.0)).to be_within(1e-9).of(5.0 / 150.0)
        end

        it 'falls back to amount_mol when relative_molecular_weight is blank' do
          sample = mixture_sample(rel_mol_weight: '')

          expect(detail.send(:calculate_mixture_amount_mol, sample, 5.0)).to be_within(1e-9).of(0.5)
        end

        it 'falls back to amount_mol when the reference component changed, even with a positive MW' do
          sample = mixture_sample(rel_mol_weight: '150.0', reference_changed: true)

          expect(detail.send(:calculate_mixture_amount_mol, sample, 5.0)).to be_within(1e-9).of(0.5)
        end
      end
    end

    # A variation is a positional diff against its reaction; stored data that does not fit it - no
    # diff at all, holes, or entries that are not objects - must not keep the report from rendering.
    context 'when rendering variations with incomplete stored data' do
      def detail(variations, **reaction)
        Reporter::Docx::DetailReaction.new(
          reaction: OpenStruct.new(variations: variations, **reaction),
          mol_serials: [],
          index: prev_index,
          si_rxn_settings: all_si_rxn_settings,
        )
      end

      let(:starting_material) do
        { id: 'unsaved', short_label: 'SM-1', target_amount_value: 2.5, target_amount_unit: 'mmol' }
      end

      it "renders the reaction's own materials for a variation stored without a diff" do
        rendered = detail([{ idx: 0, data: nil }], starting_materials: [starting_material])
                   .send(:variations).first['startingMaterials']

        expect(rendered.size).to eq 1
        expect(rendered.first).to start_with('SM-1:')
      end

      it 'skips entries of a material diff that are not objects' do
        variation = { idx: 0, data: { starting_materials: [nil, 'junk', 42] } }
        rendered = detail([variation], starting_materials: [starting_material])
                   .send(:variations).first['startingMaterials']

        expect(rendered.size).to eq 1
        expect(rendered.first).to start_with('SM-1:')
      end

      it 'renders an empty list for a material group the reaction does not have' do
        rendered = detail([{ idx: 0, data: { products: [nil] } }]).send(:variations).first

        expect(rendered['startingMaterials']).to eq([])
        expect(rendered['products']).to eq([])
      end
    end
  end
end
# rubocop:enable RSpec/BeforeAfterAll, RSpec/MultipleExpectations
# rubocop:enable RSpec/MultipleMemoizedHelpers, RSpec/IndexedLet, Style/OpenStructUse
