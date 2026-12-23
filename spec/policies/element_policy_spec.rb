# frozen_string_literal: true

require 'rails_helper'

describe ElementPolicy do
  let(:user) { create(:user) }
  let(:other_user) { create(:user) }
  let(:owner) { user }
  let(:own_collection_of_user) { create(:collection, user: user, label: "Own collection of #{user.name}") }
  let(:own_collection_of_other_user) do
    create(:collection, user: other_user, label: "Own collection of #{other_user.name}")
  end
  let(:permission_level) { 0 }
  let(:shared_collection_of_other_user) do
    create(:collection, user: other_user, label: "Shared collection of #{other_user.name}").tap do |collection|
      create(:collection_share, collection: collection, shared_with: user, permission_level: permission_level)
    end
  end
  let(:screen) { create(:screen) }

  let(:element_policy) { described_class.new(user, screen) }

  context 'when the record has no collections' do
    let(:element_policy) { described_class.new(user, create(:vessel_template)) }

    %i[read? update? copy? share? destroy? read_dataset? read_structure?
       read_full_detail? import? pass_ownership?].each do |permission|
      it "denies #{permission} without raising" do
        expect(element_policy.public_send(permission)).to be false
      end
    end
  end

  describe '#read?' do
    context 'when the record is in an own collection' do
      before { own_collection_of_user.screens << screen }

      it 'returns true' do
        expect(element_policy.read?).to be true
      end
    end

    context 'when the record is in a collection shared to me' do
      before { shared_collection_of_other_user.screens << screen }

      it 'returns true' do
        expect(element_policy.read?).to be true
      end
    end

    context 'when the record is neither in a collection of mine or shared to me' do
      let(:owner) { other_user }

      before { own_collection_of_other_user.screens << screen }

      it 'returns false' do
        expect(element_policy.read?).to be false
      end
    end
  end

  describe '#update?' do
    context 'when the record is in an own collection' do
      before { own_collection_of_user.screens << screen }

      it 'returns true' do
        expect(element_policy.update?).to be true
      end
    end

    context 'when the record is in a collection shared to me with a permission level of 0' do
      let(:permission_level) { 0 }

      before { shared_collection_of_other_user.screens << screen }

      it 'returns false' do
        expect(element_policy.update?).to be false
      end
    end

    context 'when the record is in a collection shared to me with a permission level of 1 or higher' do
      let(:permission_level) { 1 }

      before { shared_collection_of_other_user.screens << screen }

      it 'returns true' do
        expect(element_policy.update?).to be true
      end
    end

    # Editing requires seeing the whole element: a sharee below the full detail level receives
    # the redaction placeholders and would otherwise overwrite the owner's data with them.
    context 'when shared with edit permission but a detail level below full' do
      let(:low_detail_shared_collection) do
        create(:collection, user: other_user, label: 'Low-detail share').tap do |collection|
          create(:collection_share, collection: collection, shared_with: user,
                                    permission_level: 1, screen_detail_level: 0)
        end
      end

      before { low_detail_shared_collection.screens << screen }

      it 'returns false' do
        expect(element_policy.update?).to be false
      end
    end

    context 'when the record is neither in a collection of mine or shared to me' do
      let(:owner) { other_user }

      before { own_collection_of_other_user.screens << screen }

      it 'returns false' do
        expect(element_policy.update?).to be false
      end
    end
  end

  describe '#copy?' do
    def share_screen_with(permission_level:, screen_detail_level:)
      create(:collection, user: other_user, label: 'Copy share').tap do |collection|
        create(:collection_share, collection: collection, shared_with: user,
                                  permission_level: permission_level, screen_detail_level: screen_detail_level)
        collection.screens << screen
      end
    end

    context 'when the record is in an own collection' do
      before { own_collection_of_user.screens << screen }

      it 'returns true' do
        expect(element_policy.copy?).to be true
      end
    end

    # Copying never writes to the original, so read access is enough at full detail.
    context 'when the record is in a collection shared to me read-only at full detail' do
      before { share_screen_with(permission_level: 0, screen_detail_level: 10) }

      it 'returns true without granting update' do
        expect([element_policy.copy?, element_policy.update?]).to eq([true, false])
      end
    end

    context 'when the record is in a collection shared to me with edit permission at full detail' do
      before { share_screen_with(permission_level: 1, screen_detail_level: 10) }

      it 'returns true' do
        expect(element_policy.copy?).to be true
      end
    end

    # Below full detail the client holds redaction placeholders, which a copy would persist.
    [[0, 1], [1, 1], [5, 9]].each do |permission_level, detail_level|
      context "when shared at permission level #{permission_level} and detail level #{detail_level}" do
        before { share_screen_with(permission_level: permission_level, screen_detail_level: detail_level) }

        it 'returns false' do
          expect(element_policy.copy?).to be false
        end
      end
    end

    context 'when full detail is granted only for another element type' do
      before do
        collection = share_screen_with(permission_level: 1, screen_detail_level: 0)
        levels = (Collection::DETAIL_LEVEL_KEYS - [:permission_level]).index_with { 0 }
        collection.collection_shares.first.update!(levels.merge(sample_detail_level: 10))
      end

      it 'returns false' do
        expect(element_policy.copy?).to be false
      end
    end

    # The detail view leaves out a deleted owner's shares and redacts everything, so the client
    # holds only placeholders.
    context 'when the record is shared at full detail by an owner who was deleted' do
      before do
        share_screen_with(permission_level: 1, screen_detail_level: 10)
        other_user.destroy
      end

      it 'returns false, matching the level the element is rendered with' do
        calculated = ElementDetailLevelCalculator.new(user: user, element: screen).detail_levels[Screen]
        expect([element_policy.copy?, calculated]).to eq([false, 0])
      end
    end

    context 'when the record is neither in a collection of mine or shared to me' do
      let(:owner) { other_user }

      before { own_collection_of_other_user.screens << screen }

      it 'returns false' do
        expect(element_policy.copy?).to be false
      end
    end
  end

  # A reaction copy rebuilds its materials from the payload, so the nested types' levels count too.
  describe '#copy? for a reaction' do
    let(:reaction) { create(:reaction) }
    let(:element_policy) { described_class.new(user, reaction) }

    def share_reaction(**levels)
      create(:collection, user: other_user, label: 'Reaction share').tap do |collection|
        create(:collection_share, collection: collection, shared_with: user, permission_level: 0, **levels)
        collection.reactions << reaction
      end
    end

    def add_starting_material
      create(:reactions_starting_material_sample, reaction: reaction, sample: create(:sample))
    end

    def add_sbmm_reactant(collection)
      stock = SequenceBasedMacromoleculeSample.create!(
        name: 'SBMM stock', short_label: 'SBMM-POL-1',
        sequence_based_macromolecule: create(:uniprot_sbmm), user: other_user
      )
      split = stock.create_sub_sequence_based_macromolecule_sample(other_user, [collection.id])
      ReactionsReactantSbmmSample.create!(reaction: reaction, sequence_based_macromolecule_sample: split, position: 0)
    end

    context 'when its samples are shared below full detail' do
      before do
        share_reaction(reaction_detail_level: 10, sample_detail_level: 0)
        add_starting_material
      end

      it 'returns false, though the reaction itself is at full detail' do
        expect([element_policy.read_full_detail?, element_policy.copy?]).to eq([true, false])
      end
    end

    context 'when it has no samples' do
      before { share_reaction(reaction_detail_level: 10, sample_detail_level: 0) }

      it 'returns true' do
        expect(element_policy.copy?).to be true
      end
    end

    context 'when its samples are at full detail through another share' do
      before do
        share_reaction(reaction_detail_level: 10, sample_detail_level: 0)
        share_reaction(reaction_detail_level: 0, sample_detail_level: 10)
        add_starting_material
      end

      it 'returns true, as the levels the reaction is rendered with are all full' do
        expect(element_policy.copy?).to be true
      end
    end

    # SBMM reactants are never redacted, so their detail level does not limit copying.
    context 'when its SBMM reactants are shared below full detail' do
      before do
        collection = share_reaction(reaction_detail_level: 10, sample_detail_level: 10,
                                    sequencebasedmacromoleculesample_detail_level: 0)
        add_sbmm_reactant(collection)
      end

      it 'returns true' do
        expect(element_policy.copy?).to be true
      end
    end

    context 'when it and its materials are at full detail' do
      before do
        collection = share_reaction
        add_starting_material
        add_sbmm_reactant(collection)
      end

      it 'returns true without granting update' do
        expect([element_policy.copy?, element_policy.update?]).to eq([true, false])
      end
    end

    context 'when it is in an own collection' do
      before do
        own_collection_of_user.reactions << reaction
        add_starting_material
      end

      it 'returns true' do
        expect(element_policy.copy?).to be true
      end
    end
  end

  describe '#share?' do
    context 'when the record is in an own collection' do
      before { own_collection_of_user.screens << screen }

      it 'returns true' do
        expect(element_policy.share?).to be true
      end
    end

    context 'when the record is in a collection shared to me with a permission level below 2' do
      let(:permission_level) { 1 }

      before { shared_collection_of_other_user.screens << screen }

      it 'returns false' do
        expect(element_policy.share?).to be false
      end
    end

    context 'when the record is in a collection shared to me with a permission level of 2 or higher' do
      let(:permission_level) { 2 }

      before { shared_collection_of_other_user.screens << screen }

      it 'returns true' do
        expect(element_policy.share?).to be true
      end
    end

    context 'when the record is neither in a collection of mine or shared to me' do
      let(:owner) { other_user }

      before { own_collection_of_other_user.screens << screen }

      it 'returns false' do
        expect(element_policy.share?).to be false
      end
    end
  end

  describe '#destroy?' do
    context 'when the record is in an own collection' do
      before { own_collection_of_user.screens << screen }

      it 'returns true' do
        expect(element_policy.destroy?).to be true
      end
    end

    # Destroying an element record is owner-only. A sharee at :remove_elements may unlink it from the
    # shared collection (Usecases::Collections::RemoveElements), but never destroy it.
    CollectionShare::PERMISSION_LEVELS.each_value do |level|
      context "when the record is in a collection shared to me with a permission level of #{level}" do
        let(:permission_level) { level }

        before { shared_collection_of_other_user.screens << screen }

        it 'returns false' do
          expect(element_policy.destroy?).to be false
        end
      end
    end

    context 'when the record is neither in a collection of mine or shared to me' do
      let(:owner) { other_user }

      before { own_collection_of_other_user.screens << screen }

      it 'returns false' do
        expect(element_policy.destroy?).to be false
      end
    end
  end

  describe '#import?' do
    context 'when the record is in an own collection' do
      before { own_collection_of_user.screens << screen }

      it 'returns true' do
        expect(element_policy.import?).to be true
      end
    end

    context 'when the record is in a collection shared to me below :add_elements' do
      let(:permission_level) { CollectionShare.permission_level(:edit_elements) }

      before { shared_collection_of_other_user.screens << screen }

      it 'returns false' do
        expect(element_policy.import?).to be false
      end
    end

    context 'when the record is in a collection shared to me at :add_elements or higher' do
      let(:permission_level) { CollectionShare.permission_level(:add_elements) }

      before { shared_collection_of_other_user.screens << screen }

      it 'returns true' do
        expect(element_policy.import?).to be true
      end
    end

    context 'when the record is neither in a collection of mine or shared to me' do
      let(:owner) { other_user }

      before { own_collection_of_other_user.screens << screen }

      it 'returns false' do
        expect(element_policy.import?).to be false
      end
    end
  end

  describe '#read_structure?' do
    let(:sample) { create(:sample) }
    let(:element_policy) { described_class.new(user, sample) }

    context 'when the record is in an own collection' do
      before { own_collection_of_user.samples << sample }

      it 'returns true' do
        expect(element_policy.read_structure?).to be true
      end
    end

    context 'when the record is in a collection shared to me with a sample detail level of 0' do
      let(:shared_collection_of_other_user) do
        create(:collection, user: other_user, label: "Shared collection of #{other_user.name}").tap do |collection|
          create(:collection_share, collection: collection, shared_with: user, sample_detail_level: 0)
        end
      end

      before { shared_collection_of_other_user.samples << sample }

      it 'returns false' do
        expect(element_policy.read_structure?).to be false
      end
    end

    context 'when the record is in a collection shared to me with a sample detail level of 1 or higher' do
      let(:shared_collection_of_other_user) do
        create(:collection, user: other_user, label: "Shared collection of #{other_user.name}").tap do |collection|
          create(:collection_share, collection: collection, shared_with: user, sample_detail_level: 1)
        end
      end

      before { shared_collection_of_other_user.samples << sample }

      it 'returns true' do
        expect(element_policy.read_structure?).to be true
      end
    end

    context 'when the record is neither in a collection of mine or shared to me' do
      let(:owner) { other_user }

      before { own_collection_of_other_user.samples << sample }

      it 'returns false' do
        expect(element_policy.read_structure?).to be false
      end
    end
  end

  describe '#read_full_detail?' do
    let(:reaction) { create(:reaction) }
    let(:element_policy) { described_class.new(user, reaction) }

    context 'when the record is in an own collection' do
      before { own_collection_of_user.reactions << reaction }

      it 'returns true' do
        expect(element_policy.read_full_detail?).to be true
      end
    end

    context 'when the record is in a collection shared to me below full detail' do
      let(:shared_collection_of_other_user) do
        create(:collection, user: other_user, label: "Shared collection of #{other_user.name}").tap do |collection|
          create(:collection_share, collection: collection, shared_with: user, reaction_detail_level: 9)
        end
      end

      before { shared_collection_of_other_user.reactions << reaction }

      it 'returns false' do
        expect(element_policy.read_full_detail?).to be false
      end
    end

    context 'when the record is in a collection shared to me with full detail' do
      let(:shared_collection_of_other_user) do
        create(:collection, user: other_user, label: "Shared collection of #{other_user.name}").tap do |collection|
          create(:collection_share, collection: collection, shared_with: user,
                                    reaction_detail_level: Collection::OWNER_LEVEL)
        end
      end

      before { shared_collection_of_other_user.reactions << reaction }

      it 'returns true' do
        expect(element_policy.read_full_detail?).to be true
      end
    end

    context 'when the record is neither in a collection of mine or shared to me' do
      let(:owner) { other_user }

      before { own_collection_of_other_user.reactions << reaction }

      it 'returns false' do
        expect(element_policy.read_full_detail?).to be false
      end
    end
  end

  describe '#pass_ownership?' do
    context 'when the record is in an own collection' do
      before { own_collection_of_user.screens << screen }

      it 'returns true' do
        expect(element_policy.pass_ownership?).to be true
      end
    end

    context 'when the record is in a collection shared to me below :pass_ownership' do
      let(:permission_level) { CollectionShare.permission_level(:manage_shares) }

      before { shared_collection_of_other_user.screens << screen }

      it 'returns false' do
        expect(element_policy.pass_ownership?).to be false
      end
    end

    context 'when the record is in a collection shared to me at :pass_ownership' do
      let(:permission_level) { CollectionShare.permission_level(:pass_ownership) }

      before { shared_collection_of_other_user.screens << screen }

      it 'returns true' do
        expect(element_policy.pass_ownership?).to be true
      end
    end

    context 'when the record is neither in a collection of mine or shared to me' do
      let(:owner) { other_user }

      before { own_collection_of_other_user.screens << screen }

      it 'returns false' do
        expect(element_policy.pass_ownership?).to be false
      end
    end
  end

  # Regression: the detail-level column was derived from the record class, and there is no
  # sequencebasedmacromolecule_detail_level column, so any detail-level check on an SBMM raised
  # PG::UndefinedColumn. An SBMM is collected through its samples and uses their detail level.
  describe 'with a SequenceBasedMacromolecule' do
    let(:sbmm) { create(:uniprot_sbmm) }
    let(:element_policy) { described_class.new(user, sbmm) }
    let(:permission_level) { CollectionShare.permission_level(:edit_elements) }

    context 'when its sample is in a collection shared to me with edit permission and full detail' do
      before do
        create(:sequence_based_macromolecule_sample, sequence_based_macromolecule: sbmm, user: other_user,
                                                     collections: [shared_collection_of_other_user])
      end

      it 'allows update and read_dataset' do
        expect(element_policy.update?).to be true
        expect(element_policy.read_dataset?).to be true
      end
    end

    context 'when its sample is in a collection shared to me below full detail' do
      before do
        shared_collection_of_other_user.collection_shares.update_all( # rubocop:disable Rails/SkipsModelValidations
          sequencebasedmacromoleculesample_detail_level: 2,
        )
        create(:sequence_based_macromolecule_sample, sequence_based_macromolecule: sbmm, user: other_user,
                                                     collections: [shared_collection_of_other_user])
      end

      it 'denies update and read_dataset' do
        expect(element_policy.update?).to be false
        expect(element_policy.read_dataset?).to be false
      end
    end

    context 'when it is not shared with me at all' do
      before do
        create(:sequence_based_macromolecule_sample, sequence_based_macromolecule: sbmm, user: other_user,
                                                     collections: [own_collection_of_other_user])
      end

      it 'denies update and read_dataset without raising' do
        expect(element_policy.update?).to be false
        expect(element_policy.read_dataset?).to be false
      end
    end
  end

  # collection_shares has no vessel_detail_level column; a vessel is shared at full detail.
  describe 'with a Vessel' do
    let(:vessel) { create(:vessel, creator: other_user) }
    let(:element_policy) { described_class.new(user, vessel) }

    context 'when it is in a collection shared to me with edit permission' do
      let(:permission_level) { CollectionShare.permission_level(:edit_elements) }

      before { vessel.collections << shared_collection_of_other_user }

      it 'allows update and read_dataset' do
        expect(element_policy.update?).to be true
        expect(element_policy.read_dataset?).to be true
      end
    end

    context 'when it is in a collection shared to me read-only' do
      let(:permission_level) { CollectionShare.permission_level(:read_elements) }

      before { vessel.collections << shared_collection_of_other_user }

      it 'allows read and read_dataset but denies update' do
        expect(element_policy.read?).to be true
        expect(element_policy.read_dataset?).to be true
        expect(element_policy.update?).to be false
      end
    end

    context 'when it is not shared with me at all' do
      before { vessel.collections << own_collection_of_other_user }

      it 'denies read, update and read_dataset without raising' do
        expect(element_policy.read?).to be false
        expect(element_policy.update?).to be false
        expect(element_policy.read_dataset?).to be false
      end
    end
  end
end
