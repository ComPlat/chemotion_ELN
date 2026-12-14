# frozen_string_literal: true

require 'rails_helper'

# rubocop:disable RSpec/MultipleMemoizedHelpers
RSpec.describe Chemotion::SearchAPI do
  include_context 'api request authorization context'

  let(:collection) { create(:collection, user: user) }
  let(:sample_fields) do
    [
      { column: 'name', label: 'Sample name', type: 'text' },
      { column: 'short_label', label: 'Short Label', type: 'text' },
      { column: 'external_label', label: 'External Label', type: 'text' },
      { column: 'xref', opt: 'inventory_label', label: 'Inventory Label', type: 'text' },
      { column: 'xref', opt: 'cas', label: 'CAS', type: 'text' },
      { column: 'content', label: 'Private Note', type: 'text' },
      { column: 'name', label: 'Molecule name', type: 'text', table: 'molecule_names' },
    ]
  end
  let(:match) { 'ILIKE' }
  let(:value) { 'needle' }
  let(:advanced_params) do
    [{ link: '', match: match, table: 'samples', element_id: 0,
       field: { column: 'search_all', label: 'Search all', type: 'text', fields: sample_fields }, value: value }]
  end
  let(:params) do
    {
      collection_id: collection.id, per_page: 15,
      selection: { search_by_method: 'advanced', elementType: 'advanced', advanced_params: advanced_params }
    }
  end

  let!(:by_name) { create(:sample, name: 'A needle sample', creator: user, collections: [collection]) }
  let!(:by_external_label) do
    create(:sample, name: 'Other', external_label: 'EXT-needle', creator: user, collections: [collection])
  end
  let!(:by_inventory_label) do
    create(:sample, name: 'Other', xref: { 'inventory_label' => 'NEEDLE-1' }, creator: user,
                    collections: [collection])
  end
  let!(:by_private_note) { create(:sample, name: 'Other', creator: user, collections: [collection]) }
  let!(:by_molecule_name) { create(:sample, name: 'Other', creator: user, collections: [collection]) }
  let!(:no_match) { create(:sample, name: 'Hay', creator: user, collections: [collection]) }

  before do
    create(:private_note, noteable: by_private_note, user_id: user.id, content: 'a needle in a note')
    by_molecule_name.update!(
      molecule_name: create(:molecule_name, molecule: by_molecule_name.molecule, name: 'Needle molecule'),
    )
  end

  def search
    post '/api/v1/search/advanced', params: params, as: :json
    expect(response).to have_http_status(:created)
    parsed_json_response.dig('samples', 'ids')
  end

  it 'finds samples matching the value in any of the fields' do
    expect(search).to contain_exactly(
      by_name.id, by_external_label.id, by_inventory_label.id, by_private_note.id, by_molecule_name.id
    )
  end

  context 'with a negated match' do
    let(:match) { 'NOT ILIKE' }

    it 'finds the samples matching the value in none of the fields' do
      expect(search).to contain_exactly(no_match.id)
    end
  end

  context 'with an exact match' do
    let(:match) { '=' }
    let(:value) { 'NEEDLE-1' }

    it 'finds the samples with a field equal to the value' do
      expect(search).to contain_exactly(by_inventory_label.id)
    end
  end

  it 'combines with other search rows' do
    advanced_params << { link: 'AND', match: 'ILIKE', table: 'samples', element_id: 0,
                         field: { column: 'external_label', label: 'External Label' }, value: 'EXT' }
    expect(search).to contain_exactly(by_external_label.id)
  end

  it 'keeps matches without a private note when the other OR row searches notes' do
    advanced_params << { link: 'OR', match: 'ILIKE', table: 'samples', element_id: 0,
                         field: { column: 'content' }, value: 'needle' }
    sample_fields.replace([{ column: 'name' }, { column: 'external_label' }])
    expect(search).to contain_exactly(by_name.id, by_external_label.id, by_private_note.id)
  end

  it 'ignores fields that can not be matched with free text and unknown columns' do
    sample_fields.replace(
      [{ column: 'density' }, { column: 'not_a_column' }, { column: 'search_all' }, { column: 'external_label' }],
    )
    expect(search).to contain_exactly(by_external_label.id)
  end

  it 'reports an error when none of the fields can be searched' do
    sample_fields.replace([{ column: 'name; DROP TABLE samples' }, { column: 'density' }])
    post '/api/v1/search/advanced', params: params, as: :json
    expect(parsed_json_response.dig('samples', 'error')).to eq('Your search for search_all is not allowed')
    expect(parsed_json_response.dig('samples', 'ids')).to be_blank
  end

  context 'when the collection is shared at sample detail level 0' do
    let(:owner) { create(:person) }
    let(:collection) { create(:collection, user: owner) }

    before do
      create(:collection_share, collection: collection, shared_with: user, sample_detail_level: 0)
    end

    it 'only searches the fields allowed at that detail level' do
      expect(search).to contain_exactly(by_external_label.id)
    end
  end

  describe 'reactions' do
    let(:reaction_fields) do
      [
        { column: 'name', label: 'Name', type: 'text' },
        { column: 'status', label: 'Status', type: 'select' },
        { column: 'rxno', label: 'Type', type: 'rxnos' },
        { column: 'plain_text_description', label: 'Description', type: 'text' },
        { column: 'temperature', label: 'Temperature', type: 'system-defined' },
        { column: 'duration', label: 'Duration', type: 'system-defined' },
        { column: 'content', label: 'Private Note', type: 'text' },
      ]
    end
    let(:advanced_params) do
      [{ link: '', match: 'ILIKE', table: 'reactions', element_id: 0,
         field: { column: 'search_all', label: 'Search all', fields: reaction_fields }, value: 'needle' }]
    end
    let!(:by_reaction_name) { create(:reaction, name: 'Needle reaction', creator: user, collections: [collection]) }
    let!(:by_description) do
      create(:reaction, name: 'Other', plain_text_description: 'with a needle', creator: user,
                        collections: [collection])
    end

    before { create(:reaction, name: 'Hay', creator: user, collections: [collection]) }

    it 'finds reactions matching the value in any of the fields' do
      post '/api/v1/search/advanced', params: params, as: :json
      expect(response).to have_http_status(:created)
      expect(parsed_json_response.dig('reactions', 'ids')).to contain_exactly(by_reaction_name.id, by_description.id)
    end
  end
end
# rubocop:enable RSpec/MultipleMemoizedHelpers
