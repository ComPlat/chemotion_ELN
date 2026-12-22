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
  { sample: 'BAO:0180008 | Fiji', wellplate: 'BAO:0002094 | computational method' }.each do |type, value|
    context "when saving a #{type}" do
      let(:element) { create(type, container: create(:root_container), collections: [collection]) }
      let(:container_payload) do
        {
          is_new: true,
          children: [{
            is_new: true,
            container_type: 'analyses',
            children: [{ is_new: true, container_type: 'analysis', extended_metadata: { kind: value } }],
          }],
        }
      end
      let(:attributes) do
        { name: 'BAO history regression', container: container_payload, collection_id: collection.id }.merge(
          type == :sample ? {
            target_amount_value: 1, target_amount_unit: 'mg', description: '', purity: 1,
            location: '', is_top_secret: false, decoupled: true, xref: {}
          } : { wells: [], width: 1, height: 1 },
        )
      end

      request_methods.each do |method|
        it "records BAO history after #{method.to_s.upcase} and returns it on a later request" do
          path = "/api/v1/#{type}s"
          if method == :put
            path += "/#{element.id}"
            container_payload.merge!(is_new: false, id: element.container.id)
          end
          chmo_history = original_profile.data.fetch('chmo').deep_dup
          public_send(method, path, params: attributes, as: :json)

          expect(response).to have_http_status(:success)
          saved = type.to_s.classify.constantize.find(response.parsed_body.fetch(type.to_s).fetch('id'))
          expect(saved.analyses.pluck(Arel.sql("extended_metadata->'kind'"))).to include(value)
          data = User.find(user.id).profile.data
          expect(data.fetch('bao').first).to include('term_id' => value.split.first, 'owl_name' => 'bao')
          expect(data.fetch('chmo')).to eq(chmo_history)

          get '/api/v1/ols_terms/list', params: { name: 'bao', edited: true }
          nodes = response.parsed_body.fetch('ols_terms')
          expect(nodes.first.fetch('children').pluck('term_id')).to include(value.split.first)
          expect(nodes.last).to eq(hierarchy)

          get '/api/v1/ols_terms/list', params: { name: 'bao', edited: false }
          expect(response.parsed_body.fetch('ols_terms')).to eq([hierarchy])
        end
      end
    end
  end
end
# rubocop:enable RSpec/MultipleExpectations
