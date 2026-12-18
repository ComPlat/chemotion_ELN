# frozen_string_literal: true

describe Chemotion::DeviceDescriptionAPI do
  include_context 'api request authorization context'

  let(:user) { create(:user) }
  let(:collection) { create(:collection, user: user) }
  let(:device_description) { create(:device_description, :with_ontologies, creator: collection.user) }
  let(:device_description2) { create(:device_description, :with_ontologies, creator: collection.user) }
  let(:device_description_collection) do
    create(:collections_device_description, device_description: device_description, collection: collection)
  end
  let(:element_klass) { create(:element_klass, :for_device_descriptions) }
  let(:segment_klass) do
    create(:segment_klass, :with_ontology_properties_template,
           element_klass: element_klass, metadata: { 'element' => { 'tab' => 'detail', 'type' => '' } })
  end

  describe 'GET /api/v1/device_descriptions/' do
    before { device_description_collection }

    let(:params) do
      { collection_id: collection.id }
    end

    it 'fetches device descriptions by collection id' do
      get '/api/v1/device_descriptions/', params: params

      expect(parsed_json_response['device_descriptions'].size).to be(1)
    end

    it 'loads attachments for multiple listed devices in one query' do
      create(:collections_device_description, device_description: device_description2, collection: collection)
      devices = [device_description, device_description2]
      attachments = devices.map do |device|
        create(:attachment, :with_image, attachable: device, created_by: user.id)
      end
      queries = []
      counter = lambda do |*args|
        sql = args.last[:sql]
        queries << sql if sql.match?(/\ASELECT\b/i) && sql.match?(/\bFROM\s+"attachments"/i)
      end

      ActiveRecord::Base.uncached do
        ActiveSupport::Notifications.subscribed(counter, 'sql.active_record') do
          get '/api/v1/device_descriptions/', params: params
        end
      end

      expect(response).to have_http_status(:ok)
      listed_attachments = parsed_json_response.fetch('device_descriptions').flat_map { |device| device['attachments'] }
      expect(listed_attachments.pluck('id')).to match_array(attachments.map(&:id))
      expect(queries.size).to eq(1)
    end

    context 'when collection_id points to a collection shared with the user' do
      let(:shared_collection) do
        create(:collection, user: create(:person)).tap do |c|
          create(:collection_share, collection: c, shared_with: user,
                                    permission_level: CollectionShare.permission_level(:read_elements))
        end
      end
      let(:shared_device_description) do
        create(:device_description, :with_ontologies, creator: shared_collection.user)
      end

      before do
        create(:collections_device_description,
               device_description: shared_device_description, collection: shared_collection)
      end

      it 'returns the device descriptions from the shared collection' do
        get '/api/v1/device_descriptions/', params: { collection_id: shared_collection.id }

        expect(parsed_json_response['device_descriptions'].pluck('id')).to include(shared_device_description.id)
      end
    end
  end

  describe 'POST /api/v1/device_descriptions' do
    let(:device_description_params) { attributes_for(:device_description, collection_id: collection.id) }

    context 'when creating a device description' do
      it 'returns a device description' do
        post '/api/v1/device_descriptions', params: device_description_params

        expect(parsed_json_response['device_description']['short_label']).to include('Dev')
      end

      it 'has taggable_data' do
        post '/api/v1/device_descriptions', params: device_description_params

        expect(parsed_json_response['device_description']['tag']['taggable_data'].size).to be(1)
      end
    end
  end

  describe 'GET /api/v1/device_descriptions/:id' do
    it 'fetches an device description by id' do
      get "/api/v1/device_descriptions/#{device_description.id}"

      expect(parsed_json_response['device_description']['name']).to eql(device_description.name)
    end
  end

  describe 'GET /api/v1/device_descriptions/ontologies' do
    before do
      segment_klass
    end

    context 'when getting ontologies of segments' do
      it 'returns ontology' do
        get '/api/v1/device_descriptions/ontologies'

        expect(parsed_json_response.size).to be(2)
      end
    end
  end

  describe 'device image selection' do
    let(:image_identifier) { '00000000-0000-4000-8000-000000000001' }
    let(:screenshot_identifier) { '00000000-0000-4000-8000-000000000002' }

    it 'persists a Properties image selected before upload alongside ordinary image attachments' do
      post '/api/v1/device_descriptions', params: {
        collection_id: collection.id,
        device_image_identifier: image_identifier,
      }, as: :json
      created_id = parsed_json_response.fetch('device_description').fetch('id')

      post '/api/v1/attachable/update_attachments_attachable', params: {
        attachable_type: 'DeviceDescription',
        attachable_id: created_id,
        attfilesIdentifier: [screenshot_identifier, image_identifier],
        files: [
          Rack::Test::UploadedFile.new(Rails.root.join('spec/fixtures/upload.jpg'), 'image/jpeg'),
          Rack::Test::UploadedFile.new(Rails.root.join('spec/fixtures/upload.png'), 'image/png'),
        ],
      }
      get "/api/v1/device_descriptions/#{created_id}"
      saved = parsed_json_response.fetch('device_description')

      expect(saved['device_image_identifier']).to eq(image_identifier)
      expect(saved.fetch('attachments').pluck('identifier')).to contain_exactly(screenshot_identifier, image_identifier)
      expect(DeviceDescription.find(created_id).device_image_identifier).to eq(image_identifier)
    end

    it 'preserves selection on unrelated edits and allows explicitly clearing it' do
      device_description.update!(device_image_identifier: image_identifier)
      put "/api/v1/device_descriptions/#{device_description.id}", params: { name: 'Updated device' }, as: :json

      expect(parsed_json_response.fetch('device_description')['device_image_identifier']).to eq(image_identifier)
      put "/api/v1/device_descriptions/#{device_description.id}",
          params: { device_image_identifier: nil }, as: :json

      expect(response).to have_http_status(:ok)
      expect(device_description.reload.device_image_identifier).to be_nil
    end

    it 'saves a replacement selection and returns it on reload' do
      device_description.update!(device_image_identifier: image_identifier)
      put "/api/v1/device_descriptions/#{device_description.id}",
          params: { device_image_identifier: screenshot_identifier }, as: :json
      get "/api/v1/device_descriptions/#{device_description.id}"

      expect(response).to have_http_status(:ok)
      expect(parsed_json_response.fetch('device_description')['device_image_identifier']).to eq(screenshot_identifier)
      expect(device_description.reload.device_image_identifier).to eq(screenshot_identifier)
    end

    it 'clears selection on a split that does not copy attachments' do
      device_description.update!(device_image_identifier: image_identifier)

      split = device_description.create_sub_device_description(user, [collection.id])

      expect(split.device_image_identifier).to be_nil
      expect(split.attachments).to be_empty
      expect(device_description.reload.device_image_identifier).to eq(image_identifier)
    end
  end

  describe 'POST /api/v1/device_descriptions/ui_state/' do
    before do
      device_description_collection
    end

    let(:params) do
      {
        ui_state: {
          all: false,
          included_ids: [device_description.id, device_description2.id],
          excluded_ids: [],
          collection_id: collection.id,
        },
        limit: 1,
      }
    end

    it 'fetches only one device description' do
      post '/api/v1/device_descriptions/ui_state/', params: params, as: :json

      expect(parsed_json_response['device_descriptions'].size).to be(1)
    end
  end

  describe 'POST /api/v1/device_descriptions/sub_device_descriptions/' do
    before do
      device_description_collection
    end

    let(:params) do
      {
        ui_state: {
          currentCollectionId: collection.id,
          device_description: {
            all: false,
            included_ids: [device_description.id],
            excluded_ids: [],
          },
        },
      }
    end

    it 'creates a split of selected device description' do
      post '/api/v1/device_descriptions/sub_device_descriptions/', params: params, as: :json

      expect(device_description.reload.children.size).to be(1)
    end

    context 'when the device description has a segment' do
      let(:segment_properties) do
        linked_sample = create(:sample)
        segment_klass.properties_release.deep_dup.tap do |properties|
          fields = properties['layers']['ontology_fields']['fields']
          fields.first['value'] = 'entered value'
          fields << { 'type' => 'drag_sample', 'field' => 'linked_sample', 'position' => 3,
                      'value' => { 'el_id' => linked_sample.id, 'el_label' => linked_sample.short_label } }
          fields << { 'type' => 'upload', 'field' => 'linked_upload', 'position' => 4,
                      'value' => { 'files' => [{ 'aid' => 1, 'uid' => 'parent-file', 'filename' => 'a.txt' }] } }
        end
      end
      let!(:segment) do
        create(:segment, segment_klass: segment_klass, element: device_description, created_by: user.id,
                         properties: segment_properties)
      end

      def field_value(segment, name)
        segment.properties.dig('layers', 'ontology_fields', 'fields').find { |f| f['field'] == name }['value']
      end

      it 'copies the segment with its field values to the split' do
        post '/api/v1/device_descriptions/sub_device_descriptions/', params: params, as: :json

        split_segments = device_description.reload.children.first.segments
        expect(split_segments.map(&:segment_klass_id)).to eq([segment_klass.id])
        expect(split_segments.first.properties.dig('layers', 'ontology_fields', 'fields', 0, 'value'))
          .to eq('entered value')
        expect(device_description.segments.reload).to eq([segment])
      end

      it 'clears linked sample and upload fields on the split' do
        post '/api/v1/device_descriptions/sub_device_descriptions/', params: params, as: :json

        split_segment = device_description.reload.children.first.segments.first
        expect(field_value(split_segment, 'linked_sample')).to eq({})
        expect(field_value(split_segment, 'linked_upload')).to eq({})
      end

      it 'keeps linked sample and upload fields on the parent' do
        post '/api/v1/device_descriptions/sub_device_descriptions/', params: params, as: :json

        expect(field_value(segment.reload, 'linked_sample')['el_id']).to be_present
        expect(field_value(segment, 'linked_upload')['files'].size).to eq(1)
      end
    end

    context 'when the device description has segments of several classes' do
      let(:segment_klasses) do
        [segment_klass,
         create(:segment_klass, :with_ontology_properties_template, element_klass: element_klass, label: 'second')]
      end

      before do
        segment_klasses.each do |klass|
          create(:segment, segment_klass: klass, element: device_description, created_by: user.id,
                           properties: klass.properties_release)
        end
      end

      it 'copies one segment of each class to the split' do
        post '/api/v1/device_descriptions/sub_device_descriptions/', params: params, as: :json

        split_segments = device_description.reload.children.first.segments
        expect(split_segments.map(&:segment_klass_id)).to match_array(segment_klasses.map(&:id))
      end
    end

    context 'when the segment follows a release this instance cannot resolve' do
      let(:imported_release) { segment_klass.properties_release.merge('uuid' => 'imported-release') }

      before do
        create(:segment, segment_klass: segment_klass, element: device_description, created_by: user.id,
                         properties: segment_klass.properties_release.except('klass_uuid'),
                         klass_uuid: 'imported-release', properties_release: imported_release)
      end

      it 'keeps that release on the split' do
        post '/api/v1/device_descriptions/sub_device_descriptions/', params: params, as: :json

        split_segment = device_description.reload.children.first.segments.first
        expect(split_segment.klass_uuid).to eq('imported-release')
        expect(split_segment.properties_release['uuid']).to eq('imported-release')
      end
    end

    context 'when copying a segment fails' do
      let(:params) do
        {
          ui_state: {
            currentCollectionId: collection.id,
            device_description: {
              all: false,
              included_ids: [device_description.id, device_description2.id],
              excluded_ids: [],
            },
          },
        }
      end

      before do
        create(:collections_device_description, device_description: device_description2, collection: collection)
        create(:segment, segment_klass: segment_klass, element: device_description2, created_by: user.id,
                         properties: nil)
      end

      it 'creates no split for any of the selected device descriptions' do
        expect { post '/api/v1/device_descriptions/sub_device_descriptions/', params: params, as: :json }
          .to raise_error(NoMethodError)
        expect(DeviceDescription.where(id: [device_description.id, device_description2.id])
          .flat_map(&:children)).to be_empty
      end
    end

    context 'when the collection is a read-only share' do
      let(:read_only_collection) do
        create(:collection, user: create(:person)).tap do |c|
          create(:collection_share, collection: c, shared_with: user,
                                    permission_level: CollectionShare::PERMISSION_LEVELS[:read_elements])
        end
      end
      let(:shared_device_description) do
        create(:device_description, :with_ontologies, creator: read_only_collection.user)
      end
      let(:params) do
        {
          ui_state: {
            currentCollectionId: read_only_collection.id,
            device_description: {
              all: false,
              included_ids: [shared_device_description.id],
              excluded_ids: [],
            },
          },
        }
      end

      before do
        create(:collections_device_description,
               device_description: shared_device_description, collection: read_only_collection)
      end

      it 'is rejected as unauthorized and creates no sub device description' do
        post '/api/v1/device_descriptions/sub_device_descriptions/', params: params, as: :json

        expect(response).to have_http_status :unauthorized
        expect(shared_device_description.reload.children).to be_empty
      end
    end
  end

  describe 'PUT /api/v1/device_descriptions/:id' do
    context 'when updating an device description' do
      let(:params) do
        {
          name: 'new name',
          short_label: 'CU1-DD1-2',
        }
      end

      it 'returns the updated device description' do
        put "/api/v1/device_descriptions/#{device_description.id}",
            params: device_description.attributes.merge(params), as: :json

        expect(parsed_json_response['device_description']).to include(params.stringify_keys)
      end
    end
  end

  describe 'software and data' do
    let(:software) do
      [
        { 'role' => 'acquisition', 'name' => 'Velox', 'version' => '3.0',
          'installed' => '2026-12-11', 'deactivated' => nil, 'comment' => 'Main PC' },
        { 'role' => 'analysis', 'name' => 'TopSpin', 'version' => '4.5',
          'installed' => nil, 'deactivated' => '2026-12-12', 'comment' => '' },
      ]
    end
    let(:data_fields) do
      {
        'software' => software,
        'remote_service_access' => 'yes',
        'data_formats' => ['Velox (*.emd)', 'TIFF (*.tif)'],
        'data_formats_other' => '*.custom, *.legacy',
        'data_storage_locations' => storage_locations,
        'data_storage_location' => '/data/instrument',
        'data_storage_valid_from' => '2026-12-11T12:15:00+01:00',
        'data_storage_comment' => 'Backed up nightly',
        'instrument_web_page' => 'https://instrument.example',
        'vendor_url' => 'https://vendor.example',
      }
    end
    let(:storage_locations) do
      [
        { 'location' => '/instrument', 'link' => 'https://archive.example/instrument',
          'valid_from' => '2026-12-11T09:30:00.000+00:00' },
        { 'location' => '/backup', 'link' => 'https://archive.example/backup', 'valid_from' => nil },
      ]
    end

    it 'persists and returns all fields on creation and a later read' do
      post '/api/v1/device_descriptions', params: data_fields.merge(collection_id: collection.id), as: :json

      expect(response).to have_http_status(:created)
      created = parsed_json_response.fetch('device_description')
      record = DeviceDescription.find(created.fetch('id'))
      expected = data_fields.merge('data_storage_valid_from' => Time.iso8601('2026-12-11T11:15:00Z'))
      expect(record.attributes).to include(expected)

      get "/api/v1/device_descriptions/#{record.id}"

      fetched = parsed_json_response.fetch('device_description')
      fetched['data_storage_valid_from'] = Time.iso8601(fetched['data_storage_valid_from'])
      expect(fetched).to include(expected)
    end

    ['*.updated', ''].each do |text|
      it "sets other format text to #{text.inspect} without changing the selected formats" do
        device_description.update!(data_fields)

        put "/api/v1/device_descriptions/#{device_description.id}", params: { data_formats_other: text }, as: :json

        expect(response).to have_http_status(:ok)
        expect(device_description.reload.attributes).to include('data_formats_other' => text,
                                                                'data_formats' => data_fields['data_formats'])
        expect(parsed_json_response.dig('device_description', 'data_formats_other')).to eq(text)
      end
    end

    it 'updates, reorders, removes and clears storage rows' do
      device_description.update!(data_storage_locations: storage_locations)
      reordered = storage_locations.reverse
      reordered.first['link'] = 'https://new-archive.example/backup'
      put "/api/v1/device_descriptions/#{device_description.id}",
          params: { data_storage_locations: reordered }, as: :json

      expect(device_description.reload.data_storage_locations).to eq(reordered)

      put "/api/v1/device_descriptions/#{device_description.id}",
          params: { data_storage_locations: [reordered.last] }, as: :json

      expect(device_description.reload.data_storage_locations).to eq([reordered.last])

      put "/api/v1/device_descriptions/#{device_description.id}", params: { data_storage_locations: [] }, as: :json

      expect(device_description.reload.data_storage_locations).to eq([])
    end

    it 'rejects invalid storage timestamps without changing saved rows' do
      device_description.update!(data_storage_locations: storage_locations)
      put "/api/v1/device_descriptions/#{device_description.id}",
          params: { data_storage_locations: [storage_locations.first.merge('valid_from' => 'invalid')] }, as: :json

      expect(response).to have_http_status(:bad_request)
      expect(device_description.reload.data_storage_locations).to eq(storage_locations)
    end

    ['invalid', [nil], ['invalid']].each do |rows|
      it "rejects malformed storage rows #{rows.inspect} without changing saved data" do
        device_description.update!(data_storage_locations: storage_locations)
        put "/api/v1/device_descriptions/#{device_description.id}",
            params: { data_storage_locations: rows }, as: :json

        expect(response).to have_http_status(:bad_request)
        expect(device_description.reload.data_storage_locations).to eq(storage_locations)
      end
    end

    it 'clears a storage timestamp while preserving its location and link' do
      device_description.update!(data_storage_locations: storage_locations)
      cleared = storage_locations.first.merge('valid_from' => '')
      put "/api/v1/device_descriptions/#{device_description.id}",
          params: { data_storage_locations: [cleared] }, as: :json

      expect(response).to have_http_status(:ok)
      expect(device_description.reload.data_storage_locations).to eq([cleared.merge('valid_from' => nil)])
    end

    %w[software data_formats data_storage_locations].each do |field|
      context "when #{field} is explicitly null" do
        it 'rejects creation without creating a device' do
          expect do
            post '/api/v1/device_descriptions', params: { collection_id: collection.id, field => nil }, as: :json
          end.not_to change(DeviceDescription, :count)

          expect(response).to have_http_status(:bad_request)
          expect(parsed_json_response.fetch('error')).to include(field)
        end

        it 'rejects updates without changing the saved arrays' do
          device_description.update!(data_fields)

          put "/api/v1/device_descriptions/#{device_description.id}", params: { field => nil }, as: :json

          expect(response).to have_http_status(:bad_request)
          expect(parsed_json_response.fetch('error')).to include(field)
          expect(device_description.reload.attributes).to include(
            data_fields.slice('software', 'data_formats', 'data_storage_locations'),
          )
        end
      end
    end

    it 'preserves saved arrays when an update omits all three fields' do
      device_description.update!(data_fields)

      put "/api/v1/device_descriptions/#{device_description.id}", params: { name: 'Updated device' }, as: :json

      expect(response).to have_http_status(:ok)
      expect(device_description.reload.attributes).to include(
        data_fields.slice('software', 'data_formats', 'data_storage_locations'),
      )
      expect(device_description.name).to eq('Updated device')
    end

    it 'updates, reorders and removes rows without changing the independent legacy fields' do
      device_description.update!(software: software, application_name: 'Legacy control', application_version: '1.2',
                                 vendor_url: 'https://vendor.example')
      reordered = software.reverse
      reordered.first['comment'] = 'Updated analysis PC'
      put "/api/v1/device_descriptions/#{device_description.id}", params: { software: reordered }, as: :json

      expect(response).to have_http_status(:ok)
      expect(device_description.reload.attributes).to include('software' => reordered,
                                                              'application_name' => 'Legacy control',
                                                              'application_version' => '1.2',
                                                              'vendor_url' => 'https://vendor.example')

      put "/api/v1/device_descriptions/#{device_description.id}", params: { software: [reordered.last] }, as: :json

      expect(device_description.reload.attributes).to include('software' => [reordered.last],
                                                              'application_name' => 'Legacy control',
                                                              'application_version' => '1.2',
                                                              'vendor_url' => 'https://vendor.example')
    end

    it 'keeps software empty when creation supplies only the three legacy fields' do
      post '/api/v1/device_descriptions', params: {
        collection_id: collection.id, application_name: 'Legacy control', application_version: '1.2',
        vendor_url: 'https://vendor.example'
      }, as: :json

      expect(response).to have_http_status(:created)
      record = DeviceDescription.find(parsed_json_response.dig('device_description', 'id'))
      expect(record.attributes).to include(
        'software' => [],
        'application_name' => 'Legacy control',
        'application_version' => '1.2',
        'vendor_url' => 'https://vendor.example',
      )
    end

    it 'updates legacy values without changing existing software rows' do
      device_description.update!(software: software)

      put "/api/v1/device_descriptions/#{device_description.id}", params: {
        application_name: 'Updated legacy control', application_version: '9.0',
        vendor_url: 'https://legacy.example'
      }, as: :json

      expect(response).to have_http_status(:ok)
      expect(device_description.reload.attributes).to include(
        'software' => software,
        'application_name' => 'Updated legacy control',
        'application_version' => '9.0',
        'vendor_url' => 'https://legacy.example',
      )
    end

    it 'persists software rows and legacy values independently when both are supplied' do
      post '/api/v1/device_descriptions', params: {
        collection_id: collection.id, software: software, application_name: 'Old application',
        application_version: '9.0', vendor_url: 'https://legacy.example'
      }, as: :json

      expect(response).to have_http_status(:created)
      expect(parsed_json_response.fetch('device_description')).to include(
        'software' => software,
        'application_name' => 'Old application',
        'application_version' => '9.0',
        'vendor_url' => 'https://legacy.example',
      )
    end

    it 'keeps explicitly empty software even when legacy application values are supplied' do
      post '/api/v1/device_descriptions', params: {
        collection_id: collection.id, software: [], application_name: 'Old application'
      }, as: :json

      expect(response).to have_http_status(:created)
      expect(parsed_json_response.dig('device_description', 'software')).to eq([])
    end

    it 'does not restore cleared software when splitting an existing legacy device' do
      device_description_collection
      device_description.update!(application_name: 'Old application', software: [])
      split = device_description.create_sub_device_description(user, [collection.id])

      expect(split.software).to eq([])
    end

    it 'clears dates, remote access, formats and every software row' do
      device_description.update!(
        data_fields.merge('application_name' => 'Legacy control', 'application_version' => '1.2'),
      )
      put "/api/v1/device_descriptions/#{device_description.id}", params: {
        software: [software.first.merge('installed' => '', 'deactivated' => '')],
        data_storage_valid_from: '', remote_service_access: '', data_formats: []
      }, as: :json

      record = device_description.reload
      expect(record.software.first).to include('installed' => nil, 'deactivated' => nil)
      expect(record.attributes).to include('data_storage_valid_from' => nil,
                                           'remote_service_access' => '', 'data_formats' => [])

      put "/api/v1/device_descriptions/#{record.id}", params: { software: [] }, as: :json

      expect(record.reload.attributes).to include(
        'software' => [],
        'application_name' => 'Legacy control',
        'application_version' => '1.2',
        'vendor_url' => 'https://vendor.example',
      )
    end

    it 'includes the data in collection list responses' do
      device_description_collection
      device_description.update!(data_fields)
      get '/api/v1/device_descriptions', params: { collection_id: collection.id }

      listed = parsed_json_response.fetch('device_descriptions').find { |item| item['id'] == device_description.id }
      expect(listed).to include(data_fields.except('data_storage_valid_from'))
    end

    it 'rejects invalid dates without changing the saved rows' do
      device_description.update!(software: software)
      put "/api/v1/device_descriptions/#{device_description.id}",
          params: { software: [software.first.merge('installed' => 'invalid')] }, as: :json

      expect(response).to have_http_status(:bad_request)
      expect(device_description.reload.software).to eq(software)
    end

    it 'rejects remote service access values outside yes, no and empty' do
      put "/api/v1/device_descriptions/#{device_description.id}",
          params: { remote_service_access: 'sometimes' }, as: :json

      expect(response).to have_http_status(:bad_request)
      expect(device_description.reload.remote_service_access).to be_nil
    end

    it 'does not let a read-only share change software or storage fields' do
      owner = create(:person)
      shared_collection = create(:collection, user: owner)
      shared_device = create(:device_description, creator: owner)
      create(:collections_device_description, device_description: shared_device, collection: shared_collection)
      create(:collection_share, collection: shared_collection, shared_with: user,
                                permission_level: CollectionShare.permission_level(:read_elements))

      put "/api/v1/device_descriptions/#{shared_device.id}", params: data_fields, as: :json

      expect(response).to have_http_status(:unauthorized)
      expect(shared_device.reload.attributes).to include('software' => [], 'data_storage_locations' => [],
                                                         'data_storage_location' => nil)
    end
  end

  describe 'DELETE /api/v1/device_descriptions/:id' do
    it 'deletes a device description' do
      delete "/api/v1/device_descriptions/#{device_description.id}"

      expect(parsed_json_response).to include('deleted' => device_description.id)
    end
  end
end
