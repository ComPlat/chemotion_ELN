# frozen_string_literal: true

require 'rails_helper'

load 'db/migrate/20261020120000_return_materials_moved_by_reaction_saves.rb'

RSpec.describe 'migration 20261020120000: ReturnMaterialsMovedByReactionSaves' do # rubocop:disable RSpec/DescribeClass
  let(:migration) { ReturnMaterialsMovedByReactionSaves.new }
  let(:user) { create(:person) }
  let(:collection) { create(:collection, user: user) }
  let(:copy_collection) { create(:collection, user: user) }
  let(:original) { create(:reaction, name: 'Reaction', creator: user, collections: [collection]) }
  let(:copy) { create(:reaction, name: 'Reaction', creator: user, collections: [copy_collection]) }
  let(:moved_at) { 1.day.ago.change(usec: 0) }
  let(:solvent) do
    old_sample(name: 'solvent', target_amount_value: 10, target_amount_unit: 'ml')
  end

  before { migration.verbose = false }

  # A sample that exists well before the move, as on a real instance (its history starts then).
  def old_sample(**attributes)
    travel_to(moved_at - 2.days) { create(:sample, creator: user, collections: [collection], **attributes) }
  end

  # One request of +by+: its versions share a logidze uuid, as in the API.
  def as_request(by, at)
    travel_to(at) do
      Logidze.with_responsible!(by.id)
      yield
    ensure
      Logidze.clear_responsible!
    end
  end

  # An older client's save of +to+ that took the link: it writes its amount to the sample, then moves the link.
  def move(link, to:, amount: 3, at: moved_at, name: nil)
    as_request(user, at) do
      to.update!(updated_at: Time.current)
      link.sample.update!({ target_amount_value: amount, name: name }.compact)
      link.update!(reaction_id: to.id)
    end
  end

  def link_to(reaction, sample, klass: ReactionsPurificationSolventSample, **values)
    travel_to(moved_at - 1.day) { klass.create!(reaction: reaction, sample: sample, position: 0, **values) }
  end

  def links_of(reaction)
    ReactionsSample.where(reaction_id: reaction.id)
  end

  # A new material of the solvent's molecule added to +reaction+ at +at+.
  def readd(reaction, at:)
    travel_to(at) do
      sample = create(:sample, creator: user, collections: [collection], molecule: solvent.molecule)
      ReactionsPurificationSolventSample.create!(reaction: reaction, sample: sample, position: 0)
    end
  end

  context 'when a reaction copy took a purification solvent' do
    let!(:link) { link_to(original, solvent, position: 2) }
    let(:copy_link) { links_of(copy).first }

    before do
      move(link, to: copy)
      as_request(user, moved_at + 1.minute) do
        copy.update!(updated_at: Time.current)
        link.update!(position: 0)
      end
      migration.up
    end

    it 'gives the link back to the original reaction with the values it had there' do
      expect(link.reload).to have_attributes(reaction_id: original.id, sample_id: solvent.id, position: 2,
                                             type: 'ReactionsPurificationSolventSample')
    end

    it "gives the original sample back its amount from before the copy's save" do
      expect(solvent.reload.target_amount_value).to eq(10)
    end

    it 'gives the copy a new sample split from the original, with the amount and link values it had' do
      expect(copy_link).to have_attributes(type: 'ReactionsPurificationSolventSample', position: 0)
      expect(copy_link.sample).to have_attributes(parent: solvent, target_amount_value: 3, created_by: user.id)
      expect(copy_link.sample.collections).to include(copy_collection)
    end

    it 'leaves one live link per sample' do
      expect(ReactionsSample.where(sample_id: solvent.id).pluck(:reaction_id)).to eq([original.id])
    end
  end

  context 'when someone else changed the sample after the move' do
    let(:other_user) { create(:person) }
    let!(:link) { link_to(original, solvent) }

    before do
      move(link, to: copy)
      as_request(other_user, moved_at + 1.hour) { solvent.update!(target_amount_value: 7) }
      migration.up
    end

    it 'keeps that change on the original sample' do
      expect(solvent.reload.target_amount_value).to eq(7)
      expect(link.reload.reaction_id).to eq(original.id)
    end
  end

  context "when someone else changed an amount's value after the copy's save changed its unit" do # rubocop:disable RSpec/MultipleMemoizedHelpers
    let(:other_user) { create(:person) }
    let(:sample) { old_sample(target_amount_value: 10, target_amount_unit: 'g') }
    let!(:link) { link_to(original, sample) }

    before do
      as_request(user, moved_at) do
        copy.update!(updated_at: Time.current)
        link.sample.update!(target_amount_value: 3, target_amount_unit: 'l')
        link.update!(reaction_id: copy.id)
      end
      as_request(other_user, moved_at + 1.hour) { Sample.find(sample.id).update!(target_amount_value: 7) }
      migration.up
    end

    it 'keeps the unit with the value', :aggregate_failures do
      expect(link.reload.reaction_id).to eq(original.id)
      expect(sample.reload).to have_attributes(target_amount_value: 7, target_amount_unit: 'l')
    end
  end

  context 'when someone else changed a moved starting material after the move' do # rubocop:disable RSpec/MultipleMemoizedHelpers
    let(:other_user) { create(:person) }
    let(:sample) { old_sample(target_amount_value: 10) }
    let!(:link) { link_to(original, sample, klass: ReactionsStartingMaterialSample, equivalent: 1) }

    before do
      link_to(copy, old_sample(target_amount_value: 5), klass: ReactionsStartingMaterialSample, reference: true)
      move(link, to: copy)
      # saving the sample also writes versions of the moved link (its equivalent) and of the copy (its scheme)
      as_request(other_user, moved_at + 1.hour) { Sample.find(sample.id).update!(target_amount_value: 7) }
      migration.up
    end

    it 'keeps that change on the original sample' do
      expect(sample.reload.target_amount_value).to eq(7)
      expect(link.reload.reaction_id).to eq(original.id)
    end
  end

  context 'when someone else changed the amount of a moved starting material after the move' do # rubocop:disable RSpec/MultipleMemoizedHelpers
    let(:other_user) { create(:person) }
    let(:sample) { old_sample(target_amount_value: 10, target_amount_unit: 'g') }
    let!(:link) { link_to(original, sample, klass: ReactionsStartingMaterialSample, equivalent: 2, position: 1) }

    before do
      link_to(original, old_sample(target_amount_value: 5, target_amount_unit: 'g', molecule: sample.molecule),
              klass: ReactionsStartingMaterialSample, reference: true)
      move(link, to: copy)
      as_request(other_user, moved_at + 1.hour) { Sample.find(sample.id).update!(target_amount_value: 7) }
      migration.up
    end

    it 'recomputes the equivalent of the returned link from the amount kept' do
      expect(link.reload).to have_attributes(reaction_id: original.id)
      expect(link.equivalent).to be_within(1e-6).of(1.4)
    end
  end

  context 'when the copy has variations stored by variation uuid' do # rubocop:disable RSpec/MultipleMemoizedHelpers
    let(:sample) { old_sample }
    let!(:link) { link_to(original, sample, klass: ReactionsStartingMaterialSample, equivalent: 1) }
    let(:entry) { { 'aux' => { 'equivalent' => 1 } } }

    before do
      move(link, to: copy)
      materials = { sample.id.to_s => entry, '999' => entry }
      stored = { 'u1' => { 'id' => 1, 'uuid' => 'u1', 'startingMaterials' => materials } }
      copy.update_columns(variations: stored) # rubocop:disable Rails/SkipsModelValidations
      migration.up
    end

    it 'renames only that key to the new sample and keeps the stored shape' do
      new_id = links_of(copy).first.sample_id
      stored = copy.reload[:variations]
      expect(stored).to be_a(Hash)
      expect(stored['u1']['startingMaterials'].keys).to contain_exactly(new_id.to_s, '999')
    end
  end

  context 'when the original reaction has that material again' do
    let!(:link) { link_to(original, solvent) }

    before do
      move(link, to: copy)
      readded = create(:sample, creator: user, collections: [collection], molecule: solvent.molecule)
      ReactionsPurificationSolventSample.create!(reaction: original, sample: readded, position: 0)
      migration.up
    end

    it 'leaves the link with the copy' do
      expect(link.reload.reaction_id).to eq(copy.id)
      expect(links_of(copy).count).to eq(1)
    end
  end

  context 'when a copy took two links of one molecule' do
    let(:second) { old_sample(name: 'second', molecule: solvent.molecule) }
    let!(:links) { [link_to(original, solvent), link_to(original, second, position: 1)] }

    before do
      links.each_with_index { |link, index| move(link, to: copy, at: moved_at + index.minutes) }
      migration.up
    end

    it 'returns both, the second not blocked by the first' do
      expect(links.map { |link| link.reload.reaction_id }).to eq([original.id, original.id])
      expect(links_of(copy).count).to eq(2)
    end
  end

  context 'when the original reaction got the material again and a second copy took that one' do
    let(:second_copy) { create(:reaction, name: 'Reaction', creator: user, collections: [copy_collection]) }
    let!(:link) { link_to(original, solvent) }

    before do
      move(link, to: copy)
      readded = travel_to(moved_at + 1.hour) do
        sample = create(:sample, creator: user, collections: [collection], molecule: solvent.molecule)
        ReactionsPurificationSolventSample.create!(reaction: original, sample: sample, position: 0)
      end
      move(readded, to: second_copy, at: moved_at + 2.hours)
      migration.up
    end

    it 'returns only the material it got again, though the first link comes first' do
      expect(links_of(original).count).to eq(1)
      expect(link.reload.reaction_id).to eq(copy.id)
      expect(links_of(second_copy).count).to eq(1)
    end
  end

  context 'when the older link predates the timestamps columns' do
    let(:second_copy) { create(:reaction, name: 'Reaction', creator: user, collections: [copy_collection]) }
    let!(:link) { link_to(original, solvent) }

    before do
      Logidze.without_logging { link.update_column(:created_at, nil) } # rubocop:disable Rails/SkipsModelValidations
      move(link, to: copy)
      readded = readd(original, at: moved_at + 1.hour)
      move(readded, to: second_copy, at: moved_at + 2.hours)
      migration.up
    end

    it 'still returns only the material the original reaction got again' do
      expect(links_of(original).count).to eq(1)
      expect(link.reload.reaction_id).to eq(copy.id)
    end
  end

  context 'when the material the original reaction got again cannot be returned' do
    let(:second_copy) { create(:reaction, name: 'Reaction', creator: user, collections: [copy_collection]) }
    let!(:link) { link_to(original, solvent) }

    before do
      move(link, to: copy)
      readded = readd(original, at: moved_at + 1.hour)
      move(readded, to: second_copy, at: moved_at + 2.hours)
      # a later change of its sample makes that link unrepairable (skipped as sample_changed)
      other = old_sample(name: 'other', molecule: solvent.molecule)
      as_request(user, moved_at + 3.hours) { readded.update!(sample: other) }
      migration.up
    end

    it 'returns the older link instead, so the original reaction keeps the material' do
      expect(links_of(second_copy).count).to eq(1)
      expect(link.reload.reaction_id).to eq(original.id)
      expect(links_of(original).count).to eq(1)
    end
  end

  context 'when the material the original reaction got again was deleted with the copy that took it' do
    let(:second_copy) { create(:reaction, name: 'Reaction', creator: user, collections: [copy_collection]) }
    let!(:link) { link_to(original, solvent) }

    before do
      move(link, to: copy)
      readded = readd(original, at: moved_at + 1.hour)
      move(readded, to: second_copy, at: moved_at + 2.hours)
      travel_to(moved_at + 3.hours) do
        readded.update!(deleted_at: Time.current)
        second_copy.update!(deleted_at: Time.current)
      end
      migration.up
    end

    it 'revives only that one, and the older link stays with its copy' do
      expect(link.reload.reaction_id).to eq(copy.id)
      expect(links_of(original).count).to eq(1)
      expect(links_of(original).first.sample_id).not_to eq(solvent.id)
    end
  end

  context 'when the original reaction always had another material of that molecule' do
    let!(:link) { link_to(original, solvent) }

    before do
      link_to(original, old_sample(name: 'kept', molecule: solvent.molecule), position: 1)
      move(link, to: copy)
      migration.up
    end

    it 'still returns the link' do
      expect(link.reload.reaction_id).to eq(original.id)
    end
  end

  context 'when the creator of the copy is deleted' do
    let(:copy_owner) { create(:person) }
    let(:copy) { create(:reaction, name: 'Reaction', creator: copy_owner, collections: [copy_collection]) }
    let!(:link) { link_to(original, solvent) }

    before do
      move(link, to: copy)
      copy_owner.destroy
      migration.up
    end

    it "gives the copy's new sample to the sample's live creator" do
      expect(link.reload.reaction_id).to eq(original.id)
      expect(links_of(copy).first.sample.created_by).to eq(user.id)
    end
  end

  context 'when a starting material was moved' do
    let(:sample) { old_sample }
    let!(:link) { link_to(original, sample, klass: ReactionsStartingMaterialSample) }

    before do
      move(link, to: copy)
      migration.up
    end

    it 'points the element tags at the reaction of each sample' do
      expect(sample.reload.tag.taggable_data['reaction_id']).to eq(original.id)
      expect(links_of(copy).first.sample.tag.taggable_data['reaction_id']).to eq(copy.id)
    end
  end

  context 'when the history predates the weight percentage columns' do
    let(:sample) { old_sample }
    let!(:link) { link_to(original, sample, klass: ReactionsStartingMaterialSample) }

    before do
      ActiveRecord::Base.connection.execute(<<~SQL.squish)
        UPDATE reactions_samples
        SET log_data = jsonb_set(log_data, '{h,0,c}', (log_data #> '{h,0,c}') - 'weight_percentage' - 'weight_percentage_reference')
        WHERE id = #{link.id}
      SQL
      move(link, to: copy)
      as_request(user, moved_at + 1.minute) do
        copy.update!(updated_at: Time.current)
        link.update!(weight_percentage_reference: true, weight_percentage: 0.5)
      end
      migration.up
    end

    it 'returns the link with the default weight percentage values' do
      expect(link.reload).to have_attributes(reaction_id: original.id, weight_percentage_reference: false,
                                             weight_percentage: nil)
    end
  end

  context 'when the link came back to the original reaction in between' do
    let(:third) { create(:reaction, name: 'Reaction', creator: user, collections: [copy_collection]) }
    let!(:link) { link_to(original, solvent) }

    before do
      move(link, to: copy, amount: 3)
      move(link, to: original, amount: 7, at: moved_at + 1.hour)
      move(link, to: third, amount: 5, at: moved_at + 2.hours)
      migration.up
    end

    it "keeps the original's own change from when it had the link again" do
      expect(link.reload.reaction_id).to eq(original.id)
      expect(solvent.reload.target_amount_value).to eq(7)
    end
  end

  context 'when the original reaction has a new reference material since' do # rubocop:disable RSpec/MultipleMemoizedHelpers
    let(:sample) { old_sample(target_amount_value: 20, target_amount_unit: 'g') }
    let!(:link) { link_to(original, sample, klass: ReactionsStartingMaterialSample, reference: true, equivalent: 1) }
    # another molecule, so the original did not get the moved material again
    let(:reference) { create(:sample, creator: user, target_amount_value: 10, target_amount_unit: 'g') }

    before do
      move(link, to: copy, amount: 20)
      ReactionsStartingMaterialSample.create!(reaction: original, sample: reference, reference: true, position: 1)
      migration.up
    end

    it 'returns the link without a second reference, and the copy keeps its own' do
      expect(link.reload).to have_attributes(reaction_id: original.id, reference: false)
      expect(links_of(copy).first.reference).to be(true)
    end

    it 'computes the equivalent of the returned link against the new reference' do
      expected = sample.reload.amount_mmol(:target) / reference.reload.amount_mmol(:target)
      expect(expected).not_to be_within(1e-6).of(1)
      expect(link.reload.equivalent).to be_within(1e-6).of(expected)
    end
  end

  context "when the original reaction's reference material was moved" do # rubocop:disable RSpec/MultipleMemoizedHelpers
    let(:reference) { old_sample(target_amount_value: 10, target_amount_unit: 'g') }
    let(:other) { old_sample(target_amount_value: 20, target_amount_unit: 'g', molecule: reference.molecule) }
    let!(:link) { link_to(original, reference, klass: ReactionsStartingMaterialSample, reference: true, equivalent: 1) }
    let!(:other_link) do
      link_to(original, other, klass: ReactionsStartingMaterialSample, equivalent: 2, position: 1)
    end

    before do
      # the copy's save writes its amount to the reference while it is still the original's, which
      # recomputes the original's other equivalents from it
      move(link, to: copy, amount: 4)
      migration.up
    end

    it "recomputes the original's equivalents from the restored reference" do
      expect(link.reload).to have_attributes(reaction_id: original.id, reference: true)
      expect(reference.reload.target_amount_value).to eq(10)
      expect(other_link.reload.equivalent).to be_within(1e-6).of(2)
    end
  end

  context "when the original reaction's reference amount changed after the move" do # rubocop:disable RSpec/MultipleMemoizedHelpers
    let(:reference) { old_sample(target_amount_value: 10, target_amount_unit: 'g') }
    let(:sample) { old_sample(target_amount_value: 20, target_amount_unit: 'g', molecule: reference.molecule) }
    let!(:reference_link) do
      link_to(original, reference, klass: ReactionsStartingMaterialSample, reference: true, equivalent: 1)
    end
    let!(:link) { link_to(original, sample, klass: ReactionsStartingMaterialSample, equivalent: 2, position: 1) }

    before do
      move(link, to: copy, amount: 20)
      as_request(user, moved_at + 1.hour) { reference.update!(target_amount_value: 5) }
      migration.up
    end

    it 'recomputes the equivalent of the returned link against the current reference amount' do
      expect(link.reload.reaction_id).to eq(original.id)
      expect(reference_link.reload.reference).to be(true)
      expect(link.equivalent).to be_within(1e-6).of(4)
    end
  end

  [
    ['the link it took is older than the moved one', -1.hour],
    ['the link it took is newer than the moved one', 1.hour],
  ].each do |description, created_offset|
    context "when the original reaction took that material from another reaction after the move, and #{description}" do # rubocop:disable RSpec/MultipleMemoizedHelpers
      let(:other) { create(:reaction, name: 'Other', creator: user, collections: [collection]) }
      let(:taken) { old_sample(name: 'taken', molecule: solvent.molecule) }
      let!(:link) { link_to(original, solvent) }
      let!(:taken_link) do
        sample = taken
        travel_to(moved_at - 1.day + created_offset) do
          ReactionsPurificationSolventSample.create!(reaction: other, sample: sample, position: 0)
        end
      end

      before do
        move(link, to: copy)
        move(taken_link, to: original, at: moved_at + 1.hour)
        migration.up
      end

      it 'leaves the moved link with the copy, so the original lists the material once', :aggregate_failures do
        expect(link.reload.reaction_id).to eq(copy.id)
        expect(taken_link.reload.reaction_id).to eq(other.id)
        expect(links_of(original).count).to eq(1)
        expect(links_of(original).first.sample.molecule_id).to eq(solvent.molecule_id)
      end
    end
  end

  context 'when an older link entered the original reaction after the move and moved on to another copy' do # rubocop:disable RSpec/MultipleMemoizedHelpers
    let(:other) { create(:reaction, name: 'Other', creator: user, collections: [collection]) }
    let(:second_copy) { create(:reaction, name: 'Reaction', creator: user, collections: [copy_collection]) }
    let(:taken) { old_sample(name: 'taken', molecule: solvent.molecule) }
    let!(:taken_link) do
      sample = taken
      travel_to(moved_at - 1.day - 1.hour) do
        ReactionsPurificationSolventSample.create!(reaction: other, sample: sample, position: 0)
      end
    end
    let!(:link) { link_to(original, solvent) }

    before do
      move(link, to: copy)
      move(taken_link, to: original, at: moved_at + 1.hour)
      move(taken_link, to: second_copy, at: moved_at + 2.hours)
      migration.up
    end

    it 'gives the original that material once', :aggregate_failures do
      expect(taken_link.reload.reaction_id).to eq(other.id)
      expect(links_of(original).count).to eq(1)
      expect(links_of(second_copy).count).to eq(1)
    end
  end

  context 'when another link of that molecule was moved away and returned after the move' do # rubocop:disable RSpec/MultipleMemoizedHelpers
    let(:detour) { create(:reaction, name: 'Detour', creator: user, collections: [collection]) }
    let(:own) { old_sample(name: 'own', molecule: solvent.molecule) }
    let!(:own_link) { link_to(original, own, position: 1) }
    let!(:link) { link_to(original, solvent) }

    before do
      move(own_link, to: detour, at: moved_at - 1.hour)
      move(link, to: copy)
      # returned later, as the migration that repaired moved links in place did
      travel_to(moved_at + 1.hour) { own_link.update!(reaction_id: original.id) }
      migration.up
    end

    it 'still returns the link, as the other material was always the original\'s' do
      expect(link.reload.reaction_id).to eq(original.id)
      expect(links_of(original).count).to eq(2)
    end
  end

  context "when a copy's reference amount changed after a copy of the copy took the material" do # rubocop:disable RSpec/MultipleMemoizedHelpers
    let(:third) { create(:reaction, name: 'Reaction', creator: user, collections: [copy_collection]) }
    let(:sample) { old_sample(target_amount_value: 20, target_amount_unit: 'g') }
    let(:reference) { old_sample(target_amount_value: 10, target_amount_unit: 'g', molecule: sample.molecule) }
    let!(:reference_link) do
      link_to(copy, reference, klass: ReactionsStartingMaterialSample, reference: true, equivalent: 1, position: 1)
    end
    let!(:link) { link_to(original, sample, klass: ReactionsStartingMaterialSample, equivalent: 1) }

    before do
      move(link, to: copy, amount: 20)
      move(link, to: third, amount: 20, at: moved_at + 1.hour)
      as_request(user, moved_at + 2.hours) { reference.update!(target_amount_value: 5) }
      migration.up
    end

    it "computes the copy's new link against its current reference" do
      new_link = links_of(copy).where.not(id: reference_link.id).first
      expected = new_link.sample.amount_mmol(:target) / reference.reload.amount_mmol(:target)
      expect(new_link.equivalent).to be_within(1e-6).of(expected)
    end
  end

  context 'when a copy of the copy took the link after a second copy took the material the original got again' do # rubocop:disable RSpec/MultipleMemoizedHelpers
    let(:second_copy) { create(:reaction, name: 'Reaction', creator: user, collections: [copy_collection]) }
    let(:third) { create(:reaction, name: 'Reaction', creator: user, collections: [copy_collection]) }
    let!(:link) { link_to(original, solvent) }

    before do
      move(link, to: copy)
      readded = readd(original, at: moved_at + 1.hour)
      move(readded, to: second_copy, at: moved_at + 2.hours)
      # the link's last move is now newer than the re-added material's, so it is repaired first
      move(link, to: third, at: moved_at + 3.hours)
      migration.up
    end

    it 'returns only the material the original got again', :aggregate_failures do
      expect(link.reload.reaction_id).to eq(third.id)
      expect(links_of(original).count).to eq(1)
      expect(links_of(original).first.id).not_to eq(link.id)
    end
  end

  context 'when an older link passed through the original reaction after the move, and the link moved on last' do # rubocop:disable RSpec/MultipleMemoizedHelpers
    let(:other) { create(:reaction, name: 'Other', creator: user, collections: [collection]) }
    let(:second_copy) { create(:reaction, name: 'Reaction', creator: user, collections: [copy_collection]) }
    let(:third) { create(:reaction, name: 'Reaction', creator: user, collections: [copy_collection]) }
    let(:taken) { old_sample(name: 'taken', molecule: solvent.molecule) }
    let!(:taken_link) do
      sample = taken
      travel_to(moved_at - 1.day - 1.hour) do
        ReactionsPurificationSolventSample.create!(reaction: other, sample: sample, position: 0)
      end
    end
    let!(:link) { link_to(original, solvent) }

    before do
      move(link, to: copy)
      move(taken_link, to: original, at: moved_at + 1.hour)
      move(taken_link, to: second_copy, at: moved_at + 2.hours)
      # the link's last move is the newest, so it comes first
      move(link, to: third, at: moved_at + 3.hours)
      migration.up
    end

    it 'gives the original that material once, from the link that passed through it', :aggregate_failures do
      expect(link.reload.reaction_id).to eq(third.id)
      expect(taken_link.reload.reaction_id).to eq(other.id)
      expect(links_of(original).count).to eq(1)
      expect(links_of(original).first.sample.parent).to eq(taken)
    end
  end

  context 'when the material the original got again is taken on by a copy and cannot be returned' do # rubocop:disable RSpec/MultipleMemoizedHelpers
    let(:second_copy) { create(:reaction, name: 'Reaction', creator: user, collections: [copy_collection]) }
    let(:third) { create(:reaction, name: 'Reaction', creator: user, collections: [copy_collection]) }
    let(:elsewhere) { create(:reaction, name: 'Elsewhere', creator: user, collections: [collection]) }
    let!(:link) { link_to(original, solvent) }

    before do
      move(link, to: copy)
      readded = readd(original, at: moved_at + 1.hour)
      move(readded, to: second_copy, at: moved_at + 2.hours)
      move(link, to: third, at: moved_at + 3.hours)
      # its link is soft-deleted with the second copy, and its sample is used elsewhere since: it is skipped
      travel_to(moved_at + 4.hours) do
        readded.update!(deleted_at: Time.current)
        ReactionsPurificationSolventSample.create!(reaction: elsewhere, sample: readded.sample, position: 0)
      end
      migration.up
    end

    it 'returns the older link, so the original keeps the material' do
      expect(link.reload.reaction_id).to eq(original.id)
      expect(links_of(original).count).to eq(1)
    end
  end

  context 'when the link came back to the original reaction after it got that material again' do
    let(:second_copy) { create(:reaction, name: 'Reaction', creator: user, collections: [copy_collection]) }
    let!(:link) { link_to(original, solvent) }

    before do
      move(link, to: copy)
      readd(original, at: moved_at + 1.hour)
      # an older client's save of the original took the link back, then another copy took it
      move(link, to: original, at: moved_at + 2.hours)
      move(link, to: second_copy, at: moved_at + 3.hours)
      migration.up
    end

    it 'returns the link, as the original held both materials when it left last' do
      expect(link.reload.reaction_id).to eq(original.id)
      expect(links_of(original).count).to eq(2)
    end
  end

  context 'when two links block each other and a third one waits behind them' do # rubocop:disable RSpec/MultipleMemoizedHelpers
    let(:detour) { create(:reaction, name: 'Detour', creator: user, collections: [collection]) }
    let(:other) { create(:reaction, name: 'Other', creator: user, collections: [collection]) }
    let(:holders) do
      Array.new(4) { create(:reaction, name: 'Reaction', creator: user, collections: [copy_collection]) }
    end
    let!(:link) { link_to(original, solvent) }
    let!(:other_link) { link_to(other, old_sample(name: 'other', molecule: solvent.molecule)) }
    let!(:detour_link) { link_to(detour, old_sample(name: 'detour', molecule: solvent.molecule)) }

    before do
      move(detour_link, to: holders[0], at: moved_at + 1.hour)
      # the link passes through the detour after its material left, and through the other link's reaction
      move(link, to: detour, at: moved_at + 2.hours)
      move(other_link, to: original, at: moved_at + 4.hours)
      move(link, to: other, at: moved_at + 6.hours)
      move(other_link, to: holders[1], at: moved_at + 8.hours)
      move(link, to: holders[2], at: moved_at + 9.hours)
      # the detour's own link moves last, so it comes first and waits behind the two others
      move(detour_link, to: holders[3], at: moved_at + 10.hours)
      migration.up
    end

    it 'decides one link of the cycle first, so no reaction lists the material twice', :aggregate_failures do
      expect(link.reload.reaction_id).to eq(original.id)
      expect([original, detour, other].map { |reaction| links_of(reaction).count }).to eq([1, 1, 1])
      expect(detour_link.reload.reaction_id).to eq(holders[3].id)
      expect(other_link.reload.reaction_id).to eq(holders[1].id)
    end
  end

  { true => 'and can be returned', false => 'and its first reaction is deleted' }.each do |origin_live, description|
    context "when a material the original had at the move left and came back, #{description}" do # rubocop:disable RSpec/MultipleMemoizedHelpers
      let(:first) { create(:reaction, name: 'First', creator: user, collections: [collection]) }
      let(:second_copy) { create(:reaction, name: 'Reaction', creator: user, collections: [copy_collection]) }
      let!(:link) { link_to(original, solvent) }
      let!(:taken_link) { link_to(first, old_sample(name: 'taken', molecule: solvent.molecule)) }

      before do
        move(taken_link, to: original, at: moved_at - 1.hour)
        move(link, to: copy)
        move(taken_link, to: second_copy, at: moved_at + 1.hour)
        move(taken_link, to: original, at: moved_at + 2.hours)
        first.update_columns(deleted_at: Time.current) unless origin_live # rubocop:disable Rails/SkipsModelValidations
        migration.up
      end

      it 'still returns the link, as the original held both materials when it left', :aggregate_failures do
        expect(link.reload.reaction_id).to eq(original.id)
        expect(links_of(original).count).to eq(2)
      end
    end
  end

  context 'when the original reaction still links a deleted sample' do
    let(:sample) { old_sample(target_amount_value: 10) }
    let!(:link) { link_to(original, sample, klass: ReactionsStartingMaterialSample, reference: true, equivalent: 1) }

    before do
      gone = link_to(original, old_sample(target_amount_value: 5), klass: ReactionsReactantSample, equivalent: 2)
      move(link, to: copy)
      # deleted after the move: saving a sample of the reaction would fail on it in the app too
      gone.sample.update_columns(deleted_at: moved_at + 1.hour) # rubocop:disable Rails/SkipsModelValidations
      migration.up
    end

    it 'returns the link instead of failing on the deleted sample' do
      expect(link.reload.reaction_id).to eq(original.id)
    end
  end

  context 'when a catalyst was moved' do
    let(:sample) { old_sample(target_amount_value: 10) }
    let!(:link) { link_to(original, sample, klass: ReactionsStartingMaterialSample, gas_type: 'catalyst') }

    before do
      allow(migration).to receive(:recompute_gas).and_call_original
      move(link, to: copy)
      migration.up
    end

    it "recomputes the gas products of both reactions from their catalyst's amount", :aggregate_failures do
      expect(migration).to have_received(:recompute_gas).with(sample.id)
      expect(migration).to have_received(:recompute_gas).with(links_of(copy).first.sample_id)
    end
  end

  context 'when a copy of the copy took it on' do
    let(:third) { create(:reaction, name: 'Reaction', creator: user, collections: [copy_collection]) }
    let!(:link) { link_to(original, solvent, position: 2) }

    before do
      move(link, to: copy, amount: 3)
      as_request(user, moved_at + 1.minute) do
        copy.update!(updated_at: Time.current)
        link.update!(position: 1)
      end
      move(link, to: third, amount: 5, at: moved_at + 1.hour, name: 'renamed')
      migration.up
    end

    it 'returns the link to the first reaction, and gives each copy its values', :aggregate_failures do
      expect(link.reload).to have_attributes(reaction_id: original.id, position: 2)
      expect(links_of(copy).first).to have_attributes(position: 1)
      expect(links_of(copy).first.sample).to have_attributes(parent: solvent, target_amount_value: 3,
                                                             name: 'solvent')
      expect(links_of(third).first.sample).to have_attributes(parent: solvent, target_amount_value: 5)
      expect(solvent.reload.target_amount_value).to eq(10)
    end
  end

  context 'when a copy of the copy took it within seconds, without request ids' do
    let(:third) { create(:reaction, name: 'Reaction', creator: user, collections: [copy_collection]) }
    let!(:link) { link_to(original, solvent, position: 2) }

    before do
      travel_to(moved_at) { link.update!(reaction_id: copy.id, position: 1) }
      travel_to(moved_at + 2.seconds) { link.update!(reaction_id: third.id) }
      migration.up
    end

    it 'gives the first copy the values the link had there' do
      expect(link.reload).to have_attributes(reaction_id: original.id, position: 2)
      expect(links_of(copy).first).to have_attributes(position: 1)
    end
  end

  context 'when the copy was deleted with the moved link' do
    let!(:link) { link_to(original, solvent) }

    before do
      move(link, to: copy)
      copy.destroy
      migration.up
    end

    it 'revives the link in the original reaction' do
      expect(ReactionsSample.find_by(id: link.id)).to have_attributes(reaction_id: original.id, deleted_at: nil)
    end
  end

  context 'when the sample is deleted' do
    let!(:link) { link_to(original, solvent) }

    before do
      move(link, to: copy)
      copy.destroy
      solvent.destroy
      migration.up
    end

    it 'leaves the link soft-deleted where it is' do
      expect(ReactionsSample.with_deleted.find(link.id)).to have_attributes(reaction_id: copy.id)
      expect(ReactionsSample.find_by(id: link.id)).to be_nil
    end
  end

  context 'when a product was moved' do
    let(:product) { old_sample }
    let!(:link) { link_to(original, product, klass: ReactionsProductSample) }

    before do
      move(link, to: copy)
      migration.up
    end

    it 'gives the copy a new product, not a split of the original one' do
      new_product = links_of(copy).first.sample
      expect(new_product.parent).to be_nil
      expect(new_product.id).not_to eq(product.id)
    end
  end

  context 'when the original reaction is deleted' do
    let!(:link) { link_to(original, solvent) }

    before do
      move(link, to: copy)
      original.destroy
      migration.up
    end

    it 'leaves the link with the reaction that took it' do
      expect(link.reload.reaction_id).to eq(copy.id)
      expect(solvent.reload.target_amount_value).to eq(3)
    end
  end

  context 'when one link fails' do # rubocop:disable RSpec/MultipleMemoizedHelpers
    let(:other_solvent) { old_sample(name: 'other') }
    let!(:failing) { link_to(original, solvent) }
    let!(:link) { link_to(original, other_solvent, position: 1) }

    before do
      move(failing, to: copy)
      move(link, to: copy, at: moved_at + 1.minute)
      allow(migration).to receive(:give_takers_samples).and_wrap_original do |method, moved, *rest|
        raise ActiveRecord::RecordInvalid if moved['id'] == failing.id

        method.call(moved, *rest)
      end
      migration.up
    end

    it 'leaves that link unchanged and repairs the others' do
      expect(failing.reload.reaction_id).to eq(copy.id)
      expect(link.reload.reaction_id).to eq(original.id)
    end
  end

  context 'when the history changes the sample' do
    let!(:link) { link_to(original, solvent) }

    before do
      move(link, to: copy)
      link.update!(sample: create(:sample, creator: user, collections: [copy_collection]))
      migration.up
    end

    it 'leaves it unchanged' do
      expect(link.reload.reaction_id).to eq(copy.id)
    end
  end

  context "when the copy's save rewrote the original's equivalent before taking the link" do
    let(:sample) { old_sample }
    let!(:link) { link_to(original, sample, klass: ReactionsStartingMaterialSample, equivalent: 1) }

    before do
      # the sample's after_save recomputes the equivalents of the reaction still holding it
      as_request(user, moved_at) do
        copy.update!(updated_at: Time.current)
        sample.update!(target_amount_value: 3)
        link.update!(equivalent: 0.3)
        link.update!(reaction_id: copy.id)
      end
      migration.up
    end

    it 'returns the link with the equivalent it had before that save' do
      expect(link.reload).to have_attributes(reaction_id: original.id, equivalent: 1)
    end
  end

  context 'when the sample left the collections of the original reaction' do
    let!(:link) { link_to(original, solvent) }

    before do
      move(link, to: copy)
      CollectionsSample.find_by(sample: solvent, collection: collection).destroy
      migration.up
    end

    it 'puts it back into them' do
      expect(CollectionsSample.find_by(sample: solvent, collection: collection)).to be_present
    end

    it 'lists them in its element tag again' do
      expect(solvent.reload.tag.taggable_data['collection_labels']).to include('id' => collection.id)
    end
  end

  context 'when the link was never moved' do
    let!(:link) { ReactionsPurificationSolventSample.create!(reaction: original, sample: solvent, position: 0) }

    before do
      link.update!(position: 1)
      migration.up
    end

    it 'leaves it unchanged' do
      expect(link.reload).to have_attributes(reaction_id: original.id, position: 1)
      expect(Sample.where(ancestry: "/#{solvent.id}/")).to be_empty
    end
  end
end
