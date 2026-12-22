# frozen_string_literal: true

# rubocop:disable RSpec/NestedGroups

require 'rails_helper'

describe Chemotion::CellLineAPI do
  include_context 'api request authorization context'

  describe 'GET /api/v1/cell_lines/' do
    let(:collection) { create(:collection, user: user) }
    let(:material) { create(:cellline_material) }
    let!(:cell_line) { create(:cellline_sample, collections: [collection], cellline_material: material) }
    let!(:cell_line2) do
      create(:cellline_sample,
             collections: [collection],
             cellline_material: material,
             created_at: DateTime.parse('2000-01-01'),
             updated_at: DateTime.parse('2010-01-01'))
    end

    let(:params) { { collection_id: collection.id } }

    context 'when collection is accessable and got 2 cell lines' do
      context 'when fetching by id without restrictions' do
        before do
          get '/api/v1/cell_lines/', params: params
        end

        it 'returns correct response code' do
          expect(response).to have_http_status :ok
        end

        it 'returns two cell lines' do
          expect(parsed_json_response['cell_lines'].count).to be 2
        end
      end

      context 'when fetching by id with created at restriction (from_date)' do
        let(:params) do
          { collection_id: collection.id,
            from_date: DateTime.parse('2022-01-01').to_i,
            filter_created_at: true }
        end

        before do
          get '/api/v1/cell_lines/', params: params
        end

        it 'returns correct response code' do
          expect(response).to have_http_status :ok
        end

        it 'returns one cell line' do
          expect(parsed_json_response['cell_lines'].count).to be 1
          expect(parsed_json_response['cell_lines'].first['id']).to be cell_line.id
        end
      end

      context 'when fetching by id with created at restriction (to_date)' do
        let(:params) do
          { collection_id: collection.id,
            to_date: DateTime.parse('2022-01-01').to_i,
            filter_created_at: true }
        end

        before do
          get '/api/v1/cell_lines/', params: params
        end

        it 'returns correct response code' do
          expect(response).to have_http_status :ok
        end

        it 'returns one cell line' do
          expect(parsed_json_response['cell_lines'].count).to be 1
          expect(parsed_json_response['cell_lines'].first['id']).to be cell_line2.id
        end
      end

      context 'when fetching by id with updated_at restriction (from_date)' do
        let(:params) do
          { collection_id: collection.id,
            from_date: DateTime.parse('2011-01-01').to_i,
            filter_created_at: false }
        end

        before do
          get '/api/v1/cell_lines/', params: params
        end

        it 'returns correct response code' do
          expect(response).to have_http_status :ok
        end

        it 'returns one cell line' do
          expect(parsed_json_response['cell_lines'].count).to be 1
          expect(parsed_json_response['cell_lines'].first['id']).to be cell_line.id
        end
      end

      context 'when fetching by id with updated_at restriction (to_date)' do
        let(:params) do
          { collection_id: collection.id,
            to_date: DateTime.parse('2009-01-01').to_i,
            filter_created_at: false }
        end

        before do
          get '/api/v1/cell_lines/', params: params
        end

        it 'returns correct response code' do
          expect(response).to have_http_status :ok
        end

        it 'returns no cell line' do
          expect(parsed_json_response['cell_lines'].count).to be 0
        end
      end
    end

    context 'when no collection_id is given (All)' do
      it 'returns the cell lines from the collections owned by the user' do
        get '/api/v1/cell_lines/'

        expect(response).to have_http_status :ok
        expect(parsed_json_response['cell_lines'].pluck('id')).to contain_exactly(cell_line.id, cell_line2.id)
      end
    end

    context 'when collection_id does not resolve (nonexistent or inaccessible)' do
      let(:params) { { collection_id: collection.id + 1_000_000 } }

      it 'returns an empty list rather than an error' do
        get '/api/v1/cell_lines/', params: params

        expect(response).to have_http_status :ok
        expect(parsed_json_response['cell_lines']).to eq([])
      end
    end

    context 'when collection_id points to a collection shared with the user' do
      let(:other_user) { create(:person) }
      let(:shared_collection) do
        create(:collection, user: other_user).tap do |c|
          create(:collection_share, collection: c, shared_with: user,
                                    permission_level: CollectionShare.permission_level(:read_elements))
        end
      end
      let!(:shared_cell_line) do
        create(:cellline_sample, collections: [shared_collection], cellline_material: material)
      end

      it 'returns the cell lines from the shared collection' do
        get '/api/v1/cell_lines/', params: { collection_id: shared_collection.id }

        expect(response).to have_http_status :ok
        expect(parsed_json_response['cell_lines'].pluck('id')).to include(shared_cell_line.id)
      end
    end
  end

  describe 'GET /api/v1/cell_lines/{:id}' do
    let(:collection) { create(:collection, user: user) }
    let(:cell_line) { create(:cellline_sample, collections: [collection]) }

    context 'when cell line exists' do
      before do
        get "/api/v1/cell_lines/#{cell_line.id}"
      end

      it 'returns correct http status 200' do
        expect(response).to have_http_status :ok
      end

      it 'returns correct cell line' do
        expect(parsed_json_response['amount']).to be 999
        expect(parsed_json_response['passage']).to be 10
      end

      it 'offers copying it' do
        expect(parsed_json_response['can_copy']).to be true
      end
    end

    context 'when the cell line is shared with the user' do
      let(:owner) { create(:person) }
      let(:detail_level) { 10 }
      let(:cell_line) do
        shared = create(:collection, user: owner).tap do |c|
          create(:collection_share, collection: c, shared_with: user,
                                    permission_level: CollectionShare.permission_level(:read_elements),
                                    celllinesample_detail_level: detail_level)
        end
        create(:cellline_sample, collections: [shared])
      end

      before { get "/api/v1/cell_lines/#{cell_line.id}" }

      it 'offers copying it read-only at full detail' do
        expect(parsed_json_response['can_copy']).to be true
      end

      context 'when shared below full detail' do
        let(:detail_level) { 9 }

        it 'does not offer copying it' do
          expect(parsed_json_response['can_copy']).to be false
        end
      end
    end

    context 'when cell does not line exist' do
      before do
        get '/api/v1/cell_lines/-1'
      end

      it 'returns correct http status 404' do
        expect(response).to have_http_status :not_found
      end
    end
  end

  describe 'POST /api/v1/cell_lines/' do
    context 'with correct parameter' do
      let(:collection) { Collection.first }
      let(:params) do
        {
          organism: 'something',
          tissue: 'another',
          amount: 100,
          passage: 200,
          disease: 'disease',
          material_names: '[sd]',
          biosafety_level: 'S1',
          source: 'IPB',
          unit: 'g',
          collection_id: collection.id,
          container: {},
        }
      end

      before do
        post '/api/v1/cell_lines/', params: params, as: :json
      end

      it 'returns correct status code 201' do
        expect(response).to have_http_status :created
      end

      it 'returns correct representation of saved cell line sample' do # rubocop:disable RSpec/MultipleExpectations
        expect(parsed_json_response['amount']).to be 100
        expect(parsed_json_response['passage']).to be 200
        expect(parsed_json_response['contamination']).to be_nil
        expect(parsed_json_response['source']).to be_nil
        expect(parsed_json_response['growth_medium']).to be_nil
        expect(parsed_json_response['name']).to be_nil
        expect(parsed_json_response['description']).to be_nil
        expect(parsed_json_response['unit']).to eq 'g'
        expect(parsed_json_response['cellline_material']['name']).to eq '[sd]'
        expect(parsed_json_response['cellline_material']['cell_type']).to be_nil
        expect(parsed_json_response['cellline_material']['organism']).to eq 'something'
        expect(parsed_json_response['cellline_material']['tissue']).to eq 'another'
        expect(parsed_json_response['cellline_material']['disease']).to eq 'disease'
        expect(parsed_json_response['cellline_material']['biosafety_level']).to eq 'S1'
      end
    end

    context 'with incorrect parameter' do
      let(:collection) { Collection.first }
      let(:params) do
        {
          passage: 200,
          disease: 'disease',
          material_names: '[sd]',
          biosafety_level: 'S1',
          collection_id: collection.id,
        }
      end

      before do
        post '/api/v1/cell_lines/', params: params, as: :json
      end

      it 'returns error status code 400' do
        expect(response).to have_http_status :bad_request
      end
    end

    context 'when collection_id points to a read-only shared collection' do
      let(:other_user) { create(:person) }
      let(:read_only_collection) do
        create(:collection, user: other_user).tap do |c|
          create(:collection_share, collection: c, shared_with: user,
                                    permission_level: CollectionShare::PERMISSION_LEVELS[:read_elements])
        end
      end
      let(:params) do
        {
          organism: 'something',
          tissue: 'another',
          amount: 100,
          passage: 200,
          disease: 'disease',
          material_names: 'forbidden_cell_line',
          biosafety_level: 'S1',
          source: 'IPB',
          unit: 'g',
          collection_id: read_only_collection.id,
          container: {},
        }
      end

      before { post '/api/v1/cell_lines/', params: params, as: :json }

      it 'returns 403 forbidden' do
        expect(response).to have_http_status :forbidden
      end

      it 'does not create the cell line' do
        expect(CelllineSample.count).to eq 0
      end
    end

    context 'when collection_id points to a writable shared collection' do
      let(:other_user) { create(:person) }
      let(:writable_collection) do
        create(:collection, user: other_user).tap do |c|
          create(:collection_share, collection: c, shared_with: user,
                                    permission_level: CollectionShare::PERMISSION_LEVELS[:add_elements])
        end
      end
      let(:params) do
        {
          organism: 'something',
          tissue: 'another',
          amount: 100,
          passage: 200,
          disease: 'disease',
          material_names: 'shared_cell_line',
          biosafety_level: 'S1',
          source: 'IPB',
          unit: 'g',
          collection_id: writable_collection.id,
          container: {},
        }
      end

      before { post '/api/v1/cell_lines/', params: params, as: :json }

      it 'returns 201 created' do
        expect(response).to have_http_status :created
      end

      it 'creates the cell line in the shared collection' do
        cell_line = CelllineSample.first
        expect(cell_line).not_to be_nil
        expect(cell_line.collections).to include(writable_collection)
      end
    end
  end

  describe 'GET /api/v1/cell_lines/material' do
    context 'when material does not exist' do
      before do
        get '/api/v1/cell_lines/material/-1'
      end

      it 'returns correct response code' do
        expect(response).to have_http_status :not_found
      end
    end

    context 'when material exists' do
      let(:material) { create(:cellline_material) }

      before do
        get "/api/v1/cell_lines/material/#{material.id}"
      end

      it 'returns correct response code' do
        expect(response).to have_http_status :ok
      end

      it 'returns correct material' do
        expect(parsed_json_response['id']).to be material.id
      end
    end
  end

  describe 'POST /api/v1/cell_lines/copy' do
    let(:collection) { create(:collection, user: user, label: 'other collection') }
    let!(:cell_line) { create(:cellline_sample, collections: [collection]) }
    let(:container_param) do
      { 'name' => 'new',
        'children' =>
[{ 'name' => 'new',
   'children' => [],
   'attachments' => [],
   'is_deleted' => false,
   'description' => '',
   'extended_metadata' => { 'report' => true },
   'container_type' => 'analyses',
   'id' => '656936a0-0627-11ef-b812-d3c35856aafa',
   'is_new' => true,
   '_checksum' => '6901ba2b29f8464ede2dce839d1dfba710dbbfa6d2c4ad80f6bd3a933e792028' }],
        'attachments' => [],
        'is_deleted' => false,
        'description' => '',
        'extended_metadata' => { 'report' => true },
        'container_type' => 'root',
        'id' => '65690f90-0627-11ef-b812-d3c35856aafa',
        'is_new' => true,
        '_checksum' => '7a0f02ddb8c73d674640466b84ce50e53465a7d91265aa0e8ece271f099d04f5' }
    end
    let(:params) do
      {
        id: cell_line.id,
        collection_id: collection.id,
        container: container_param,
      }
    end

    before do
      post '/api/v1/cell_lines/copy', params: params
    end

    context 'when the cell line does not exist' do
      let(:params) { { id: '-1', collection_id: collection.id, container: container_param } }

      it 'returns 403 forbidden' do
        expect(response).to have_http_status :forbidden
      end
    end

    context 'when the cell line is in a collection shared read-only at full detail' do
      let(:owner) { create(:person) }
      let(:cell_line) do
        shared = create(:collection, user: owner).tap do |c|
          create(:collection_share, collection: c, shared_with: user,
                                    permission_level: CollectionShare.permission_level(:read_elements),
                                    celllinesample_detail_level: 10)
        end
        create(:cellline_sample, collections: [shared])
      end

      it 'copies it into the target collection' do
        expect(response).to have_http_status :created
        expect(CelllineSample.find(parsed_json_response['id']).collections).to include(collection)
      end
    end

    context 'when the cell line is shared below full detail' do
      let(:owner) { create(:person) }
      let(:cell_line) do
        shared = create(:collection, user: owner).tap do |c|
          create(:collection_share, collection: c, shared_with: user,
                                    permission_level: CollectionShare.permission_level(:edit_elements),
                                    celllinesample_detail_level: 9)
        end
        create(:cellline_sample, collections: [shared])
      end

      it 'returns 403 forbidden and creates nothing' do
        expect(response).to have_http_status :forbidden
        expect(CelllineSample.where.not(id: cell_line.id)).to be_empty
      end
    end

    context 'when the cell line is not shared with the user' do
      let(:cell_line) { create(:cellline_sample, collections: [create(:collection, user: create(:person))]) }

      it 'returns 403 forbidden' do
        expect(response).to have_http_status :forbidden
      end
    end

    context 'when the target collection is not writable' do
      let(:other_user) { create(:person) }
      let(:read_only_collection) do
        create(:collection, user: other_user).tap do |c|
          create(:collection_share, collection: c, shared_with: user,
                                    permission_level: CollectionShare::PERMISSION_LEVELS[:read_elements])
        end
      end
      let(:params) do
        { id: cell_line.id, collection_id: read_only_collection.id, container: container_param }
      end

      it 'returns 403 forbidden' do
        expect(response).to have_http_status :forbidden
      end

      it 'does not create a copy' do
        expect(CelllineSample.where.not(id: cell_line.id)).to be_empty
      end
    end

    context 'when user has write access' do
      it 'returns correct response code' do
        expect(response).to have_http_status :created
      end

      it 'copied cell line sample was created' do
        loaded_cell_line_sample = CelllineSample.find(parsed_json_response['id'])
        expect(loaded_cell_line_sample).not_to be_nil
      end

      it 'copied cell line added to all and original collection' do
        loaded_cell_line_sample = CelllineSample.find(parsed_json_response['id'])
        collection_labels = loaded_cell_line_sample.collections.order(:label).pluck(:label)
        expect(collection_labels).to eq ['All', 'other collection']
      end
    end
  end

  describe 'POST /api/v1/cell_lines/split' do
    let(:collection) { create(:collection, user: user, label: 'other collection') }
    let!(:cell_line) { create(:cellline_sample, collections: [collection]) }
    let(:params) do
      {
        id: cell_line.id,
        collection_id: collection.id,
      }
    end

    context 'when user has write access' do
      before do
        post '/api/v1/cell_lines/split', params: params
      end

      it 'returns correct response code' do
        expect(response).to have_http_status :created
      end

      it 'splitted cell_line_sample was created' do
        expect(parsed_json_response['id']).not_to be cell_line.id
      end

      it 'splitted cell_line short label is correct' do
        expect(parsed_json_response['short_label']).to eq "#{cell_line.short_label}-1"
      end

      it 'check if ancestry relationship is correct' do
        splitted_cellline = CelllineSample.find(parsed_json_response['id'])
        expect(splitted_cellline.parent.id).to be cell_line.id
        expect(cell_line.reload.children.first.id).to be splitted_cellline.id
      end
    end

    context 'when the target collection is not writable' do
      let(:other_user) { create(:person) }
      let(:read_only_collection) do
        create(:collection, user: other_user).tap do |c|
          create(:collection_share, collection: c, shared_with: user,
                                    permission_level: CollectionShare::PERMISSION_LEVELS[:read_elements])
        end
      end
      let(:params) do
        { id: cell_line.id, collection_id: read_only_collection.id }
      end

      before do
        post '/api/v1/cell_lines/split', params: params
      end

      it 'returns 403 forbidden' do
        expect(response).to have_http_status :forbidden
      end

      it 'does not create a split' do
        expect(cell_line.reload.children).to be_empty
      end
    end
  end
end
# rubocop:enable RSpec/NestedGroups
