# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Chemotion::SearchAPI do
  include_context 'api request authorization context'

  let(:collection) { create(:collection, user: user) }
  let(:other_collection) { create(:collection, user: user) }
  let(:sample) { create(:sample, name: 'Local sample', creator: user, collections: [collection]) }
  let(:molecule_name) { create(:molecule_name, molecule: sample.molecule, name: 'Zebrafish reagent') }
  let(:other_sample) do
    create(:sample, name: 'Other sample', creator: user, molecule: sample.molecule, collections: [other_collection])
  end
  let(:search_term) { 'ebraFish' }
  let(:selection) { { search_by_method: 'substring', name: search_term } }
  let(:params) { { collection_id: collection.id, selection: selection, per_page: 15 } }

  before do
    sample.update!(molecule_name: molecule_name)
    other_sample.update!(molecule_name: molecule_name)
  end

  def search(path)
    post "/api/v1/search/#{path}", params: params, as: :json
    expect(response).to have_http_status(:created)
    parsed_json_response.dig('samples', 'ids')
  end

  describe 'quick search' do
    it 'finds selected molecule names in the current collection in all-elements search' do
      expect(search('all')).to contain_exactly(sample.id)
    end

    it 'finds selected molecule names in sample search' do
      expect(search('samples')).to contain_exactly(sample.id)
    end

    it 'finds a two-character interior fragment in both quick searches' do
      molecule_name.update!(name: 'ReaQZent')
      selection[:name] = 'qz'
      expect(search('all')).to eq([sample.id])
      expect(search('samples')).to eq([sample.id])
    end

    it 'keeps indexed matches in relevance order ahead of molecule-name-only matches' do
      selection[:name] = 'Zebrafish'
      partial = create(:sample, name: 'Zebrafishlike', creator: user, collections: [collection])
      exact = create(:sample, name: 'Zebrafish', creator: user, collections: [collection])

      expect(search('all')).to eq([exact.id, partial.id, sample.id])
    end

    it 'uses the current name without rebuilding the search index' do
      molecule_name.update!(name: 'Renamed reagent')
      expect(search('all')).to be_empty

      molecule_name.update!(name: 'Zebrafish renamed')
      expect(search('all')).to contain_exactly(sample.id)
    end

    it 'does not duplicate a sample that also matches its indexed text' do
      sample.update!(name: 'Zebrafish sample')
      expect(search('all')).to contain_exactly(sample.id)
      expect(search('samples')).to contain_exactly(sample.id)
    end

    it 'does not match a deleted selected name' do
      molecule_name.destroy!
      expect(search('all')).to be_empty
      expect(search('samples')).to be_empty
    end

    it 'does not match names that are not selected on a sample' do
      sample.update!(molecule_name: nil)
      expect(search('all')).to be_empty
      expect(search('samples')).to be_empty
    end

    it 'treats SQL wildcard characters as literal text in both quick searches' do
      selection[:name] = '%'
      expect(search('all')).to be_empty
      expect(search('samples')).to be_empty
    end

    it 'returns related reactions in the searched collection' do
      reaction = create(:reaction, creator: user, samples: [sample], collections: [collection])
      search('all')
      expect(parsed_json_response.dig('reactions', 'ids')).to include(reaction.id)
    end

    context 'when a suggested molecule name is selected' do
      let(:selection) { { search_by_method: 'molecule_name', name: 'Zebrafish reagent' } }

      it 'returns matching samples' do
        expect(search('all')).to contain_exactly(sample.id)
      end
    end
  end

  describe 'advanced search' do
    let(:selection) do
      {
        search_by_method: 'advanced', elementType: 'advanced',
        advanced_params: [
          { link: '', match: 'ILIKE', table: 'samples',
            field: { column: 'name', table: 'molecule_names' }, value: search_term },
        ]
      }
    end

    it 'finds the selected molecule name in the current collection' do
      expect(search('advanced')).to contain_exactly(sample.id)
    end

    it 'supports OR with other fields when a sample has no selected molecule name' do
      sample.update!(molecule_name: nil)
      selection[:advanced_params] << {
        link: 'OR', match: 'ILIKE', table: 'samples',
        field: { column: 'name', table: 'samples' }, value: 'Local sample'
      }
      expect(search('advanced')).to contain_exactly(sample.id)
    end

    it 'does not match deleted molecule names' do
      molecule_name.destroy!
      expect(search('advanced')).to be_empty
    end

    it 'supports multiple conditions on molecule names' do
      selection[:advanced_params] << {
        link: 'AND', match: 'ILIKE', table: 'samples',
        field: { column: 'name', table: 'molecule_names' }, value: 'reagent'
      }
      expect(search('advanced')).to contain_exactly(sample.id)
    end
  end

  context 'when the collection is shared at sample detail level 0' do
    let(:owner) { create(:person) }
    let(:collection) { create(:collection, user: owner) }

    before do
      create(:collection_share, collection: collection, shared_with: user, sample_detail_level: 0)
    end

    it 'does not expose molecule names through quick search' do
      expect(search('all')).to be_empty
      expect(search('samples')).to be_empty
    end

    it 'does not expose molecule names through advanced search' do
      selection.replace(
        search_by_method: 'advanced', elementType: 'advanced',
        advanced_params: [
          { link: '', match: 'ILIKE', table: 'samples',
            field: { column: 'name', table: 'molecule_names' }, value: search_term },
        ]
      )
      expect(search('advanced')).to be_empty
    end
  end
end
