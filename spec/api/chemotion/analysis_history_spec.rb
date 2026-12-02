# frozen_string_literal: true

require 'rails_helper'

# rubocop:disable RSpec/MultipleExpectations
RSpec.describe 'Analysis selection history', type: :request do
  let(:user) { create(:person) }
  let(:collection) { create(:collection, user: user) }
  let(:original_profile) { user.profile }
  let(:public_directory) { Dir.mktmpdir('analysis-history') }
  let(:hierarchy) do
    {
      'title' => 'assay method component',
      'value' => 'BAO:0002753 | assay method component',
      'children' => Array.new(6) { |i| { 'title' => "method #{i}", 'value' => "BAO:#{i} | method #{i}" } },
    }
  end

  before do
    original_profile
    # Reproduce installations where first requests created several active profiles.
    Profile.create!(user: User.find(user.id))
    # Each request gets a fresh user, as it does with real session authentication.
    allow_any_instance_of(WardenAuthentication).to receive(:current_user) { User.find(user.id) } # rubocop:disable RSpec/AnyInstance
    FileUtils.mkdir_p(File.join(public_directory, 'ontologies'))
    %w[bao.edited bao].each do |name|
      File.write(File.join(public_directory, "ontologies/#{name}.json"), { ols_terms: [hierarchy] }.to_json)
    end
    allow(Rails).to receive(:public_path).and_return(Pathname.new(public_directory))
  end

  after { FileUtils.remove_entry(public_directory) }

  request_methods = %i[post put]
  %i[sample wellplate reaction screen].each do |type|
    selections = {
      'legacy BAO term' => ['BAO:0180008 | Fiji', nil, 'bao'],
      'NCIT term from BAO' => ['NCIT:C18639 | Quantitative Autoradiography', 'bao', 'bao'],
      'CHEBI term from BAO' => ['CHEBI:16646 | carbohydrate', 'bao', 'bao'],
      'CHEBI term from CHMO' => ['CHEBI:16646 | carbohydrate', 'chmo', 'chmo'],
      'ERO term from BAO' => ['ERO:0000241 | test method', 'bao', 'bao'],
    }

    selections.each do |description, (value, ontology, history_name)|
      context "when saving a #{type} with a #{description}" do
        let(:element) { create(type, container: create(:root_container), collections: [collection]) }
        let(:container_payload) do
          {
            is_new: true,
            children: [{
              is_new: true,
              container_type: 'analyses',
              children: [{
                is_new: true, container_type: 'analysis',
                extended_metadata: { kind: value, kind_ontology: ontology }.compact
              }],
            }],
          }
        end
        let(:attributes) do
          type_attributes = {
            sample: {
              target_amount_value: 1, target_amount_unit: 'mg', description: '', purity: 1,
              location: '', is_top_secret: false, decoupled: true, xref: {}
            },
            wellplate: { wells: [], width: 1, height: 1 },
            reaction: { materials: {} },
            screen: { wellplate_ids: [], research_plan_ids: [] }
          }.fetch(type)
          { name: 'Ontology history regression', container: container_payload, collection_id: collection.id }
            .merge(type_attributes)
        end

        request_methods.each do |method|
          it "records the selected source after #{method.to_s.upcase} and preserves it when reopened" do
            path = "/api/v1/#{type}s"
            if method == :put
              path += "/#{element.id}"
              container_payload.merge!(is_new: false, id: element.container.id)
            end
            other_history = history_name == 'bao' ? 'chmo' : 'bao'
            other_history_before = original_profile.data[other_history].deep_dup
            public_send(method, path, params: attributes, as: :json)

            expect(response).to have_http_status(:success)
            saved_id = response.parsed_body.fetch(type.to_s).fetch('id')
            saved = type.to_s.classify.constantize.find(saved_id)
            expect(saved.analyses.pluck(Arel.sql("extended_metadata->'kind'"))).to include(value)
            data = User.find(user.id).profile.data
            expect(data.fetch(history_name).first)
              .to include('term_id' => value.split.first, 'owl_name' => history_name)
            expect(data[other_history]).to eq(other_history_before)

            get "/api/v1/#{type}s/#{saved_id}"
            expect(response).to have_http_status(:ok)
            reopened = response.parsed_body.fetch(type.to_s).fetch('container')
            analysis = reopened.fetch('children').flat_map { |branch| branch.fetch('children', []) }
                               .find { |node| node.dig('extended_metadata', 'kind') == value }
            expect(analysis.fetch('extended_metadata')['kind_ontology']).to eq(ontology)

            if ontology
              put "/api/v1/#{type}s/#{saved_id}", params: attributes.merge(container: reopened), as: :json
              expect(response).to have_http_status(:success)
              expect(saved.reload.analyses.first.extended_metadata['kind_ontology']).to eq(ontology)
              expect(User.find(user.id).profile.data[other_history]).to eq(other_history_before)
            end

            get '/api/v1/ols_terms/list', params: { name: 'bao', edited: true }
            nodes = response.parsed_body.fetch('ols_terms')
            if history_name == 'bao'
              expect(nodes.first.fetch('children').pluck('term_id')).to include(value.split.first)
            end
            expect(nodes.last).to eq(hierarchy)

            get '/api/v1/ols_terms/list', params: { name: 'bao', edited: false }
            expect(response.parsed_body.fetch('ols_terms')).to eq([hierarchy])
          end
        end
      end
    end
  end
end
# rubocop:enable RSpec/MultipleExpectations
