# frozen_string_literal: true

require 'rails_helper'

describe Usecases::Reactions::RepairVariationMaterialKeys do
  let(:user) { create(:user) }
  let(:molecule) { create(:molecule) }
  let(:logger) { instance_double(Logger, info: nil, warn: nil) }
  let(:source) { create(:reaction, creator: user) }
  let(:source_sample) { create(:sample, molecule: molecule) }
  let(:copy) { create(:reaction, creator: user, origin: { 'id' => source.id }) }
  let(:copied_sample) { create(:sample, molecule: molecule) }
  let(:uuid) { SecureRandom.uuid }

  def stored_variations(starting_materials)
    { uuid => { 'id' => 1, 'uuid' => uuid, 'startingMaterials' => starting_materials, 'reactants' => {},
                'products' => {}, 'solvents' => {} } }
  end

  def entry(mass)
    { 'mass' => { 'value' => mass, 'unit' => 'g' } }
  end

  before do
    ReactionsStartingMaterialSample.create!(reaction: source, sample: source_sample, position: 0)
    ReactionsStartingMaterialSample.create!(reaction: copy, sample: copied_sample, position: 0)
    # A copy persisted with the source reaction's keys, as a failed create left it.
    copy.update_column(:variations, stored_variations(source_sample.id.to_s => entry(1))) # rubocop:disable Rails/SkipsModelValidations
  end

  it 'only reports in a dry run' do
    result = described_class.new(apply: false, logger: logger).execute!

    expect(result.repaired).to eq([copy.id])
    expect(copy.reload[:variations]).to eq(stored_variations(source_sample.id.to_s => entry(1)))
  end

  it 'remaps the copy and keeps the stored format' do
    described_class.new(apply: true, logger: logger).execute!

    expect(copy.reload[:variations]).to eq(stored_variations(copied_sample.id.to_s => entry(1)))
  end

  it 'is idempotent' do
    described_class.new(apply: true, logger: logger).execute!

    expect(described_class.new(apply: true, logger: logger).execute!.repaired).to eq([])
  end

  it 'logs a reaction that fails and carries on' do
    broken = create(:reaction, creator: user)
    broken.update_column(:variations, stored_variations('1' => entry(1))) # rubocop:disable Rails/SkipsModelValidations
    allow_any_instance_of(Reaction).to receive(:reconcile_variation_material_keys).and_wrap_original do |original, **kw| # rubocop:disable RSpec/AnyInstance
      raise ArgumentError, 'malformed' if original.receiver.id == broken.id

      original.call(**kw)
    end

    result = described_class.new(apply: true, logger: logger).execute!

    expect(result.failed).to eq([broken.id])
    expect(copy.reload[:variations]).to eq(stored_variations(copied_sample.id.to_s => entry(1)))
    expect(logger).to have_received(:warn).with(/Reaction #{broken.id}: variations not repaired/)
  end

  context 'with a copy of a copy keyed by an earlier ancestor' do
    let(:other_molecule) { create(:molecule) }

    # Builds root -> ... -> leaf along +origin+, each reaction with one sample per molecule as starting
    # materials, and returns the reactions and their samples, root first.
    def origin_chain(length, molecules: [molecule, other_molecule])
      reactions = []
      samples = []
      length.times do
        origin = reactions.last && { 'id' => reactions.last.id }
        reactions << create(:reaction, creator: user, origin: origin)
        samples << molecules.each_with_index.map do |mol, position|
          ReactionsStartingMaterialSample.create!(reaction: reactions.last, sample: create(:sample, molecule: mol),
                                                  position: position).sample
        end
      end
      [reactions, samples]
    end

    def keyed(samples, masses = [1, 2])
      samples.zip(masses).to_h { |sample, mass| [sample.id.to_s, entry(mass)] }
    end

    def store(reaction, starting_materials)
      reaction.update_column(:variations, stored_variations(starting_materials)) # rubocop:disable Rails/SkipsModelValidations
    end

    it 'remaps keys of the root reaction 3 hops back by position' do
      reactions, samples = origin_chain(4)
      store(reactions.last, keyed(samples.first))

      described_class.new(apply: true, logger: logger).execute!

      expect(reactions.last.reload[:variations]).to eq(stored_variations(keyed(samples.last)))
      expected_chain = reactions[0..2].reverse.map(&:id).join(' -> ')
      expect(logger).to have_received(:info).with(/Reaction #{reactions.last.id}: repaired .*#{expected_chain}\)/)
    end

    it 'follows a long series of copies back to the root' do
      reactions, samples = origin_chain(24)
      store(reactions.last, keyed(samples.first))

      described_class.new(apply: true, logger: logger).execute!

      expect(reactions.last.reload[:variations]).to eq(stored_variations(keyed(samples.last)))
    end

    it 'remaps the keys of a deleted ancestor' do
      reactions, samples = origin_chain(3)
      store(reactions.last, keyed(samples.first))
      reactions.first.destroy!

      described_class.new(apply: true, logger: logger).execute!

      expect(reactions.last.reload[:variations]).to eq(stored_variations(keyed(samples.last)))
    end

    it 'moves the entry of a material that was removed and added again, in the reaction and in its copies' do
      reactions, samples = origin_chain(2)
      removed = samples.first.first
      removed.destroy!
      added = ReactionsStartingMaterialSample.create!(reaction: reactions.first, position: 0,
                                                      sample: create(:sample, molecule: molecule)).sample
      reactions.each { |reaction| store(reaction, keyed([removed])) }

      described_class.new(apply: true, logger: logger).execute!

      expect(reactions.first.reload[:variations]).to eq(stored_variations(keyed([added])))
      expect(reactions.last.reload[:variations]).to eq(stored_variations(keyed([samples.last.first])))
      expect(logger).to have_received(:warn)
        .with(/Reaction #{reactions.first.id}: startingMaterials key #{removed.id} \[replaced\].* #{added.id}\z/)
    end

    it 'stops at the first ancestor owning every stale key' do
      reactions, samples = origin_chain(3)
      reactions.first.update_column(:origin, { 'id' => copy.id }) # rubocop:disable Rails/SkipsModelValidations
      store(reactions.last, keyed(samples[1]))

      described_class.new(apply: false, logger: logger).execute!

      expect(logger).to have_received(:info)
        .with("Reaction #{reactions.last.id}: would repair variations material keys (origin chain: #{reactions[1].id})")
    end

    it 'maps keys owned by different ancestors' do
      reactions, samples = origin_chain(3)
      store(reactions.last, keyed([samples[0][0], samples[1][1]]))

      described_class.new(apply: true, logger: logger).execute!

      expect(reactions.last.reload[:variations]).to eq(stored_variations(keyed(samples.last)))
    end

    it 'follows an origin id stored as a string' do
      reactions, samples = origin_chain(3)
      reactions.last.update_column(:origin, { 'id' => reactions[1].id.to_s }) # rubocop:disable Rails/SkipsModelValidations
      store(reactions.last, keyed(samples.first))

      described_class.new(apply: true, logger: logger).execute!

      expect(reactions.last.reload[:variations]).to eq(stored_variations(keyed(samples.last)))
    end

    it 'drops keys that no ancestor owns, and terminates on an origin cycle' do
      reactions, = origin_chain(2)
      reactions.first.update_column(:origin, { 'id' => reactions.last.id }) # rubocop:disable Rails/SkipsModelValidations
      _, unrelated_samples = origin_chain(1)
      store(reactions.last, keyed(unrelated_samples.first))

      result = described_class.new(apply: true, logger: logger).execute!

      expect(result.repaired).to include(reactions.last.id)
      expect(reactions.last.reload[:variations]).to eq(stored_variations({}))
      expect(logger).to have_received(:info).with(/Reaction #{reactions.last.id}: drops startingMaterials key/).twice
    end

    it 'places a key whose position shifted on the same molecule, and warns about an ambiguous one' do
      removed = [create(:molecule), create(:molecule)]
      root, root_samples = origin_chain(1, molecules: removed + [molecule, other_molecule])
      root_samples = root_samples.first
      copy_of_copy, copy_samples = origin_chain(1, molecules: [molecule, other_molecule, other_molecule])
      copy_of_copy.first.update_column(:origin, { 'id' => root.first.id }) # rubocop:disable Rails/SkipsModelValidations
      store(copy_of_copy.first, keyed(root_samples[2..3]))

      described_class.new(apply: true, logger: logger).execute!

      expect(copy_of_copy.first.reload[:variations]).to eq(stored_variations(keyed([copy_samples.first.first])))
      expect(logger).to have_received(:warn)
        .with(/Reaction #{copy_of_copy.first.id}: drops startingMaterials key #{root_samples[3].id} \[ambiguous\]/)
    end

    it 'skips reactions without stale keys' do
      reactions, samples = origin_chain(2)
      store(reactions.last, keyed(samples.last))
      result = described_class.new(apply: true, logger: logger).execute!

      expect(result.repaired).not_to include(reactions.last.id)
      expect(reactions.last.reload[:variations]).to eq(stored_variations(keyed(samples.last)))
    end
  end
end
