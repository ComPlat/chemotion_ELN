# frozen_string_literal: true

require 'rails_helper'

describe Chemotion::ResearchPlanAPI do
  include_context 'api request authorization context'

  let(:collection) { create(:collection, user: user) }
  let!(:research_plan) { create(:research_plan, collections: [collection], creator: user) }

  describe 'GET /api/v1/research_plans' do
    context 'when collection_id is given' do
      it 'returns the research plans in that collection' do
        get '/api/v1/research_plans', params: { collection_id: collection.id }

        expect(response).to have_http_status :ok
        expect(parsed_json_response['research_plans'].pluck('id')).to contain_exactly(research_plan.id)
      end

      it 'omits can_update for listed research plans' do
        get '/api/v1/research_plans', params: { collection_id: collection.id }

        expect(parsed_json_response['research_plans']).to all(satisfy { |rp| !rp.key?('can_update') })
      end
    end

    context 'when no collection_id is given (All)' do
      it 'returns the research plans owned by the user instead of raising' do
        get '/api/v1/research_plans'

        expect(response).to have_http_status :ok
        expect(parsed_json_response['research_plans'].pluck('id')).to contain_exactly(research_plan.id)
      end
    end

    context 'when collection_id does not resolve (nonexistent or inaccessible)' do
      it 'returns an empty list rather than an error' do
        get '/api/v1/research_plans', params: { collection_id: collection.id + 1_000_000 }

        expect(response).to have_http_status :ok
        expect(parsed_json_response['research_plans']).to eq([])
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
      let!(:shared_research_plan) { create(:research_plan, collections: [shared_collection], creator: other_user) }

      it 'returns the research plans from the shared collection' do
        get '/api/v1/research_plans', params: { collection_id: shared_collection.id }

        expect(response).to have_http_status :ok
        expect(parsed_json_response['research_plans'].pluck('id')).to include(shared_research_plan.id)
      end
    end
  end

  # PUT /research_plans takes body as an Array of anything, so it can hold null entries.
  describe 'GET /api/v1/research_plans/:id/export_table/:field_id' do
    it 'exports a table of a body that holds null entries' do
      research_plan.update_columns(body: [ # rubocop:disable Rails/SkipsModelValidations
        nil,
        { 'id' => 'f1', 'type' => 'table',
          'value' => { 'columns' => [{ 'headerName' => 'A', 'field' => 'a' }], 'rows' => [{ 'a' => '1' }] } },
      ])

      get "/api/v1/research_plans/#{research_plan.id}/export_table/f1"

      expect(response).to have_http_status :ok
    end
  end
end
