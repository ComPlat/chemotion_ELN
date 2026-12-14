# frozen_string_literal: true

require 'rails_helper'

describe Chemotion::ElementGraphAPI do
  include_context 'api request authorization context'

  let(:other_user) { create(:person) }
  let(:collection) { create(:collection, user: user) }
  let(:foreign_collection) { create(:collection, user: other_user) }
  let(:sample) { create(:valid_sample, creator: user, collections: [collection]) }
  let(:reaction) { create(:reaction, creator: user, collections: [collection]) }
  let(:flag) { true }
  let(:node_keys) do
    %w[id type element_id depth label name short_label svg_path restricted]
  end

  before do
    allow(UiComponents).to receive(:enabled?).and_call_original
    allow(UiComponents).to receive(:enabled?).with(:element_graph).and_return(flag)
  end

  def get_graph(params)
    get '/api/v1/element_graph', params: params
  end

  def node(id)
    parsed_json_response['nodes'].find { |n| n['id'] == id }
  end

  describe 'GET /api/v1/element_graph' do
    context 'when the element_graph UI component is disabled' do
      let(:flag) { false }

      it 'returns 404' do
        get_graph(element_type: 'sample', element_id: sample.id)

        expect(response).to have_http_status(:not_found)
      end
    end

    context 'with invalid parameters' do
      it 'returns 400 for an unknown element_type' do
        get_graph(element_type: 'molecule', element_id: sample.id)

        expect(response).to have_http_status(:bad_request)
      end

      it 'returns 400 for radius 0' do
        get_graph(element_type: 'sample', element_id: sample.id, radius: 0)

        expect(response).to have_http_status(:bad_request)
      end

      it 'returns 400 for radius 11' do
        get_graph(element_type: 'sample', element_id: sample.id, radius: 11)

        expect(response).to have_http_status(:bad_request)
      end

      it 'returns 400 without element_id' do
        get_graph(element_type: 'sample')

        expect(response).to have_http_status(:bad_request)
      end
    end

    context 'when the root cannot be read' do
      let(:foreign_sample) { create(:valid_sample, creator: other_user, collections: [foreign_collection]) }

      it 'returns 404 for a missing element' do
        get_graph(element_type: 'sample', element_id: 0)

        expect(response).to have_http_status(:not_found)
      end

      it 'returns 404 with the same body for an unshared element of another user' do
        get_graph(element_type: 'sample', element_id: 0)
        missing_body = response.body
        get_graph(element_type: 'sample', element_id: foreign_sample.id)

        expect(response).to have_http_status(:not_found)
        expect(response.body).to eq(missing_body)
      end
    end

    context 'when the owner requests a sample with a reaction' do
      before do
        create(:reactions_starting_material_sample, reaction: reaction, sample: sample)
        get_graph(element_type: 'sample', element_id: sample.id)
      end

      it 'returns 200 with the documented top-level keys' do
        expect(response).to have_http_status(:ok)
        expect(parsed_json_response.keys).to match_array(%w[root radius truncated nodes edges])
        expect(parsed_json_response).to include('root' => "sample:#{sample.id}", 'radius' => 5, 'truncated' => false)
      end

      it 'returns the root node at depth 0 with the documented keys' do
        root = node("sample:#{sample.id}")

        expect(root.keys).to match_array(node_keys)
        expect(root).to include('type' => 'sample', 'element_id' => sample.id, 'depth' => 0, 'restricted' => false)
      end

      it 'returns the reaction node at depth 1' do
        expect(node("reaction:#{reaction.id}")).to include('type' => 'reaction', 'depth' => 1)
      end

      it 'returns the starting_material edge with the documented keys' do
        edge = parsed_json_response['edges'].find { |e| e['relation'] == 'starting_material' }

        expect(edge.keys).to match_array(%w[id source target relation])
        expect([edge['source'], edge['target']]).to contain_exactly("sample:#{sample.id}", "reaction:#{reaction.id}")
        expect(edge['id']).to eq("#{edge['source']}->#{edge['target']}:starting_material")
      end
    end

    context 'with a two-hop chain' do
      let(:product) { create(:valid_sample, creator: user, collections: [collection]) }

      before do
        create(:reactions_starting_material_sample, reaction: reaction, sample: sample)
        create(:reactions_product_sample, reaction: reaction, sample: product)
      end

      it 'honours radius 1' do
        get_graph(element_type: 'sample', element_id: sample.id, radius: 1)

        expect(parsed_json_response['radius']).to eq(1)
        expect(parsed_json_response['nodes'].pluck('id'))
          .to contain_exactly("sample:#{sample.id}", "reaction:#{reaction.id}")
      end

      it 'returns both relations at radius 2' do
        get_graph(element_type: 'sample', element_id: sample.id, radius: 2)

        expect(parsed_json_response['edges'].pluck('relation')).to contain_exactly('starting_material', 'product')
      end

      it 'honours radius 2' do
        get_graph(element_type: 'sample', element_id: sample.id, radius: 2)

        expect(parsed_json_response['radius']).to eq(2)
        expect(parsed_json_response['nodes'].pluck('id'))
          .to contain_exactly("sample:#{sample.id}", "reaction:#{reaction.id}", "sample:#{product.id}")
        expect(node("sample:#{product.id}")['depth']).to eq(2)
      end
    end

    context 'with a connected sample shared at detail level 0' do
      let(:restricted_sample) { create(:valid_sample, creator: other_user, collections: [foreign_collection]) }
      let(:hidden_wellplate) { create(:wellplate, collections: [collection]) }

      before do
        create(:collection_share, collection: foreign_collection, shared_with: user, sample_detail_level: 0)
        create(:reactions_starting_material_sample, reaction: reaction, sample: sample)
        create(:reactions_product_sample, reaction: reaction, sample: restricted_sample)
        create(:well, wellplate: hidden_wellplate, sample: restricted_sample, position_x: 1, position_y: 1)
        # linking a sample to a reaction may add it to the reaction's collections; keep it foreign only
        CollectionsSample.where(sample_id: restricted_sample.id, collection_id: collection.id).destroy_all
        get_graph(element_type: 'sample', element_id: sample.id)
      end

      it 'returns the connected sample as restricted without identifying data' do
        expect(response).to have_http_status(:ok)
        expect(node("sample:#{restricted_sample.id}")).to include(
          'restricted' => true, 'name' => nil, 'short_label' => nil, 'svg_path' => nil,
        )
      end

      it 'does not continue traversal from the restricted node' do
        ids = parsed_json_response['nodes'].pluck('id')

        expect(ids).not_to include("wellplate:#{hidden_wellplate.id}")
      end
    end

    context 'with a screen root' do
      let(:screen) { create(:screen, collections: [collection]) }

      it 'returns 200 for the owner' do
        get_graph(element_type: 'screen', element_id: screen.id)

        expect(response).to have_http_status(:ok)
        expect(parsed_json_response['root']).to eq("screen:#{screen.id}")
        expect(node("screen:#{screen.id}")).to include('type' => 'screen', 'depth' => 0)
      end
    end

    context 'with a generic element root' do
      let(:element) { create(:element, creator: user, collections: [collection]) }

      it 'returns 200 for the owner with the klass attributes' do
        get_graph(element_type: 'element', element_id: element.id)

        expect(response).to have_http_status(:ok)
        expect(parsed_json_response['root']).to eq("element:#{element.id}")
        expect(node("element:#{element.id}")).to include(
          'type' => 'element', 'depth' => 0, 'klass_name' => element.element_klass.name,
        )
      end
    end
  end
end
