# frozen_string_literal: true

# rubocop:disable Rails/SkipsModelValidations -- callbacks overwrite short_label and svg files on create

require 'rails_helper'

RSpec.describe Usecases::ElementGraph::NodePresenter do
  subject(:presenter) { described_class.new(Usecases::ElementGraph::Access.new(user)) }

  let(:user) { create(:person) }
  let(:owner) { create(:person) }
  let(:own_collection) { create(:collection, user: user) }
  let(:foreign_collection) { create(:collection, user: owner) }

  def present(type, records, depths = {})
    presenter.present(type, Array(records).map(&:id), depths)
  end

  describe 'samples' do
    it 'prefers short_label for the label and builds the svg path' do
      sample = create(:sample, collections: [own_collection], name: 'Benzaldehyde')
      sample.update_columns(short_label: 'MS-1-A', sample_svg_file: 'abc.svg')
      node = present('sample', sample, "sample:#{sample.id}" => 2).first
      expect(node).to eq(
        id: "sample:#{sample.id}", type: 'sample', element_id: sample.id, depth: 2, label: 'MS-1-A',
        name: 'Benzaldehyde', short_label: 'MS-1-A', svg_path: '/images/samples/abc.svg', restricted: false
      )
    end

    it 'falls back to name and gives a nil svg_path for a blank file' do
      sample = create(:sample, collections: [own_collection], name: 'Only name')
      sample.update_columns(short_label: nil, sample_svg_file: '')
      node = present('sample', sample).first
      expect(node).to include(label: 'Only name', svg_path: nil)
    end

    it 'returns a restricted node below detail level 10' do
      sample = create(:sample, collections: [foreign_collection], name: 'Secret', sample_svg_file: 'x.svg')
      create(:collection_share, collection: foreign_collection, shared_with: user, sample_detail_level: 3)
      node = present('sample', sample, "sample:#{sample.id}" => 1).first
      expect(node).to eq(
        id: "sample:#{sample.id}", type: 'sample', element_id: sample.id, depth: 1, label: 'Sample (restricted)',
        name: nil, short_label: nil, svg_path: nil, restricted: true
      )
    end

    it 'leaves out unreadable samples' do
      sample = create(:sample, collections: [foreign_collection])
      expect(present('sample', sample)).to eq([])
    end

    it 'keeps the order of the ids' do
      samples = create_list(:sample, 3, collections: [own_collection])
      ids = samples.map(&:id).reverse
      expect(presenter.present('sample', ids, {}).pluck(:element_id)).to eq(ids)
    end
  end

  describe 'reactions' do
    it 'builds the reaction svg path and label' do
      reaction = create(:reaction, collections: [own_collection], name: 'Rx')
      reaction.update_columns(short_label: 'R-1', reaction_svg_file: 'r.svg')
      expect(present('reaction', reaction).first).to include(
        label: 'R-1', svg_path: '/images/reactions/r.svg', restricted: false,
      )
    end
  end

  describe 'research plans, screens and wellplates' do
    it 'uses the name for research plans and screens, without svg' do
      plan = create(:research_plan, collections: [own_collection], name: 'Plan A')
      screen = create(:screen, collections: [own_collection], name: 'Screen A')
      expect(present('research_plan', plan).first).to include(label: 'Plan A', svg_path: nil, short_label: nil)
      expect(present('screen', screen).first).to include(label: 'Screen A', svg_path: nil)
    end

    it 'restricts per class detail level' do
      plan = create(:research_plan, collections: [foreign_collection])
      create(:collection_share, collection: foreign_collection, shared_with: user, researchplan_detail_level: 0,
                                sample_detail_level: 10)
      expect(present('research_plan', plan).first).to include(label: 'Research plan (restricted)', restricted: true)
    end

    it 'uses short_label for wellplates' do
      wellplate = create(:wellplate, collections: [own_collection], name: 'WP', short_label: 'WP-1')
      expect(present('wellplate', wellplate).first).to include(label: 'WP-1', name: 'WP')
    end
  end

  describe 'generic elements' do
    let(:klass) { create(:element_klass, name: 'mof', label: 'MOF', icon_name: 'icon_mof') }

    it 'adds the klass fields' do
      element = create(:element, element_klass: klass, collections: [own_collection])
      element.update_columns(short_label: 'MOF-1')
      expect(present('element', element).first).to include(
        type: 'element', label: 'MOF-1', klass_name: 'mof', klass_label: 'MOF', icon_name: 'icon_mof',
        restricted: false
      )
    end

    it 'sends klass_name and icon_name for restricted nodes too' do
      element = create(:element, element_klass: klass, collections: [foreign_collection])
      create(:collection_share, collection: foreign_collection, shared_with: user, element_detail_level: 1)
      expect(present('element', element).first).to include(
        restricted: true, name: nil, short_label: nil, label: 'Element (restricted)', klass_name: 'mof',
        icon_name: 'icon_mof'
      )
    end
  end

  describe 'literature' do
    it 'is never restricted and carries doi and url' do
      literature = create(:literature, title: 'A title', doi: '10.1/x', url: 'http://x')
      node = present('literature', literature, "literature:#{literature.id}" => 1).first
      expect(node).to eq(
        id: "literature:#{literature.id}", type: 'literature', element_id: literature.id, depth: 1,
        label: 'A title', doi: '10.1/x', url: 'http://x', restricted: false
      )
    end

    it 'cuts long titles at 80 characters with an ellipsis' do
      literature = create(:literature, title: 'x' * 100)
      label = present('literature', literature).first[:label]
      expect(label.length).to eq(80)
      expect(label).to end_with('…')
    end
  end

  describe 'other element types' do
    it 'presents a vessel with its name' do
      vessel = create(:vessel, name: 'V1')
      CollectionsVessel.create!(collection: own_collection, vessel: vessel)
      expect(present('vessel', vessel).first).to include(type: 'vessel', name: 'V1', label: 'V1', restricted: false)
    end
  end

  it 'returns [] for no ids' do
    expect(presenter.present('sample', [], {})).to eq([])
  end
end
# rubocop:enable Rails/SkipsModelValidations
