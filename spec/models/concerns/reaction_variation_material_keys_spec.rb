# frozen_string_literal: true

require 'rails_helper'

RSpec.describe ReactionVariationMaterialKeys do
  let(:user) { create(:user) }
  let(:molecule) { create(:molecule) }
  let(:other_molecule) { create(:molecule) }
  let(:source) { create(:reaction, creator: user) }
  let(:reaction) { create(:reaction, creator: user, origin: { 'id' => source.id }) }

  def link(target, link_class, sample, position)
    link_class.create!(reaction: target, sample: sample, position: position)
    sample
  end

  def link_sbmm(target, sbmm_sample, position)
    ReactionsReactantSbmmSample.create!(
      reaction: target, sequence_based_macromolecule_sample: sbmm_sample, position: position,
    )
    sbmm_sample
  end

  def variation(groups)
    { 'id' => 1, 'uuid' => SecureRandom.uuid, 'startingMaterials' => {}, 'reactants' => {}, 'products' => {},
      'solvents' => {} }.merge(groups.transform_keys(&:to_s))
  end

  def entry(mass)
    { 'mass' => { 'value' => mass, 'unit' => 'g' } }
  end

  def create_sbmm_sample(sbmm = create(:uniprot_sbmm))
    SequenceBasedMacromoleculeSample.create!(
      name: 'SBMM sample', short_label: 'SBMM-1', sequence_based_macromolecule: sbmm, user: user,
    )
  end

  def reconcile(groups, **options)
    reaction[:variations] = [variation(groups)]
    reaction.reconcile_variation_material_keys(**options).first
  end

  describe '.variations_group_for' do
    it 'maps the material groups of UpdateMaterials to the variations groups' do
      expect(described_class.variations_group_for('starting_material')).to eq('startingMaterials')
      expect(described_class.variations_group_for('reactant_sbmm')).to eq('reactants')
      expect(described_class.variations_group_for('purification_solvent')).to be_nil
    end
  end

  describe '#stale_variation_material_keys' do
    it "lists the variations keys that aren't the reaction's own materials, once" do
      own = link(reaction, ReactionsStartingMaterialSample, create(:sample, molecule: molecule), 0)
      reaction[:variations] = [
        variation(startingMaterials: { own.id.to_s => entry(1), '999001' => entry(2) }),
        variation(startingMaterials: { '999001' => entry(3) }, products: { '999002' => entry(4) }),
      ]

      expect(reaction.stale_variation_material_keys).to contain_exactly('999001', '999002')
    end
  end

  describe '#replaced_variation_material_keys' do
    let!(:removed) { link(reaction, ReactionsStartingMaterialSample, create(:sample, molecule: molecule), 0) }

    def remove(sample, at:)
      sample.destroy!
      ReactionsSample.with_deleted.where(sample_id: sample.id).update_all(created_at: at - 1.day, deleted_at: at) # rubocop:disable Rails/SkipsModelValidations
    end

    it 'maps a removed material to the one of its molecule that was added again' do
      remove(removed, at: 1.hour.ago)
      own = link(reaction, ReactionsStartingMaterialSample, create(:sample, molecule: molecule), 0)

      expect(reaction.replaced_variation_material_keys['startingMaterials']).to eq(removed.id.to_s => own.id.to_s)
    end

    it 'does not map it to a material that was there beside it' do
      link(reaction, ReactionsStartingMaterialSample, create(:sample, molecule: molecule), 1)
      remove(removed, at: 1.hour.from_now)

      expect(reaction.replaced_variation_material_keys['startingMaterials']).to eq({})
    end

    it 'does not map it when several materials of the molecule are left' do
      remove(removed, at: 1.hour.ago)
      2.times { |i| link(reaction, ReactionsStartingMaterialSample, create(:sample, molecule: molecule), i) }

      expect(reaction.replaced_variation_material_keys['startingMaterials']).to eq({})
    end
  end

  describe '#reconcile_variation_material_keys' do
    it "keeps the reaction's own keys, including its own SBMM samples, and drops the others" do
      own = link(reaction, ReactionsStartingMaterialSample, create(:sample, molecule: molecule), 0)
      sbmm_sample = link_sbmm(reaction, create_sbmm_sample, 0)

      reconciled = reconcile(
        startingMaterials: { own.id.to_s => entry(1), '999001' => entry(2) },
        reactants: { "sbmm:#{sbmm_sample.id}" => entry(3) },
      )

      expect(reconciled['startingMaterials']).to eq(own.id.to_s => entry(1))
      expect(reconciled['reactants']).to eq("sbmm:#{sbmm_sample.id}" => entry(3))
    end

    it 'drops the key of a removed (soft-deleted) material' do
      own = link(reaction, ReactionsStartingMaterialSample, create(:sample, molecule: molecule), 0)
      removed = link(reaction, ReactionsStartingMaterialSample, create(:sample, molecule: molecule), 1)
      removed.destroy

      reconciled = reconcile(startingMaterials: { own.id.to_s => entry(1), removed.id.to_s => entry(2) })

      expect(reconciled['startingMaterials']).to eq(own.id.to_s => entry(1))
    end

    it 'reports dropped keys through on_drop' do
      dropped = []

      reconcile({ products: { '999001' => entry(1) } }, on_drop: ->(*args) { dropped << args })

      expect(dropped).to eq([['products', '999001', entry(1), :no_match]])
    end

    it 'translates keys through the key map exactly' do
      copied = link(reaction, ReactionsStartingMaterialSample, create(:sample, molecule: molecule), 0)

      reconciled = reconcile(
        { startingMaterials: { 'preliminary-uuid' => entry(1) } },
        key_map: { 'startingMaterials' => { 'preliminary-uuid' => copied.id.to_s } },
      )

      expect(reconciled['startingMaterials']).to eq(copied.id.to_s => entry(1))
    end

    it "keeps the reaction's own entry when a mapped key resolves to the same material" do
      own = link(reaction, ReactionsStartingMaterialSample, create(:sample, molecule: molecule), 0)

      reconciled = reconcile(
        { startingMaterials: { 'stale' => entry(1), own.id.to_s => entry(2) } },
        key_map: { 'startingMaterials' => { 'stale' => own.id.to_s } },
      )

      expect(reconciled['startingMaterials']).to eq(own.id.to_s => entry(2))
    end

    context 'with the origin reaction' do
      # Source materials of the same molecule whose id order differs from their position order.
      let!(:source_second) { create(:sample, molecule: molecule) }
      let!(:source_first) { create(:sample, molecule: molecule) }
      let!(:copied_first) { create(:sample, molecule: molecule) }
      let!(:copied_second) { create(:sample, molecule: molecule) }
      let(:source_keys) { { source_first.id.to_s => entry(1), source_second.id.to_s => entry(2) } }

      before do
        link(source, ReactionsStartingMaterialSample, source_first, 0)
        link(source, ReactionsStartingMaterialSample, source_second, 1)
        link(reaction, ReactionsStartingMaterialSample, copied_first, 0)
        link(reaction, ReactionsStartingMaterialSample, copied_second, 1)
      end

      it "maps the source reaction's keys by group position, not by id" do
        expect(source_second.id).to be < source_first.id

        reconciled = reconcile({ startingMaterials: source_keys }, origin_reactions: [source])

        expect(reconciled['startingMaterials']).to eq(
          copied_first.id.to_s => entry(1), copied_second.id.to_s => entry(2),
        )
      end

      it 'drops a key whose material the copy has replaced by another molecule' do
        source_second.update!(molecule: create(:molecule))
        copied_second.update!(molecule: other_molecule)

        reconciled = reconcile({ startingMaterials: source_keys }, origin_reactions: [source])

        expect(reconciled['startingMaterials']).to eq(copied_first.id.to_s => entry(1))
      end

      it 'drops both keys of a molecule when the copy has only one material of it' do
        copied_second.update!(molecule: other_molecule)
        dropped = []

        reconciled = reconcile(
          { startingMaterials: source_keys },
          origin_reactions: [source], on_drop: ->(*args) { dropped << args.values_at(1, 3) },
        )

        expect(reconciled['startingMaterials']).to eq({})
        expect(dropped).to contain_exactly([source_first.id.to_s, :ambiguous], [source_second.id.to_s, :ambiguous])
      end

      it 'is not applied without the origin reaction' do
        expect(reconcile(startingMaterials: source_keys)['startingMaterials']).to eq({})
      end
    end

    it 'tries several origin reactions in order and maps each key from the first that owns it' do
      grandparent = create(:reaction, creator: user)
      first = link(grandparent, ReactionsStartingMaterialSample, create(:sample, molecule: molecule), 0)
      second = link(grandparent, ReactionsStartingMaterialSample, create(:sample, molecule: other_molecule), 1)
      link(source, ReactionsStartingMaterialSample, create(:sample, molecule: molecule), 0)
      copied_first = link(reaction, ReactionsStartingMaterialSample, create(:sample, molecule: molecule), 0)
      copied_second = link(reaction, ReactionsStartingMaterialSample, create(:sample, molecule: other_molecule), 1)

      reconciled = reconcile(
        { startingMaterials: { first.id.to_s => entry(1), second.id.to_s => entry(2) } },
        origin_reactions: [source, grandparent],
      )

      expect(reconciled['startingMaterials']).to eq(
        copied_first.id.to_s => entry(1), copied_second.id.to_s => entry(2),
      )
    end

    context 'when a copy removed an earlier material of the group, so the positions shifted' do
      let(:third_molecule) { create(:molecule) }
      let(:fourth_molecule) { create(:molecule) }
      let(:dropped) { [] }

      def source_materials(*molecules)
        molecules.each_with_index.map do |mol, position|
          link(source, ReactionsStartingMaterialSample, create(:sample, molecule: mol), position)
        end
      end

      def copied_materials(*molecules)
        molecules.each_with_index.map do |mol, position|
          link(reaction, ReactionsStartingMaterialSample, create(:sample, molecule: mol), position)
        end
      end

      def reconcile_shifted(samples)
        keys = samples.each_with_index.to_h { |sample, index| [sample.id.to_s, entry(index + 1)] }
        reconcile({ startingMaterials: keys }, origin_reactions: [source],
                                               on_drop: ->(*args) { dropped << args.values_at(1, 3) })
      end

      it 'places the key on the one free own material of its molecule' do
        removed, gone, kept = source_materials(other_molecule, third_molecule, molecule)
        own = copied_materials(molecule).first

        reconciled = reconcile_shifted([removed, gone, kept])

        expect(reconciled['startingMaterials']).to eq(own.id.to_s => entry(3))
        expect(dropped).to contain_exactly([removed.id.to_s, :no_match], [gone.id.to_s, :no_match])
      end

      it 'keeps two materials of one molecule apart when an earlier material was removed' do
        _removed, first, second = source_materials(other_molecule, molecule, molecule)
        own_first, own_second = copied_materials(molecule, molecule)

        reconciled = reconcile_shifted([first, second])

        expect(reconciled['startingMaterials']).to eq(own_first.id.to_s => entry(1), own_second.id.to_s => entry(2))
      end

      it 'drops the keys as ambiguous when one of two materials of the molecule was removed' do
        materials = source_materials(molecule, molecule)
        copied_materials(molecule)

        reconciled = reconcile_shifted(materials)

        expect(reconciled['startingMaterials']).to eq({})
        expect(dropped).to match_array(materials.map { |sample| [sample.id.to_s, :ambiguous] })
      end

      it 'drops the key as ambiguous when several free own materials have its molecule' do
        removed, gone, shifted = source_materials(third_molecule, fourth_molecule, molecule)
        copied_materials(molecule, molecule)

        reconciled = reconcile_shifted([removed, gone, shifted])

        expect(reconciled['startingMaterials']).to eq({})
        expect(dropped).to include([shifted.id.to_s, :ambiguous])
      end

      it 'drops the keys as ambiguous when several unplaced keys compete for the free material' do
        removed, first, second = source_materials(third_molecule, molecule, molecule)
        copied_materials(molecule)

        reconcile_shifted([removed, first, second])

        expect(dropped).to include([first.id.to_s, :ambiguous], [second.id.to_s, :ambiguous])
      end

      it 'does not place a key by molecule when no origin reaction owns its material' do
        copied_materials(molecule)
        stray = create(:sample, molecule: molecule)

        reconciled = reconcile_shifted([stray])

        expect(reconciled['startingMaterials']).to eq({})
        expect(dropped).to eq([[stray.id.to_s, :no_match]])
      end
    end

    it "prefers the nearest origin's entry, whatever the order of the stored keys" do
      grandparent = create(:reaction, creator: user)
      older = link(grandparent, ReactionsStartingMaterialSample, create(:sample, molecule: molecule), 0)
      nearer = link(source, ReactionsStartingMaterialSample, create(:sample, molecule: molecule), 0)
      own = link(reaction, ReactionsStartingMaterialSample, create(:sample, molecule: molecule), 0)

      reconciled = reconcile(
        { startingMaterials: { older.id.to_s => entry(1), nearer.id.to_s => entry(2) } },
        origin_reactions: [source, grandparent],
      )

      expect(reconciled['startingMaterials']).to eq(own.id.to_s => entry(2))
    end

    it 'drops an outdated entry instead of placing it on another material of the molecule' do
      outdated = link(source, ReactionsStartingMaterialSample, create(:sample, molecule: molecule), 0)
      own = link(reaction, ReactionsStartingMaterialSample, create(:sample, molecule: molecule), 0)
      link(reaction, ReactionsStartingMaterialSample, create(:sample, molecule: molecule), 1)
      dropped = []

      reconciled = reconcile(
        { startingMaterials: { own.id.to_s => entry(1), outdated.id.to_s => entry(2) } },
        origin_reactions: [source], on_drop: ->(*args) { dropped << args.values_at(1, 3) },
      )

      expect(reconciled['startingMaterials']).to eq(own.id.to_s => entry(1))
      expect(dropped).to eq([[outdated.id.to_s, :occupied]])
    end

    it "drops the reaction's own key left in the group its material was moved out of" do
      moved = link(reaction, ReactionsStartingMaterialSample, create(:sample, molecule: molecule), 0)
      link(reaction, ReactionsReactantSample, create(:sample, molecule: molecule), 0)

      reconciled = reconcile({ reactants: { moved.id.to_s => entry(1) } }, origin_reactions: [source])

      expect(reconciled['reactants']).to eq({})
    end

    context 'when the origin reaction no longer has the material' do
      let!(:removed) { link(source, ReactionsStartingMaterialSample, create(:sample, molecule: molecule), 0) }
      let!(:own) { link(reaction, ReactionsStartingMaterialSample, create(:sample, molecule: molecule), 0) }

      def reconcile_keys(*samples)
        keys = samples.each_with_index.to_h { |sample, index| [sample.id.to_s, entry(index + 1)] }
        reconcile({ startingMaterials: keys }, origin_reactions: [source])['startingMaterials']
      end

      it 'places the key on the one own material of the molecule' do
        removed.destroy!

        expect(reconcile_keys(removed)).to eq(own.id.to_s => entry(1))
      end

      it 'does so when the origin reaction was deleted' do
        source.destroy!

        expect(reconcile_keys(removed)).to eq(own.id.to_s => entry(1))
      end

      it 'drops the keys when the origin also has a current material of the molecule' do
        removed.destroy!
        current = link(source, ReactionsStartingMaterialSample, create(:sample, molecule: molecule), 0)
        link(reaction, ReactionsStartingMaterialSample, create(:sample, molecule: molecule), 1)

        expect(reconcile_keys(removed, current)).to eq({})
      end
    end

    context 'with materials without a structure, which share a placeholder molecule' do
      let(:placeholder) { Molecule.find_or_create_dummy }

      it 'does not place a key on another such material' do
        link(source, ReactionsReactantSample, create(:sample, molecule: molecule), 0)
        resin = link(source, ReactionsReactantSample, create(:sample, molecule: placeholder), 1)
        link(reaction, ReactionsReactantSample, create(:sample, molecule: placeholder), 0)

        reconciled = reconcile({ reactants: { resin.id.to_s => entry(1) } }, origin_reactions: [source])

        expect(reconciled['reactants']).to eq({})
      end

      it 'pairs them by position when the groups are the same throughout' do
        link(source, ReactionsReactantSample, create(:sample, molecule: molecule), 0)
        resin = link(source, ReactionsReactantSample, create(:sample, molecule: placeholder), 1)
        link(reaction, ReactionsReactantSample, create(:sample, molecule: molecule), 0)
        copied = link(reaction, ReactionsReactantSample, create(:sample, molecule: placeholder), 1)

        reconciled = reconcile({ reactants: { resin.id.to_s => entry(1) } }, origin_reactions: [source])

        expect(reconciled['reactants']).to eq(copied.id.to_s => entry(1))
      end
    end

    it 'does not pair molecule-less materials by position' do
      source_sample = link(source, ReactionsProductSample, create(:sample), 0)
      copied_sample = link(reaction, ReactionsProductSample, create(:sample), 0)
      [source_sample, copied_sample].each { |sample| sample.update_column(:molecule_id, nil) } # rubocop:disable Rails/SkipsModelValidations

      reconciled = reconcile({ products: { source_sample.id.to_s => entry(3) } }, origin_reactions: [source])

      expect(reconciled['products']).to eq({})
    end

    it 'pairs SBMM samples by position only when they are the same macromolecule' do
      macromolecule = create(:uniprot_sbmm)
      source_same = link_sbmm(source, create_sbmm_sample(macromolecule), 0)
      source_other = link_sbmm(source, create_sbmm_sample, 1)
      copied_same = link_sbmm(reaction, create_sbmm_sample(macromolecule), 0)
      link_sbmm(reaction, create_sbmm_sample, 1)

      reconciled = reconcile(
        { reactants: { "sbmm:#{source_same.id}" => entry(4), "sbmm:#{source_other.id}" => entry(5) } },
        origin_reactions: [source],
      )

      expect(reconciled['reactants']).to eq("sbmm:#{copied_same.id}" => entry(4))
    end
  end
end
