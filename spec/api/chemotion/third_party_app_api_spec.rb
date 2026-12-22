# frozen_string_literal: true

# rubocop:disable RSpec/LetSetup,RSpec/MultipleExpectations,RSpec/NestedGroups,RSpec/MultipleMemoizedHelpers

require 'rails_helper'
describe Chemotion::ThirdPartyAppAPI do
  include_context 'api request authorization context'
  let!(:admin1) { create(:admin) }

  before do
    allow_any_instance_of(WardenAuthentication).to receive(:current_user).and_return(admin1) # rubocop:disable RSpec/AnyInstance
  end

  describe 'GET /third_party_apps/all' do
    let!(:first_3pa) { create(:third_party_app, url: 'http://test1.com', name: 'Test1-app') }
    let!(:second_3pa) { create(:third_party_app, url: 'http://test2.com', name: 'Test2-app') }

    context 'when two apps are available' do
      before do
        get '/api/v1/third_party_apps'
      end

      it 'status of get request 200?' do
        expect(response).to have_http_status(:ok)
      end

      it 'returns all thirdPartyApps?' do
        response_data = JSON.parse(response.body)
        expect(response_data.length).to eq(2)
      end

      it 'entry of apps correct?' do
        response_data = JSON.parse(response.body)
        expect(response_data.first['name']).to eq 'Test1-app'
        expect(response_data.second['name']).to eq 'Test2-app'
        expect(response_data.first['url']).to eq 'http://test1.com'
        expect(response_data.second['url']).to eq 'http://test2.com'
      end
    end
  end

  describe 'POST /api/v1/third_party_apps/admin' do
    let(:params) { { url: 'exampleUrl', name: 'exampleApp', file_types: 'csv' } }

    before do
      post '/api/v1/third_party_apps/admin', params: params
    end

    context 'when parameter are valid' do
      it 'Status code is 201' do
        expect(response).to have_http_status :created
      end

      it 'Number of third party apps correct?' do
        expect(ThirdPartyApp.count).to eq(1)
      end

      it 'Created app has correct properties' do
        expect(ThirdPartyApp.first.name).to eq 'exampleApp'
        expect(ThirdPartyApp.first.url).to eq 'exampleUrl'
        expect(ThirdPartyApp.first.file_types).to eq 'csv'
      end
    end
  end

  describe 'POST /api/v1/third_party_apps/admin/{id}' do
    let(:tpa) { create(:third_party_app) }

    context 'when update is possible' do
      before do
        put "/api/v1/third_party_apps/admin/#{tpa.id}", params: { url: 'changedUrl', name: 'changedName' }
      end

      it 'status code is 201' do
        expect(response).to have_http_status :created
      end

      it 'Properties of app were updated' do
        expect(tpa.reload.name).to eq 'changedName'
        expect(tpa.reload.url).to eq 'changedUrl'
      end
    end

    context 'when update is not possible' do
      before do
        put '/api/v1/third_party_apps/admin/-1', params: { url: 'changedUrl', name: 'changedName' }
      end

      it 'status code is 404' do
        expect(response).to have_http_status :not_found
      end
    end
  end

  describe 'DELETE /api/v1/third_party_apps/admin/{id}' do
    let(:tpa) { create(:third_party_app) }

    context 'when app is deletable' do
      before do
        delete "/api/v1/third_party_apps/admin/#{tpa.id}"
      end

      it 'App is deleted' do
        expect(ThirdPartyApp.count).to eq(0)
      end

      it 'Status code is 201' do
        expect(response).to have_http_status :created
      end
    end
  end

  describe 'GET v1/third_party_apps/{id}' do
    let(:response_data) { JSON.parse(response.body) }
    let!(:first_3pa) { create(:third_party_app, url: 'http://test1.com', name: 'Test1-app') }
    let(:id) { first_3pa.id }

    context 'when 3PA is available' do
      before do
        get "/api/v1/third_party_apps/#{id}"
      end

      it 'Response code is 200' do
        expect(response).to have_http_status :ok
      end

      it 'Response has correct name and url' do
        expect(response_data['name']).to eq 'Test1-app'
        expect(response_data['url']).to eq 'http://test1.com'
      end
    end

    context 'when 3PA is not available' do
      before do
        get '/api/v1/third_party_apps/-1'
      end

      it 'Response code is 404' do
        expect(response).to have_http_status :not_found
      end
    end
  end

  describe 'GET /api/v1/third_party_apps/token' do
    let(:tpa) { create(:third_party_app) }
    let(:collection) { create(:collection, user: admin1) }

    let(:token) do
      parts = CGI.unescape(JSON.parse(response.body))
      parts.split('/').last
    end

    let(:payload) { JsonWebToken.decode(token, purpose: :third_party_app) }

    context 'when user is allowed to read attachment' do
      context 'when attachment is directly linked and readable and 3pa exists' do
        let!(:research_plan) do
          create(:research_plan, creator: admin1, collections: [collection], attachments: [attachment])
        end
        let(:attachment) { create(:attachment, created_for: admin1.id) }

        before do
          get '/api/v1/third_party_apps/token', params: { appID: tpa.id.to_s, attID: attachment.id.to_s }
        end

        it 'Payload of token is correct' do
          expect(payload['attID']).to eq attachment.id
          expect(payload['userID']).to eq admin1.id
          expect(payload['appID']).to eq tpa.id
        end
      end

      context 'when attachment is nested into analysis and readable and accessable and 3pa exists' do
        let!(:research_plan) do
          create(:research_plan, creator: admin1, collections: [collection], container: root_container)
        end
        let(:root_container) { create(:container, :with_jpg_in_dataset) }
        let(:attachment) do
          attachment = root_container.children.first.children.first.children.first.attachments.first
          attachment.created_for = admin1.id
          attachment.save
          attachment
        end

        before do
          get '/api/v1/third_party_apps/token', params: { appID: tpa.id.to_s, attID: attachment.id.to_s }
        end

        it 'Payload of token is correct' do
          expect(payload['attID']).to eq attachment.id
          expect(payload['userID']).to eq admin1.id
          expect(payload['appID']).to eq tpa.id
        end
      end
    end

    context 'when user is not allowed to read attachment' do
      let(:other_user) { create(:user, collections: [collection]) }

      context 'when attachment is directly linked and readable and 3pa exists' do
        let!(:research_plan) do
          create(:research_plan, creator: other_user, collections: [collection], attachments: [attachment])
        end
        let(:attachment) { create(:attachment, created_for: other_user.id) }

        before do
          get '/api/v1/third_party_apps/token', params: { appID: tpa.id.to_s, attID: attachment.id.to_s }
        end

        it 'status code is 403' do
          expect(response).to have_http_status :forbidden
        end
      end

      context 'when attachment is nested into analysis and readable and accessable and 3pa exists' do
        let(:collection) { create(:collection, user: user) }
        let!(:research_plan) do
          create(:research_plan, creator: other_user, collections: [collection], container: root_container)
        end
        let(:root_container) { create(:container, :with_jpg_in_dataset) }
        let(:attachment) do
          attachment = root_container.children.first.children.first.children.first.attachments.first
          attachment.created_for = other_user.id
          attachment.save
          attachment
        end

        before do
          get '/api/v1/third_party_apps/token', params: { appID: tpa.id.to_s, attID: attachment.id.to_s }
        end

        it 'status code is 403' do
          expect(response).to have_http_status :forbidden
        end
      end
    end
  end

  describe 'POST /api/v1/public/third_party_apps/{token}' do
    let(:user) { create(:person) }
    let(:other_user) { create(:person) }
    let!(:attachment) { create(:attachment, :with_image, storage: 'tmp', created_by: user.id, created_for: user.id) }
    let(:params_token) do
      {
        attID: attachment.id,
        userID: user.id,
        nameThirdPartyApp: 'fakeUpload',
      }
    end

    let(:payload) do
      { attID: params_token[:attID],
        userID: params_token[:userID],
        nameThirdPartyApp: params_token[:nameThirdPartyApp],
        appID: third_party_app.id,
        purpose: 'third_party_app' }
    end

    let(:third_party_app) { create(:third_party_app) }
    let(:cache) { ActiveSupport::Cache::FileStore.new('tmp/ThirdPartyApp', expires_in: 1.hour) }
    let(:cache_key) { "#{attachment.id}/#{user.id}/#{third_party_app.id}" }
    let(:secret) { Rails.application.secrets.secret_key_base }
    let(:token) { JWT.encode(payload, secret, 'HS256') }
    let(:allowed_uploads) { 1 }
    let(:file_produced_by_3pa) do
      file_path = 'spec/fixtures/upload.jpg'
      Rack::Test::UploadedFile.new(file_path, 'spec/fixtures/upload.jpg')
    end
    let(:params) { { token: token, attachmentName: 'attachment_of_3pa', file: file_produced_by_3pa, fileType: '.csv' } }
    let(:collection) { create(:collection, user: user) }

    context 'when user is allowed to upload file' do
      context 'when attachment is directly linked to researchplan' do
        let!(:research_plan) do
          create(:research_plan, creator: user, collections: [collection], attachments: [attachment])
        end

        before do
          cache.write(cache_key, { token: token, upload: allowed_uploads }, expires_in: 1.hour)
          post "/api/v1/public/third_party_apps/#{token}", params: params
        end

        it 'upload a file' do
          expect(response.body).to include('File uploaded successfully')
        end

        it 'status code is 201' do
          expect(response).to have_http_status :created
        end

        it 'thumbnail was generated' do
          expect(Attachment.find_by(filename: 'attachment_of_3pa').thumb).to be true
        end
      end

      context 'when attachment is in a dataset of the researchplan' do
        let!(:research_plan) do
          create(:research_plan, creator: user, collections: [collection], container: root_container)
        end
        let(:root_container) do
          container = create(:container, :with_jpg_in_dataset)
          container.children.first.children.first.children.first.attachments.drop(1)
          container.children.first.children.first.children.first.attachments.push(attachment)
          container
        end

        before do
          cache.write(cache_key, { token: token, upload: allowed_uploads }, expires_in: 1.hour)
          post "/api/v1/public/third_party_apps/#{token}", params: params
        end

        it 'upload a file' do
          expect(response.body).to include('File uploaded successfully')
        end

        it 'status code is 201' do
          expect(response).to have_http_status :created
        end

        it 'thumbnail was generated' do
          expect(Attachment.find_by(filename: 'attachment_of_3pa').thumb).to be true
        end
      end
    end

    context 'when user is not allowed to upload file' do
      let(:inaccessible_collection) { create(:collection, user: other_user) }
      let(:attachment) do
        create(:attachment, :with_image, storage: 'tmp', created_by: user.id, created_for: user.id)
      end

      context 'when attachment is directly linked to researchplan' do
        let!(:research_plan) do
          create(:research_plan, creator: admin1, collections: [inaccessible_collection], attachments: [attachment])
        end

        before do
          cache.write(cache_key, { token: token, upload: allowed_uploads }, expires_in: 1.hour)
          post "/api/v1/public/third_party_apps/#{token}", params: params
        end

        it 'status code is 403' do
          expect(response).to have_http_status :forbidden
        end
      end

      # TODO: check if this spec does what it is supposed to do. I "fixed" it by setting the collection to another user,
      #       i.e. blocking write access due to the attachment being in an inaccessible collection.
      #       I have no idea why the context above did this explicitly before, but not this context here
      context 'when attachment is in a dataset of the researchplan' do
        let(:collection) { create(:collection, user: other_user) }
        let!(:research_plan) do
          create(:research_plan, creator: admin1, collections: [collection], container: root_container)
        end
        let(:root_container) do
          container = create(:container, :with_jpg_in_dataset)
          container.children.first.children.first.children.first.attachments.drop(1)
          container.children.first.children.first.children.first.attachments.push(attachment)
          container
        end

        before do
          cache.write(cache_key, { token: token, upload: allowed_uploads }, expires_in: 1.hour)
          post "/api/v1/public/third_party_apps/#{token}", params: params
        end

        it 'status code is 403' do
          expect(response).to have_http_status :forbidden
        end
      end

      context 'when amount of uploads exceeded' do
        let(:allowed_uploads) { -1 }

        before do
          cache.write(cache_key, { token: token, upload: allowed_uploads }, expires_in: 1.hour)
          allow_any_instance_of(Chemotion::ThirdPartyAppAPI::AttachmentHelpers).to receive(:read_access?).and_return(true)
          post "/api/v1/public/third_party_apps/#{token}", params: params
        end

        it 'status code is 403' do
          expect(response).to have_http_status :forbidden
        end
      end
    end
  end

  describe 'GET /api/v1/public/third_party_apps/{token}' do
    let(:token) do
      parts = CGI.unescape(JSON.parse(response.body))
      parts.split('/').last
    end

    let(:tpa) { create((:third_party_app)) }

    let!(:research_plan) do
      create(:research_plan, creator: admin1, collections: [collection], attachments: [attachment])
    end
    let(:attachment) { create(:attachment, created_for: admin1.id) }

    let(:attachment_size) { attachment.attachment_data['metadata']['size'] }
    let(:collection) { create(:collection, user: admin1) }

    context 'when user is allowed to upload attachment' do
      before do
        get '/api/v1/third_party_apps/token', params: { appID: tpa.id.to_s, attID: attachment.id.to_s }
        get "/api/v1/public/third_party_apps/#{token}"
      end

      it 'status of get request 200?' do
        expect(response).to have_http_status(:ok)
      end

      it 'recieved attachment size is correct' do
        expect(response.header['Content-Length'].to_i).to be attachment_size
      end
    end

    context 'when user is not allowed to upload attachment' do
      before do
        get '/api/v1/third_party_apps/token', params: { appID: tpa.id.to_s, attID: attachment.id.to_s }
        research_plan.collections = []
        research_plan.save
        get "/api/v1/public/third_party_apps/#{token}"
      end

      it 'status of get request 403?' do
        expect(response).to have_http_status(:forbidden)
      end
    end
  end

  describe 'reaction-variations TPA flow' do
    # nil: admin1 owns the collection; otherwise it is someone else's, shared with admin1 on these terms.
    let(:share_attributes) { nil }
    let(:collection) do
      next create(:collection, user: admin1) unless share_attributes

      create(:collection, user: create(:person)).tap do |shared|
        create(:collection_share, collection: shared, shared_with: admin1, **share_attributes)
      end
    end
    let(:tpa) { create(:third_party_app, name: 'OpenStats') }
    let(:starting_material) { create(:valid_sample) }
    let(:reaction) do
      create(
        :reaction_with_variations,
        creator: admin1,
        collections: [collection],
        starting_materials: [starting_material],
        reactants: [create(:valid_sample)],
        products: [create(:valid_sample)],
        solvents: [create(:valid_sample)],
      ).reload
    end
    let(:variation_uuids) { reaction.variations.pluck('uuid') }
    let(:cache) { ActiveSupport::Cache::FileStore.new('tmp/ThirdPartyApp', expires_in: 1.hour) }

    # The token endpoint returns a JSON-encoded URL "<app.url>?url=<escaped>&method=...".
    # Pull the escaped public-endpoint URL back out and take its last path segment (the JWT).
    def token_from(json_url)
      escaped = json_url[/url=([^&]+)/, 1]
      CGI.unescape(escaped).split('/').last
    end

    describe 'POST /api/v1/third_party_apps/variations_token' do
      let(:body) { JSON.parse(response.body) }
      let(:token) { token_from(body) }
      let(:payload) { JsonWebToken.decode(token, purpose: :third_party_app) }

      context 'when the user may read the reaction' do
        before do
          post '/api/v1/third_party_apps/variations_token',
               params: {
                 reactionID: reaction.id, appID: tpa.id,
                 variationUuids: variation_uuids, columnOrder: %w[a b]
               }
        end

        it 'status code is 201' do
          expect(response).to have_http_status(:created)
        end

        it 'points at the OpenStats app with the VariationStatistics method' do
          expect(body).to start_with("#{tpa.url}?url=")
          expect(body).to end_with('&method=VariationStatistics')
        end

        it 'encodes only ids into the token payload' do
          expect(payload).to include(
            'reactionID' => reaction.id, 'userID' => admin1.id, 'appID' => tpa.id,
          )
          expect(payload['requestID']).to be_present
          expect(payload).not_to have_key('variationUuids')
          expect(payload).not_to have_key('columnOrder')
        end

        it 'keeps the row selection and column order in the cache entry' do
          cached = cache.read("reaction/#{reaction.id}/#{admin1.id}/#{tpa.id}/#{payload['requestID']}")
          expect(cached[:variation_uuids]).to match_array(variation_uuids)
          expect(cached[:column_order]).to eq %w[a b]
        end

        it 'caches the token for a single result upload' do
          cached = cache.read("reaction/#{reaction.id}/#{admin1.id}/#{tpa.id}/#{payload['requestID']}")
          expect(cached[:upload]).to eq 0
        end
      end

      shared_examples 'a refused variations token' do
        before do
          post '/api/v1/third_party_apps/variations_token',
               params: { reactionID: reaction.id, appID: tpa.id, variationUuids: variation_uuids }
        end

        it 'status code is 403' do
          expect(response).to have_http_status(:forbidden)
        end
      end

      context 'when the user may not read the reaction' do
        let(:collection) { create(:collection, user: create(:person)) }

        it_behaves_like 'a refused variations token'
      end

      context 'when the reaction is shared read-only' do
        let(:share_attributes) { { permission_level: CollectionShare.permission_level(:read_elements) } }

        it_behaves_like 'a refused variations token'
      end

      context 'when the reaction is shared for editing below reaction detail level 10' do
        let(:share_attributes) do
          { permission_level: CollectionShare.permission_level(:edit_elements), reaction_detail_level: 0 }
        end

        it_behaves_like 'a refused variations token'
      end

      context 'when the reaction is shared for editing at full detail' do
        let(:share_attributes) { { permission_level: CollectionShare.permission_level(:edit_elements) } }

        before do
          post '/api/v1/third_party_apps/variations_token',
               params: { reactionID: reaction.id, appID: tpa.id, variationUuids: variation_uuids }
        end

        it 'status code is 201' do
          expect(response).to have_http_status(:created)
        end
      end
    end

    describe 'GET /api/v1/public/third_party_app_variations/{token}' do
      let(:sent_uuids) { variation_uuids }
      let(:token) { token_from(JSON.parse(response.body)) }
      let(:request_id) { JsonWebToken.decode(token, purpose: :third_party_app)['requestID'] }
      let(:cache_key) { "reaction/#{reaction.id}/#{admin1.id}/#{tpa.id}/#{request_id}" }
      let(:body) { JSON.parse(response.body) }

      before do
        post '/api/v1/third_party_apps/variations_token',
             params: { reactionID: reaction.id, appID: tpa.id, variationUuids: sent_uuids, columnOrder: %w[a b] }
      end

      context 'when all variations are requested' do
        before { get "/api/v1/public/third_party_app_variations/#{token}" }

        it 'status of get request 200?' do
          expect(response).to have_http_status(:ok)
        end

        it 'returns the identity envelope with the segment section ahead of the variations' do
          expect(body.keys).to eq(%w[id request_id columnOrder segment variations])
          expect(body['id']).to eq reaction.id.to_s
          expect(body['request_id']).to eq request_id
          expect(body['columnOrder']).to eq %w[a b]
        end

        it 'returns every requested variation' do
          expect(body['variations'].length).to eq variation_uuids.length
        end

        it 'does not nest segment data inside the variation rows' do
          body['variations'].each { |variation| expect(variation).not_to have_key('segments') }
        end

        it 'annotates each material with its human-readable name and short label' do
          aux = body['variations'].first['startingMaterials'].values.first['aux']
          expect(aux['shortLabel']).to eq starting_material.short_label
          expect(aux['name']).to eq(starting_material.preferred_label.presence || starting_material.short_label)
        end

        it 'decrements the download counter' do
          expect(cache.read(cache_key)[:download]).to eq 2
        end
      end

      context 'when the share is reduced below reaction detail level 10 after the token was minted' do
        let(:share_attributes) { { permission_level: CollectionShare.permission_level(:edit_elements) } }

        before do
          CollectionShare.find_by(collection: collection, shared_with: admin1).update!(reaction_detail_level: 0)
          get "/api/v1/public/third_party_app_variations/#{token}"
        end

        it 'status code is 403' do
          expect(response).to have_http_status(:forbidden)
        end
      end

      context 'when samples are shared at detail level 0' do
        let(:share_attributes) do
          { permission_level: CollectionShare.permission_level(:edit_elements), sample_detail_level: 0 }
        end
        let(:starting_material) { create(:valid_sample, external_label: 'EXT-1') }
        let(:aux) { body['variations'].first['startingMaterials'][starting_material.id.to_s]['aux'] }

        before { get "/api/v1/public/third_party_app_variations/#{token}" }

        it 'withholds the short label' do
          expect(aux['shortLabel']).to be_nil
        end

        it 'names the sample by its external label' do
          expect(aux['name']).to eq 'EXT-1'
        end
      end

      context 'when samples are shared at detail level 1' do
        let(:share_attributes) do
          { permission_level: CollectionShare.permission_level(:edit_elements), sample_detail_level: 1 }
        end
        let(:aux) { body['variations'].first['startingMaterials'][starting_material.id.to_s]['aux'] }

        before { get "/api/v1/public/third_party_app_variations/#{token}" }

        it 'withholds the short label' do
          expect(aux['shortLabel']).to be_nil
        end

        it 'names the sample by its molecule' do
          expect(aux['name']).to be_present
          expect(aux['name']).to eq(starting_material.molecule_name_hash[:label].presence ||
                                    starting_material.molecule.iupac_name)
        end
      end

      context 'when a sample has no structure, external label or molecule name' do
        before do
          # Sample callbacks would re-derive a molecule; the raw row state is what OpenStats can hit.
          starting_material.update_columns(molecule_id: nil, molecule_name_id: nil, external_label: '') # rubocop:disable Rails/SkipsModelValidations
          get "/api/v1/public/third_party_app_variations/#{token}"
        end

        it 'status of get request 200?' do
          expect(response).to have_http_status(:ok)
        end

        it 'falls back to the short label as name' do
          aux = body['variations'].first['startingMaterials'][starting_material.id.to_s]['aux']
          expect(aux['name']).to eq starting_material.short_label
        end
      end

      context 'when hundreds of rows are selected' do
        let(:sent_uuids) { variation_uuids + Array.new(400) { SecureRandom.uuid } }

        before { get "/api/v1/public/third_party_app_variations/#{token}" }

        it 'keeps the callback token short' do
          expect(token.length).to be < 1024
        end

        it 'returns the selected rows' do
          expect(body['variations'].length).to eq variation_uuids.length
        end
      end

      context 'when a reactant is a sequence-based macromolecule sample' do
        let(:sbmm_sample) do
          SequenceBasedMacromoleculeSample.create!(
            name: 'Lysozyme', short_label: 'SBMM-1', external_label: '',
            sequence_based_macromolecule: create(:uniprot_sbmm), user: admin1, collections: [collection]
          )
        end
        let(:sbmm_key) { ReactionVariationMaterialKeys.sbmm_key(sbmm_sample.id) }
        let(:aux) { body['variations'].first['reactants'][sbmm_key]['aux'] }

        before do
          ReactionsReactantSbmmSample.create!(reaction: reaction, sequence_based_macromolecule_sample: sbmm_sample,
                                              position: 0)
          variations = reaction.variations.map do |variation|
            variation.deep_merge('reactants' => { sbmm_key => { 'aux' => { 'materialType' => 'reactants' } } })
          end
          reaction.update_column(:variations, variations) # rubocop:disable Rails/SkipsModelValidations
          get "/api/v1/public/third_party_app_variations/#{token}"
        end

        it 'labels it by its name and short label' do
          expect(aux).to include('name' => 'Lysozyme', 'shortLabel' => 'SBMM-1')
        end
      end

      context 'when only a subset of variations is requested' do
        let(:sent_uuids) { [variation_uuids.first] }

        before { get "/api/v1/public/third_party_app_variations/#{token}" }

        it 'returns only the requested variation' do
          expect(body['variations'].length).to eq 1
        end
      end

      # Which segments/layers are exported, and how, is covered by labimotion's
      # own spec for Labimotion::ExportTpaSegments.
      context 'when labimotion exports the reaction segments' do
        let(:segment_payload) do
          { 'Mol interactions' => { 'bind_partners' => { 'molecule_stoich' => { 'value' => '2' } } } }
        end
        # A string reference, since gem versions that predate the class must still load this spec.
        let(:segment_class_name) { 'Labimotion::ExportTpaSegments' }
        let(:segment_export) { class_double(segment_class_name, call: segment_payload) }

        before do
          stub_const('Labimotion::ExportTpaSegments', segment_export)
          get "/api/v1/public/third_party_app_variations/#{token}"
        end

        it 'hands labimotion the reaction' do
          expect(segment_export).to have_received(:call).with(reaction)
        end

        it 'exposes its result under the top-level segment key' do
          expect(body['segment']).to eq(segment_payload)
        end
      end

      context 'when the labimotion gem predates the segment export' do
        before do
          hide_const('Labimotion::ExportTpaSegments')
          get "/api/v1/public/third_party_app_variations/#{token}"
        end

        it 'returns an empty segment payload' do
          expect(body['segment']).to eq({})
        end
      end

      context 'when the download counter is exhausted' do
        before do
          cache.write(cache_key, { token: token, download: -1 })
          get "/api/v1/public/third_party_app_variations/#{token}"
        end

        it 'status code is 403' do
          expect(response).to have_http_status(:forbidden)
        end
      end

      context 'when read access is revoked after minting the token' do
        before do
          reaction.collections = []
          reaction.save
          get "/api/v1/public/third_party_app_variations/#{token}"
        end

        it 'status code is 403' do
          expect(response).to have_http_status(:forbidden)
        end
      end
    end

    describe 'POST /api/v1/public/third_party_app_variations/{token}' do
      let(:request_id) { SecureRandom.uuid }
      let(:payload) do
        {
          'appID' => tpa.id,
          'userID' => admin1.id,
          'reactionID' => reaction.id,
          'requestID' => request_id,
          'purpose' => 'third_party_app',
        }
      end
      let(:secret) { Rails.application.secret_key_base }
      let(:token) { JWT.encode(payload, secret, 'HS256') }
      let(:cache_key) { "reaction/#{reaction.id}/#{admin1.id}/#{tpa.id}/#{request_id}" }
      let(:upload_counter) { 10 }

      # OpenStats bundles the workbook, summary tables and plots into a single
      # result.zip under throwaway R tempfile names.
      let(:zip_entries) do
        {
          'tmp/RtmpAbc/workbook.xlsx' => 'fake-xlsx-bytes',
          'tmp/RtmpAbc/summary.json' => '{"id":"x","request_id":"y","element_info":[],"Output":[]}',
          'tmp/RtmpAbc/plot.png' => 'fake-png-bytes',
        }
      end
      let(:result_zip) do
        file = Tempfile.new(['tpa_result', '.zip'])
        file.close
        Zip::OutputStream.open(file.path) do |zip|
          zip_entries.each do |name, content|
            zip.put_next_entry(name)
            zip.write(content)
          end
        end
        file
      end
      let(:uploaded_file) { Rack::Test::UploadedFile.new(result_zip.path, 'application/zip') }
      let(:upload_params) { { file: uploaded_file } }
      # Stubs that must be in place before the POST in the shared before hook.
      let(:before_upload) { -> {} }
      let(:statistical_analyses) do
        reaction.reload.container.analyses_container.children.where(name: 'Statistical Analysis')
      end

      before do
        cache.write(cache_key, { token: token, upload: upload_counter })
        allow(Message).to receive(:create_msg_notification)
        before_upload.call
        post "/api/v1/public/third_party_app_variations/#{token}", params: upload_params
      end

      # Fails Attachment#attach_file for the first +times+ pngs after Shrine has stored the file,
      # as a real quota failure does.
      def exceed_quota_for_png(times:)
        failures = 0
        allow(Attachment).to receive(:new).and_wrap_original do |original, *args|
          original.call(*args).tap do |attachment|
            next unless attachment.filename.end_with?('.png') && failures < times

            failures += 1
            allow(attachment).to receive(:user_quota_exceeded?).and_return(true)
          end
        end
      end

      shared_examples 'a rejected result archive' do
        it 'status code is 422' do
          expect(response).to have_http_status(:unprocessable_entity)
        end

        it 'leaves no Statistical Analysis behind' do
          expect(statistical_analyses).to be_empty
        end

        it 'hands the upload slot back' do
          expect(cache.read(cache_key)[:upload]).to eq upload_counter
        end
      end

      context 'when the third-party app retries a stored result' do
        let(:upload_counter) { ThirdPartyAppVariationsHelpers::VARIATIONS_UPLOADS }

        before do
          retry_file = Rack::Test::UploadedFile.new(result_zip.path, 'application/zip')
          post "/api/v1/public/third_party_app_variations/#{token}", params: { file: retry_file }
        end

        it 'rejects the retry with 403' do
          expect(response).to have_http_status(:forbidden)
        end

        it 'keeps a single Statistical Analysis' do
          expect(statistical_analyses.count).to eq 1
        end
      end

      context 'when a second upload overtakes the first after its token check' do
        let(:upload_counter) { ThirdPartyAppVariationsHelpers::VARIATIONS_UPLOADS }
        let(:second_upload_status) { [] }
        # The first request has passed check_counter! when it asks the policy (its parse step
        # asked once already); the second request then runs to completion through its own Rack
        # request, so the first must find the slot gone when it takes it under the lock.
        let(:before_upload) do
          lambda do
            policy_calls = 0
            allow(ElementPolicy).to receive(:new).and_wrap_original do |new, *args|
              new.call(*args).tap do |policy|
                allow(policy).to receive(:update?).and_wrap_original do |update|
                  policy_calls += 1
                  second_upload_status << post_concurrently if policy_calls == 2
                  update.call
                end
              end
            end
          end
        end

        def post_concurrently
          file = Rack::Multipart::UploadedFile.new(result_zip.path, 'application/zip')
          env = Rack::MockRequest.env_for(
            "/api/v1/public/third_party_app_variations/#{token}", method: 'POST', params: { file: file }
          )
          Rails.application.call(env).first
        end

        it 'stores the second one' do
          expect(second_upload_status).to eq [201]
        end

        it 'refuses the first one' do
          expect(response).to have_http_status(:forbidden)
        end

        it 'keeps a single Statistical Analysis' do
          expect(statistical_analyses.count).to eq 1
        end
      end

      context 'when the loaded reaction counts as changed' do
        let(:before_upload) do
          -> { allow_any_instance_of(Reaction).to receive(:has_changes_to_save?).and_return(true) } # rubocop:disable RSpec/AnyInstance
        end

        it 'still takes the row lock and stores the result' do
          expect(response).to have_http_status(:created)
          expect(statistical_analyses.count).to eq 1
        end
      end

      context 'when the notification fails after the result is stored' do
        let(:before_upload) do
          -> { allow(Message).to receive(:create_msg_notification).and_raise(ActiveRecord::StatementInvalid) }
        end

        it 'still reports the stored result' do
          expect(response).to have_http_status(:created)
          expect(statistical_analyses.count).to eq 1
        end

        it 'keeps the upload slot spent' do
          expect(cache.read(cache_key)[:upload]).to eq upload_counter - 1
        end
      end

      context 'when the zip carries macOS metadata' do
        let(:zip_entries) do
          {
            'result/params.json' => '{"seed":1}',
            'result/summary.json' => '{"Output":[]}',
            '__MACOSX/result/._summary.json' => "\x00\x05\x16\x07",
            'result/.hidden.png' => 'fake-png-bytes',
            'result/plot.png' => 'fake-png-bytes',
          }
        end

        it 'skips the metadata and keeps every real file' do
          filenames = statistical_analyses.first.children.first.attachments.map(&:filename)
          expect(filenames).to contain_exactly(
            'variations_summary.json', 'variations_summary.json', 'variations_plot_1.png'
          )
        end
      end

      context 'when the zip entry names start with ./' do
        let(:zip_entries) { { './result/summary.json' => '{"Output":[]}', './result/plot.png' => 'fake-png-bytes' } }

        it 'stores them' do
          expect(response).to have_http_status(:created)
          expect(statistical_analyses.first.children.first.attachments.size).to eq 2
        end
      end

      context 'when the zip contains no xlsx, json or png file' do
        let(:zip_entries) { { 'tmp/RtmpAbc/notes.txt' => 'nothing to attach' } }

        it_behaves_like 'a rejected result archive'
      end

      context 'when the zip has more entries than allowed' do
        let(:before_upload) do
          # Referencing the class autoloads it; stub_const on an unloaded name would define an empty module instead.
          -> { stub_const("#{Usecases::Reactions::Variations::StoreStatisticsResult}::MAX_ENTRIES", 2) }
        end

        it_behaves_like 'a rejected result archive'
      end

      context 'when the zip entries are larger than the attachment size limit' do
        let(:before_upload) do
          -> { allow(Rails.configuration.shrine_storage).to receive(:maximum_size).and_return(0) }
        end

        it_behaves_like 'a rejected result archive'
      end

      context 'when attaching the last file fails on the user quota' do
        let(:stored_files) do
          -> { Dir.glob(Shrine.storages[:store].directory.join('**', '*')).select { |path| File.file?(path) } }
        end
        let(:files_before) { stored_files.call }
        # The png comes last, so the xlsx and json are already in the store when it fails.
        let(:before_upload) do
          lambda do
            files_before
            exceed_quota_for_png(times: 1)
          end
        end

        it_behaves_like 'a rejected result archive'

        it 'removes the files already stored for the archive' do
          expect(stored_files.call).to match_array(files_before)
        end

        context 'when OpenStats then retries with the same token' do
          let(:upload_counter) { ThirdPartyAppVariationsHelpers::VARIATIONS_UPLOADS }

          before do
            retry_file = Rack::Test::UploadedFile.new(result_zip.path, 'application/zip')
            post "/api/v1/public/third_party_app_variations/#{token}", params: { file: retry_file }
          end

          it 'stores the result' do
            expect(response).to have_http_status(:created)
            expect(statistical_analyses.count).to eq 1
          end
        end
      end

      context 'when the reaction container has no analyses child' do
        let(:before_upload) do
          -> { reaction.container.children.where(container_type: 'analyses').find_each(&:destroy) }
        end

        it 'creates it and stores the result' do
          expect(response).to have_http_status(:created)
          expect(statistical_analyses.count).to eq 1
        end
      end

      context 'when the result is a valid zip and the user may write' do
        let(:analysis) do
          reaction.reload.container.analyses_container.children
                  .find { |child| child.name == 'Statistical Analysis' }
        end
        let(:dataset) { analysis.children.first }

        it 'status code is 201' do
          expect(response).to have_http_status(:created)
        end

        it 'creates a Statistical Analysis analysis on the reaction' do
          expect(analysis).to be_present
        end

        it 'attaches the workbook, summary and plot under stable filenames' do
          expect(dataset.attachments.map(&:filename)).to contain_exactly(
            'statistical_analysis.xlsx',
            'variations_summary.json',
            'variations_plot_1.png',
          )
        end

        it 'echoes the analysis id and request id' do
          expect(JSON.parse(response.body)).to include(
            'analysis_id' => analysis.id,
            'request_id' => request_id,
          )
        end

        it 'triggers the TPA attachment notification' do
          expect(Message).to have_received(:create_msg_notification)
            .with(hash_including(channel_subject: Channel::SEND_TPA_ATTACHMENT_NOTIFICATION))
        end
      end

      context 'when the echoed request_id does not match the token' do
        let(:upload_params) { { file: uploaded_file, request_id: 'not-the-request-id' } }

        it 'status code is 422' do
          expect(response).to have_http_status(:unprocessable_entity)
        end
      end

      context 'when the echoed id does not match the token' do
        let(:upload_params) { { file: uploaded_file, id: '0' } }

        it 'status code is 422' do
          expect(response).to have_http_status(:unprocessable_entity)
        end
      end

      context 'when the uploaded file is not a valid zip' do
        let(:uploaded_file) do
          file = Tempfile.new(['not_a_zip', '.zip'])
          file.write('this is plainly not a zip archive')
          file.rewind
          Rack::Test::UploadedFile.new(file.path, 'application/zip')
        end

        it 'status code is 422' do
          expect(response).to have_http_status(:unprocessable_entity)
        end
      end

      context 'when the user lacks access to the reaction' do
        let(:collection) { create(:collection, user: create(:person)) }

        it 'status code is 403' do
          expect(response).to have_http_status(:forbidden)
        end
      end

      context 'when the upload counter is exhausted' do
        let(:upload_counter) { -1 }

        it 'status code is 403' do
          expect(response).to have_http_status(:forbidden)
        end
      end

      context 'when no file is uploaded' do
        let(:upload_params) { {} }

        it 'status code is 400' do
          expect(response).to have_http_status(:bad_request)
        end
      end
    end
  end
end
# rubocop:enable RSpec/LetSetup,RSpec/MultipleExpectations,RSpec/NestedGroups,RSpec/MultipleMemoizedHelpers
