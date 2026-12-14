# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Usecases::ElementGraph::Access do
  subject(:access) { described_class.new(user) }

  let(:user) { create(:person) }
  let(:owner) { create(:person) }
  let(:own_collection) { create(:collection, user: user) }
  let(:foreign_collection) { create(:collection, user: owner) }

  def share(collection, with, **levels)
    create(:collection_share, collection: collection, shared_with: with, **levels)
  end

  describe '#detail_levels' do
    it 'returns 10 for an element in an own collection' do
      sample = create(:sample, collections: [own_collection])
      expect(access.detail_levels('sample', [sample.id])).to eq(sample.id => 10)
    end

    it 'returns the shared level and keeps level 0 elements readable' do
      sample = create(:sample, collections: [foreign_collection])
      share(foreign_collection, user, sample_detail_level: 0)
      expect(access.detail_levels('sample', [sample.id])).to eq(sample.id => 0)
      expect(access.readable?('sample', sample.id)).to be true
      expect(access.full_detail?('sample', sample.id)).to be false
    end

    it 'omits elements in no accessible collection' do
      sample = create(:sample, collections: [foreign_collection])
      expect(access.detail_levels('sample', [sample.id])).to eq({})
      expect(access.readable?('sample', sample.id)).to be false
    end

    it 'uses the maximum over several shared collections' do
      other = create(:collection, user: owner)
      sample = create(:sample, collections: [foreign_collection, other])
      share(foreign_collection, user, sample_detail_level: 1)
      share(other, user, sample_detail_level: 3)
      expect(access.detail_levels('sample', [sample.id])).to eq(sample.id => 3)
    end

    it 'prefers own collections over lower shares' do
      sample = create(:sample, collections: [foreign_collection, own_collection])
      share(foreign_collection, user, sample_detail_level: 0)
      expect(access.detail_levels('sample', [sample.id])).to eq(sample.id => 10)
    end

    it 'counts a group share' do
      group = create(:group)
      group.users << user
      sample = create(:sample, collections: [foreign_collection])
      share(foreign_collection, group, sample_detail_level: 3)
      expect(described_class.new(user.reload).detail_levels('sample', [sample.id])).to eq(sample.id => 3)
    end

    it 'does not use the level of another element class' do
      reaction = create(:reaction, collections: [foreign_collection])
      share(foreign_collection, user, sample_detail_level: 10, reaction_detail_level: 1)
      expect(access.detail_levels('reaction', [reaction.id])).to eq(reaction.id => 1)
    end

    it 'maps the column of research plans, screens and wellplates' do
      plan = create(:research_plan, collections: [foreign_collection])
      screen = create(:screen, collections: [foreign_collection])
      wellplate = create(:wellplate, collections: [foreign_collection])
      share(foreign_collection, user, researchplan_detail_level: 1, screen_detail_level: 2, wellplate_detail_level: 3)
      expect(access.detail_levels('research_plan', [plan.id])).to eq(plan.id => 1)
      expect(access.detail_levels('screen', [screen.id])).to eq(screen.id => 2)
      expect(access.detail_levels('wellplate', [wellplate.id])).to eq(wellplate.id => 3)
    end

    it 'handles generic elements with element_detail_level' do
      element = create(:element, collections: [foreign_collection])
      share(foreign_collection, user, element_detail_level: 2)
      expect(access.detail_levels('element', [element.id])).to eq(element.id => 2)
    end

    it 'treats vessels (no detail level column) in a shared collection as full detail' do
      vessel = create(:vessel)
      CollectionsVessel.create!(collection: foreign_collection, vessel: vessel)
      share(foreign_collection, user, sample_detail_level: 0)
      expect(access.detail_levels('vessel', [vessel.id])).to eq(vessel.id => 10)
    end

    it 'ignores soft-deleted elements' do
      sample = create(:sample, collections: [own_collection])
      sample.destroy
      expect(access.detail_levels('sample', [sample.id])).to eq({})
    end

    it 'returns an empty hash for no ids' do
      expect(access.detail_levels('sample', [])).to eq({})
    end

    it 'raises for an unknown type' do
      own_collection
      expect { access.detail_levels('nope', [1]) }.to raise_error(KeyError)
    end

    it 'runs at most 3 queries per call once the collection ids are memoized' do
      samples = create_list(:sample, 3, collections: [foreign_collection])
      share(foreign_collection, user, sample_detail_level: 2)
      access.accessible_collection_ids
      access.own_collection_ids
      count = 0
      counter = lambda { |*, payload|
        count += 1 unless %w[SCHEMA TRANSACTION].include?(payload[:name]) || payload[:cached]
      }
      ActiveSupport::Notifications.subscribed(counter, 'sql.active_record') do
        access.detail_levels('sample', samples.map(&:id))
      end
      expect(count).to be <= 3
    end
  end

  describe '#accessible_collection_ids' do
    it 'is public and lists own and shared collections only' do
      own_collection
      share(foreign_collection, user)
      unrelated = create(:collection, user: owner)
      expect(access.accessible_collection_ids).to include(own_collection.id, foreign_collection.id)
      expect(access.accessible_collection_ids).not_to include(unrelated.id)
    end
  end
end
