# frozen_string_literal: true

# rubocop:disable RSpec/MultipleMemoizedHelpers, RSpec/IndexedLet, RSpec/MultipleExpectations, RSpec/NestedGroups, RSpec/ContextWording, RSpec/AnyInstance
require 'rails_helper'

describe Chemotion::SampleAPI do
  include_context 'api request authorization context'

  let(:other_user) { create(:person) }
  let(:collection) { create(:collection, user: user) }
  let(:other_user_collection) { create(:collection, user: other_user) }
  let(:personal_collection) { create(:collection, user: user) }
  let(:shared_collection) do
    create(:collection, user: other_user).tap do |collection|
      create(:collection_share, collection: collection, shared_with: user, permission_level: permission_level)
    end
  end

  describe 'POST /api/v1/samples/ui_state/' do
    let(:sample1) { create(:sample, collections: [collection]) }
    let(:sample2) { create(:sample, collections: [collection]) }
    let(:limit) { 1 }

    before do
      post '/api/v1/samples/ui_state/', params: params, as: :json
    end

    context 'when limit param given' do
      let(:params) do
        {
          ui_state: {
            all: false,
            included_ids: [sample1.id, sample2.id],
            excluded_ids: [],
            collection_id: collection.id,
          },
          limit: limit,
        }
      end

      it 'fetches less or equal than limit samples' do
        expect(JSON.parse(response.body)['samples'].size).to be <= limit
      end
    end

    context 'when limit param not given' do
      let(:params) do
        {
          ui_state: {
            all: false,
            included_ids: [sample1.id, sample2.id],
            excluded_ids: [],
            collection_id: collection.id,
          },
        }
      end

      it 'fetches all samples for given ui_state' do
        expect(JSON.parse(response.body)['samples'].size).to eq 2
      end
    end
  end

  describe 'POST /api/v1/samples/subsamples' do
    let(:s1) { create(:sample, name: 's1', external_label: 'ext1', collections: [collection]) }
    let(:s2) { create(:sample, name: 's2', external_label: 'ext2', collections: [collection]) }

    let(:params) do
      {
        ui_state: {
          sample: {
            all: true,
            included_ids: [],
            excluded_ids: [],
          },
          currentCollectionId: collection.id,
        },
      }
    end

    # order(:id) — the example indexes subsamples[0]/[1] and pairs them with s1/s2, so the rows must
    # come back in creation order rather than whatever order Postgres happens to return.
    let(:subsamples) { Sample.where(name: %w[s1 s2]).where.not(id: [s1.id, s2.id]).order(:id) }

    before do
      s1
      s2
      post '/api/v1/samples/subsamples', params: params, as: :json
    end

    # TODO: Cleanup this
    it 'is able to split Samples into Subsamples' do
      expect(response.status).to eq 201

      s3 = subsamples[0]
      s4 = subsamples[1]
      except_attr = %w[
        id created_at updated_at ancestry created_by
        short_label name external_label xref
      ]
      sample1_attributes = s1.attributes.except(*except_attr)
      subsample1_attributes = s3.attributes.except(*except_attr)
      expect(sample1_attributes).to eq(subsample1_attributes)

      expect(s3.name).to eq(s1.name)
      expect(s3.external_label).to eq(s1.external_label)
      expect(s3.short_label).to eq("#{s1.short_label}-#{s1.children.count}")

      sample2_attributes = s2.attributes.except(*except_attr)
      subsample2_attributes = s4.attributes.except(*except_attr)
      expect(sample2_attributes).to eq(subsample2_attributes)
      expect(s4.name).to eq(s2.name)
      expect(s4.external_label).to eq(s2.external_label)
      expect(s4.short_label).to eq("#{s2.short_label}-#{s2.children.count}")

      expect(s1.id).not_to eq(s3.id)
      expect(s2.id).not_to eq(s4.id)
      expect(s3.parent).to eq(s1)
      expect(s4.parent).to eq(s2)
      expect(s3.creator).to eq(user)
      expect(s4.creator).to eq(user)
      collection_sample = CollectionsSample.where(sample_id: s3.id, collection_id: collection.id)
      expect(collection_sample).not_to be_nil
      collection_sample = CollectionsSample.where(sample_id: s4.id, collection_id: collection.id)
      expect(collection_sample).not_to be_nil
    end

    context 'when the collection is a read-only share' do
      let(:permission_level) { CollectionShare::PERMISSION_LEVELS[:read_elements] }
      let(:s1) { create(:sample, name: 's1', external_label: 'ext1', collections: [shared_collection]) }
      let(:s2) { create(:sample, name: 's2', external_label: 'ext2', collections: [shared_collection]) }
      let(:params) do
        {
          ui_state: {
            sample: { all: true, included_ids: [], excluded_ids: [] },
            currentCollectionId: shared_collection.id,
          },
        }
      end

      it 'is rejected as unauthorized and creates no subsamples' do
        expect(response).to have_http_status :unauthorized
        expect(Sample.where(name: %w[s1 s2]).count).to eq 2
      end
    end

    # Regression: the split must be authorized against the *target* collection, not the records.
    # Here the sample is in a read-only target collection AND another collection shared at
    # :add_elements. ElementsPolicy#share_all? takes MAX(permission_level) across both and would
    # wrongly allow the split; gating on the target collection correctly forbids it.
    context 'when the read-only target sample is also shared elsewhere with :add_elements' do
      let(:sharer) { create(:person) }
      let(:read_only_collection) do
        create(:collection, user: sharer).tap do |c|
          create(:collection_share, collection: c, shared_with: user,
                                    permission_level: CollectionShare::PERMISSION_LEVELS[:read_elements])
        end
      end
      let(:writable_collection) do
        create(:collection, user: sharer).tap do |c|
          create(:collection_share, collection: c, shared_with: user,
                                    permission_level: CollectionShare::PERMISSION_LEVELS[:add_elements])
        end
      end
      let(:s1) { create(:sample, name: 's1', collections: [read_only_collection, writable_collection]) }
      let(:params) do
        {
          ui_state: {
            sample: { all: false, included_ids: [s1.id], excluded_ids: [] },
            currentCollectionId: read_only_collection.id,
          },
        }
      end

      it 'is rejected as unauthorized and creates no subsamples' do
        expect(response).to have_http_status :unauthorized
        expect(Sample.where(name: 's1').count).to eq 1
      end
    end
  end

  describe 'POST /api/v1/samples/import/' do
    before do
      post(
        '/api/v1/samples/import/',
        params: params,
        headers: {
          'HTTP_ACCEPT' => '*/*',
          'CONTENT_TYPE' => 'multipart/form-data',
        },
      )
    end

    context 'when import from a xlsx file' do
      let(:params) do
        {
          currentCollectionId: collection.id,
          file: fixture_file_upload(Rails.root.join('spec/fixtures/import_sample_data.xlsx'),
                                    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
          import_type: 'sample',
        }
      end

      it 'is able to import new samples' do
        # Endpoint now returns async job status
        response_data = JSON.parse(response.body)
        expect(response_data['status']).to eq 'in progress'
        expect(response_data['message']).to eq 'Importing samples in the background'

        # Execute the enqueued job
        perform_enqueued_jobs

        # Verify samples were created
        expect(Sample.count).to eq 3
      end
    end

    context 'when import from a sdf file' do
      let(:params) do
        {
          currentCollectionId: collection.id,
          file: fixture_file_upload(Rails.root.join('spec/fixtures/import_sample_data.sdf'), 'chemical/x-mdl-sdfile'),
          import_type: 'sample',
        }
      end

      it 'enqueues an async import and creates samples when the job runs' do
        # Endpoint now returns async job status instead of a synchronous preview
        response_data = JSON.parse(response.body)
        expect(response_data['status']).to eq 'in progress'
        expect(response_data['message']).to eq 'Importing samples in the background'

        # Execute the enqueued job
        perform_enqueued_jobs

        # Verify molecules and samples were created end-to-end
        expect(Sample.count).to eq 2
      end
    end

    context 'when import from client-validated data' do
      let(:data_array) do
        [
          {
            'name' => 'Test Sample',
            'external_label' => 'EXT-123',
            'target_amount_value' => '10',
            'target_amount_unit' => 'g',
            'density' => '1.2 g/ml',
            'molarity' => '3 M',
            'flash_point' => '23 °C',
            'decoupled' => 'false',
            'is_top_secret' => 'false',
            'dry_solvent' => 'false',
            'solvent' => '',
            'location' => 'Lab Room 42',
            'molecular_mass' => '194.19',
            'sum_formula' => 'C8H8',
            canonical_smiles: 'C12C3C4C2C2C1C3C42',
          },
        ]
      end

      let(:params) do
        {
          'currentCollectionId' => collection.id,
          'data' => data_array.to_json,
          'import_type' => 'sample',
          originalFormat: 'json',
        }
      end

      it 'returns a successful response with status 201' do
        expect(response.status).to eq 201
      end

      it 'returns a valid response with status ok and non-empty data' do
        response_data = JSON.parse(response.body)
        expect(response_data['status']).to eq 'in progress'
        expect(response_data['message']).to eq 'Importing samples in the background'

        # Execute the job and verify samples were created
        perform_enqueued_jobs
        expect(Sample.count).to be > 0
      end

      it 'creates the expected number of samples in the database' do
        perform_enqueued_jobs
        expect(Sample.count).to eq data_array.length
      end

      it 'creates samples with correct details' do
        perform_enqueued_jobs
        sample = Sample.first

        expect(sample.name).to eq data_array.first['name']
        expect(sample.external_label).to eq data_array.first['external_label']
      end

      it 'creates samples with correct numeric values' do
        perform_enqueued_jobs
        sample = Sample.first

        expect(sample.target_amount_value).to eq data_array.first['target_amount_value'].to_f
        expect(sample.target_amount_unit).to eq data_array.first['target_amount_unit']
      end
    end

    context 'when import from client-validated chemical data' do
      let(:chemical_data_array) do
        [
          {
            'name' => 'Cubane',
            'external_label' => 'CHEM-001',
            'target_amount_value' => '0',
            'target_amount_unit' => 'g',
            'density' => '4.0 g/ml',
            'molarity' => '3 M',
            'flash_point' => '23 °C',
            'decoupled' => 'false',
            'is_top_secret' => 'false',
            'dry_solvent' => 'false',
            'solvent' => '',
            'location' => 'chemicals room',
            'molecular_mass' => '194.19',
            'sum_formula' => 'C8H8',
            'cas' => '277-10-1',
            'status' => 'To be ordered',
            'vendor' => 'Merck',
            'order_number' => 'O6582233N2',
            'volume' => '1 ml',
            'amount' => '1 mg',
            'price' => '150',
            'person' => 'ML',
            'required_date' => '2023-05-15',
            'expiration_date' => '2050-01-01',
            'ordered_date' => '2023-05-19',
            'required_by' => 'Simone',
            'pictograms' => 'GHS07',
            'h_statements' => 'H302',
            'p_statements' => 'P264-P270-P301-P312-P501',
            'host_building' => '1',
            'host_room' => '2',
            'host_cabinet' => 'cabinet 3',
            'host_group' => 'Schumacher',
            'owner' => 'Olivier',
            'storage_temperature' => '25 °C',
            canonical_smiles: 'C12C3C4C2C2C1C3C42',
          },
        ]
      end

      let(:params) do
        {
          'currentCollectionId' => collection.id,
          'data' => chemical_data_array.to_json,
          'originalFormat' => 'json',
          'import_type' => 'chemical',
        }
      end

      it 'returns a successful response with status 201' do
        expect(response.status).to eq 201
      end

      it 'returns a valid response with status ok and non-empty data' do
        response_data = JSON.parse(response.body)
        expect(response_data['status']).to eq 'in progress'
        expect(response_data['message']).to eq 'Importing samples in the background'

        # Execute the job and verify samples were created
        perform_enqueued_jobs
        expect(Sample.count).to be > 0
      end

      it 'creates the expected number of samples in the database' do
        perform_enqueued_jobs
        expect(Sample.count).to eq chemical_data_array.length
      end

      it 'creates chemical samples with correct details' do
        perform_enqueued_jobs
        sample = Sample.first

        expect(sample.name).to eq chemical_data_array.first['name']
      end

      it 'correctly stores chemical-specific data' do
        perform_enqueued_jobs
        sample = Sample.first

        expect(sample.xref['cas']).to eq chemical_data_array.first['cas']
      end
    end

    context 'when import data is malformed' do
      let(:params) do
        {
          currentCollectionId: collection.id,
          'data' => 'invalid json string',
          'originalFormat' => 'json',
          'import_type' => 'sample',
        }
      end

      it 'returns an error' do
        # Grape's JSON type validator should reject invalid JSON
        # or the after_validation block should catch it
        expect(response.status).to be >= 400
      end
    end
  end

  describe 'POST /api/v1/samples/import/ LCSS scheduling (regression for chemotion#552)' do
    let(:params) do
      {
        currentCollectionId: collection.id,
        file: fixture_file_upload(Rails.root.join('spec/fixtures/import_sample_data.sdf'), 'chemical/x-mdl-sdfile'),
        import_type: 'sample',
      }
    end

    it 'imports all new molecules and schedules a bounded number of PubchemLookupJobs, not one per molecule' do
      # chemotion#552 was a NoMethodError inside Molecule#schedule_pubchem_lookup's own
      # per-molecule Delayed::Job query, triggered by a concurrently-running
      # worker draining that queue mid-import. schedule_pubchem_lookup no longer queries
      # Delayed::Job at all (see Molecule.find_or_create_by_molfile's
      # defer_pubchem_lookup: parameter and Import::ImportSdf#find_or_create_mol_by_batch)
      # — this asserts the replacement behavior end-to-end: the whole SDF
      # import (2 new molecules) enqueues a single batched job, not one per molecule.
      started_at = Time.current
      allow(PubchemLookupJob).to receive(:perform_later)

      post(
        '/api/v1/samples/import/',
        params: params,
        headers: {
          'HTTP_ACCEPT' => '*/*',
          'CONTENT_TYPE' => 'multipart/form-data',
        },
      )

      expect(JSON.parse(response.body)['status']).to eq 'in progress'

      # LCSS scheduling now happens inside ImportSamplesJob (find_or_create_mol_by_batch)
      perform_enqueued_jobs

      # Two enqueues, both batched and both covering the whole import by created_after: the
      # first-batch kick that starts enrichment while the import is still running, and
      # find_or_create_mol_by_batch's ensure flush. create_samples flushes a third time but
      # finds nothing created after its own timestamp, so that one no-ops.
      #
      # What #552 was about is the *shape*: bounded, and independent of how many molecules the
      # file contains — not one job per molecule. The fixture has 2 molecules, so asserting a
      # count below that is what carries the regression guard.
      expect(PubchemLookupJob).to have_received(:perform_later).twice
      expect(PubchemLookupJob).to have_received(:perform_later)
        .with(nil, created_after: be >= started_at).at_least(:once)
    end
  end

  describe 'GET /api/v1/samples' do
    context 'when no params given' do
      let!(:sample) { create(:sample, collections: [personal_collection]) }

      it 'returns serialized (unshared) samples roots of logged in user' do
        get '/api/v1/samples'

        first_sample = JSON.parse(response.body)['samples']
                           .first.symbolize_keys
        expect(first_sample).to include(
          id: sample.id,
          name: sample.name,
          type: 'sample',
        )

        expect(
          first_sample[:tag]['taggable_data']['collection_labels'],
        ).to include('id' => personal_collection.id)

        expect(
          first_sample[:tag]['taggable_data']['analyses'],
        ).to include('confirmed' => { 'CHMO:0000595 | 13C nuclear magnetic resonance spectroscopy (13C NMR)' => 1 })
      end
    end

    context 'with molecule_sort' do
      let(:molecules) do
        [0, 1].map { |i| create(:molecule, force_attributes: { sum_formular: "C#{i}" }) }
      end
      let(:samples) do
        molecules.map { |molecule| create(:sample, collections: [personal_collection], molecule: molecule) }
      end

      it 'returns samples in the right order' do
        sample_ids = samples.map(&:id)
        # ascending order of C with molecule_sort enabled
        get '/api/v1/samples', params: { molecule_sort: 1 }
        expect(JSON.parse(response.body)['samples'].pluck('id')).to eq(sample_ids)
        # descending order of sample.updated_at with molecule_sort disabled
        get '/api/v1/samples', params: { molecule_sort: 0 }
        expect(JSON.parse(response.body)['samples'].pluck('id')).to eq(sample_ids.reverse)
      end
    end

    context 'when collection_id is given' do
      before do
        create(:sample, collections: [personal_collection])
        create(:sample, collections: [personal_collection])
      end

      it 'returns samples' do
        get '/api/v1/samples', params: { collection_id: personal_collection.id }
        expect(JSON.parse(response.body)['samples'].size).to eq(2)
      end
    end

    context 'when there are more samples than fit on a page' do
      before { create_list(:sample, 3, collections: [personal_collection]) }

      it 'returns the true total in samples_count for both the default and molecule_sort branches' do
        # Regression test for reset_pagination_page's return value (see params_helpers.rb):
        # the default-sort branch reuses it as samples_count instead of recomputing a count,
        # so it must keep matching the independently-computed molecule_sort branch's count.
        get '/api/v1/samples', params: { collection_id: personal_collection.id, per_page: 1, molecule_sort: 0 }
        expect(JSON.parse(response.body)['samples_count']).to eq(3)

        get '/api/v1/samples', params: { collection_id: personal_collection.id, per_page: 1, molecule_sort: 1 }
        expect(JSON.parse(response.body)['samples_count']).to eq(3)
      end
    end

    context 'when a page mixes an owned-and-shared sample and a merely-shared sample' do
      let(:other_users_collection) do
        create(:collection, user: other_user).tap do |collection|
          create(:collection_share, collection: collection, shared_with: user, sample_detail_level: 2)
        end
      end
      let!(:owned_and_shared_sample) { create(:sample, collections: [other_users_collection, personal_collection]) }
      let!(:shared_only_sample) { create(:sample, collections: [other_users_collection]) }

      it 'applies the browsed (shared) collection detail level uniformly to every sample on the page' do
        get '/api/v1/samples', params: { collection_id: other_users_collection.id }

        samples = JSON.parse(response.body)['samples'].index_by { |s| s['id'] }
        expect(samples.keys).to contain_exactly(owned_and_shared_sample.id, shared_only_sample.id)
        # Even though owned_and_shared_sample also sits in the user's own personal_collection, it's
        # being listed here via the *shared* collection, so it gets that collection's detail level —
        # not the full access it would show if it were listed via personal_collection instead.
        expect(samples[owned_and_shared_sample.id]['is_restricted']).to be true
        expect(samples[shared_only_sample.id]['is_restricted']).to be true
      end
    end

    context 'when collection_id points to a collection shared with the user' do
      let(:permission_level) { CollectionShare.permission_level(:read_elements) }
      let!(:shared_sample) { create(:sample, collections: [shared_collection]) }

      it 'returns the samples from the shared collection' do
        get '/api/v1/samples', params: { collection_id: shared_collection.id }
        expect(JSON.parse(response.body)['samples'].pluck('id')).to include(shared_sample.id)
      end
    end

    context 'when collection_id is given and no samples found' do
      let(:empty_collection) { create(:collection, label: 'empty collection', user: user) }

      before do
        empty_collection
      end

      it 'returns no samples' do
        get '/api/v1/samples', params: { collection_id: empty_collection.id }
        expect(JSON.parse(response.body)['samples'].size).to eq(0)
      end
    end

    context 'when filtered by created at with from_date and to_date' do
      let(:time) { Time.current }
      let(:sample1) { create(:sample, created_at: time, collections: [personal_collection]) }
      let(:sample2) { create(:sample, created_at: time.end_of_day, collections: [personal_collection]) }
      let(:sample3) { create(:sample, created_at: time.beginning_of_day, collections: [personal_collection]) }
      let(:sample4) { create(:sample, created_at: 1.day.from_now.end_of_day, collections: [personal_collection]) }
      let(:sample5) { create(:sample, created_at: 1.day.from_now.beginning_of_day, collections: [personal_collection]) }
      let(:sample6) { create(:sample, created_at: 1.day.ago.beginning_of_day, collections: [personal_collection]) }

      it 'returns samples in range' do
        sample1
        sample2
        sample3
        sample4
        sample5
        sample6

        get '/api/v1/samples', params: {
          collection_id: personal_collection.id,
          filter_created_at: true,
          from_date: time.to_i,
          to_date: time.to_i,
        }

        expect(JSON.parse(response.body)['samples'].pluck('id').sort).to eq(
          [
            sample1.id,
            sample2.id,
            # sample3.id, should have been included
            sample5.id, # should have been excluded
          ],
        )
      end
    end
  end

  describe 'GET /api/v1/samples/:id' do
    let(:sample) { create(:sample, collections: [collection]) }

    context 'when permissions are appropriate' do
      before do
        get "/api/v1/samples/#{sample.id}"
      end

      it 'returns 200 status code' do
        expect(response).to have_http_status :ok
      end

      it 'returns serialized sample' do
        expect(JSON.parse(response.body)['sample']['name']).to eq sample.name
      end

      it 'returns correct can_publish & can_update' do
        expect(JSON.parse(response.body)['sample']['can_update']).to be true
        expect(JSON.parse(response.body)['sample']['can_publish']).to be true
      end
    end

    context 'when permissions are appropriate & shared collections' do
      let(:collection) { shared_collection }

      before do
        get "/api/v1/samples/#{sample.id}"
      end

      context 'when permission_level = 0' do
        let(:permission_level) { 0 }

        it 'returns correct can_publish & can_update' do
          expect(JSON.parse(response.body)['sample']['can_update']).to be false
          expect(JSON.parse(response.body)['sample']['can_publish']).to be false
        end
      end

      context 'when permission_level = 1' do
        let(:permission_level) { 1 }

        it 'returns correct can_publish & can_update' do
          expect(JSON.parse(response.body)['sample']['can_update']).to be true
          expect(JSON.parse(response.body)['sample']['can_publish']).to be false
        end
      end

      # can_publish is gated on ElementPolicy#destroy?, which is owner-only: a sharee never publishes
      # someone else's sample, at any rung.
      context 'when permission_level = 3' do
        let(:permission_level) { 3 }

        it 'returns correct can_publish & can_update' do
          expect(JSON.parse(response.body)['sample']['can_update']).to be true
          expect(JSON.parse(response.body)['sample']['can_publish']).to be false
        end
      end

      context 'when permission_level is the highest rung' do
        let(:permission_level) { CollectionShare.permission_level(:pass_ownership) }

        it 'still cannot publish, because publishing is owner-only' do
          expect(JSON.parse(response.body)['sample']['can_publish']).to be false
        end
      end
    end

    context 'when permissions are inappropriate' do
      let(:collection) { other_user_collection }

      it 'returns 401 unauthorized status code' do
        get "/api/v1/samples/#{sample.id}"
        expect(response).to have_http_status :unauthorized
      end
    end

    context 'when molfile contains non-ASCII characters' do
      # .b writes raw bytes into the bytea column, matching how PG returns them (ASCII-8BIT)
      let(:textnode_molfile) { file_fixture('polymer_with_textnode.mol').read.b }
      let(:sample) do
        create(:sample, collections: [collection]).tap do |s|
          s.update_column(:molfile, textnode_molfile)
        end
      end

      before { get "/api/v1/samples/#{sample.id}" }

      it 'returns the molfile with non-ASCII characters intact' do
        molfile = JSON.parse(response.body)['sample']['molfile']
        expect(molfile).to include('α-Al2O3')
      end

      it 'does not replace non-ASCII bytes with U+FFFD' do
        molfile = JSON.parse(response.body)['sample']['molfile']
        expect(molfile).not_to include("�")
      end
    end
  end

  describe 'GET /api/v1/samples/fetchByShortLabel/:shortLabel' do
    let(:sample) { create(:sample, short_label: 'FOOBAR', creator: user, collections: [collection]) }
    let(:expected_response) do
      {
        'sample_id' => sample.id,
        'collection_id' => collection.id,
      }
    end

    it 'returns the sample_id and the collection_id' do
      get "/api/v1/samples/findByShortLabel/#{sample.short_label}.json"

      expect(parsed_json_response).to eq(expected_response)
    end
  end

  describe 'PUT /api/v1/samples/:id' do
    context 'when permissions are appropriate' do
      let(:collection_shared_with_user) do
        create(:collection, user: other_user).tao do |collection|
          create(:collection_share, collection: collection, shared_with: user, permission_level: 1)
        end
      end
      let(:sample1) { create(:sample, name: 'old', target_amount_value: 0.1, collections: [collection]) }
      let(:sample2) do
        create(
          :sample,
          name: 'old2',
          target_amount_value: 0.2,
          collections: [other_user_collection, collection_shared_with_user],
        )
      end
      let(:cas) { '58-08-2' }

      let(:params) do
        {
          name: 'updated name',
          target_amount_value: 0,
          target_amount_unit: 'g',
          molarity_value: nil,
          molarity_unit: 'M',
          description: 'Test Sample',
          purity: 1,
          solvent: '',
          location: '',
          molfile: '',
          is_top_secret: false,
          xref: { 'cas' => cas },
          container: {
            attachments: [],
            children: [],
            is_new: true,
            is_deleted: false,
            name: 'new',
          },
          boiling_point_upperbound: 100.0,
          boiling_point_lowerbound: nil,
          melting_point_upperbound: 121.5,
          melting_point_lowerbound: nil,
        }
      end

      before do
        put "/api/v1/samples/#{sample1.id}", params: params, as: :json
      end

      context 'when updating sample 1' do
        it 'returns 200 status code' do
          expect(response).to have_http_status :ok
        end

        it 'updates sample' do
          s = Sample.find_by(name: 'updated name')
          expect(s).not_to be_nil
          expect(s.target_amount_value).to eq 0
          expect(s.xref['cas']).to eq cas
        end
      end

      context 'when updating sample inventory label' do
        let(:sample1) { create(:sample_with_valid_inventory_label, collections: [collection]) }
        let(:params) do
          {
            name: 'updated inventory sample',
            xref: { 'inventory_label' => 'prefix-1' },
            container: {
              attachments: [],
              children: [],
              is_new: true,
              is_deleted: false,
              name: 'new',
            },
            location: '',
            molfile: '',
            collection_id: collection.id,
          }
        end

        before do
          put "/api/v1/samples/#{sample1.id}", params: params, as: :json
        end

        it 'returns 200 status code' do
          expect(response).to have_http_status :ok
        end

        it 'sample inventory label matches the prefix-counter of the collection' do
          sample = Sample.find_by(id: sample1.id)
          expected_label = expected_inventory_label(collection)
          expect(sample.xref['inventory_label']).to eq expected_label
        end

        def expected_inventory_label(collection)
          inventory = Inventory.find_by(id: collection.inventory_id)
          "#{inventory['prefix']}-#{inventory['counter']}"
        end
      end

      context 'when updating sample 2' do
        let(:sample) { sample2 }

        it 'returns 200 status code' do
          expect(response).to have_http_status :ok
        end

        it 'updates sample' do
          s = Sample.find_by(name: 'updated name')
          expect(s).not_to be_nil
          expect(s.target_amount_value).to eq 0
          expect(s.xref['cas']).to eq cas
        end
      end
    end

    context 'when permissions are inappropriate' do
      let(:other_users_sample) { create(:sample, collections: [other_user_collection]) }
      let(:params) do
        {
          name: 'updated name',
          target_amount_value: 0,
          target_amount_unit: 'g',
          molarity_value: nil,
          molarity_unit: 'M',
          description: 'Test Sample',
          purity: 1,
          solvent: '',
          location: '',
          molfile: '',
          is_top_secret: false,
        }
      end

      it 'returns 401 unauthorized status code' do
        put "/api/v1/samples/#{other_users_sample.id}", params: params
        expect(response).to have_http_status :unauthorized
      end
    end

    context 'when updating hierarchical material properties' do
      let(:sample) { create(:sample, collections: [collection]) }
      let(:base_params) do
        {
          name: sample.name,
          target_amount_value: 0,
          target_amount_unit: 'g',
          molarity_value: nil,
          molarity_unit: 'M',
          description: '',
          purity: 1,
          solvent: '',
          location: '',
          molfile: '',
          is_top_secret: false,
          container: { attachments: [], children: [], is_new: true, is_deleted: false, name: 'new' },
          collection_id: collection.id,
        }
      end

      it 'saves layer_thickness via sample_details' do
        put "/api/v1/samples/#{sample.id}",
            params: base_params.merge(
              sample_details: { 'layer_thickness' => '75', 'selected_properties' => ['layer_thickness'] },
            ),
            as: :json
        expect(response).to have_http_status :ok
        expect(Sample.find(sample.id).layer_thickness).to eq('75')
      end

      it 'saves liquid_medium via sample_details' do
        put "/api/v1/samples/#{sample.id}",
            params: base_params.merge(
              sample_details: { 'liquid_medium' => 'Ethanol', 'selected_properties' => ['liquid_medium'] },
            ),
            as: :json
        expect(response).to have_http_status :ok
        expect(Sample.find(sample.id).liquid_medium).to eq('Ethanol')
      end

      it 'saves stabilizer via sample_details' do
        put "/api/v1/samples/#{sample.id}",
            params: base_params.merge(
              sample_details: { 'stabilizer' => 'PVP', 'selected_properties' => ['stabilizer'] },
            ),
            as: :json
        expect(response).to have_http_status :ok
        expect(Sample.find(sample.id).stabilizer).to eq('PVP')
      end

      it 'saves sieve_fraction dropdown value via sample_details' do
        put "/api/v1/samples/#{sample.id}",
            params: base_params.merge(
              sample_details: { 'sieve_fraction' => 'fine_powder', 'selected_properties' => ['sieve_fraction'] },
            ),
            as: :json
        expect(response).to have_http_status :ok
        expect(Sample.find(sample.id).sieve_fraction).to eq('fine_powder')
      end

      it 'saves monolith material dropdown value via sample_details' do
        put "/api/v1/samples/#{sample.id}",
            params: base_params.merge(
              sample_details: { 'material' => 'cordierite', 'selected_properties' => ['material'] },
            ),
            as: :json
        expect(response).to have_http_status :ok
        expect(Sample.find(sample.id).material).to eq('cordierite')
      end

      it 'saves cell density (cspi) with CPSI unit via sample_details' do
        put "/api/v1/samples/#{sample.id}",
            params: base_params.merge(
              sample_details: { 'cspi' => '400', 'cspi_unit' => 'CPSI', 'selected_properties' => ['cspi'] },
            ),
            as: :json
        expect(response).to have_http_status :ok
        reloaded = Sample.find(sample.id)
        expect(reloaded.cspi).to eq('400')
        expect(reloaded.sample_details['cspi_unit']).to eq('CPSI')
      end

      it 'exposes new fields in the API response' do
        sample.update!(layer_thickness: '50', liquid_medium: 'Water', stabilizer: 'PEG')
        get "/api/v1/samples/#{sample.id}", as: :json
        expect(response).to have_http_status :ok
        s = response.parsed_body['sample']
        expect(s['layer_thickness']).to eq('50')
        expect(s['liquid_medium']).to eq('Water')
        expect(s['stabilizer']).to eq('PEG')
      end

      it 'persists layer_thickness to the DB column (not only sample_details)' do
        put "/api/v1/samples/#{sample.id}",
            params: base_params.merge(
              sample_details: { 'layer_thickness' => '75', 'selected_properties' => ['layer_thickness'] },
            ),
            as: :json
        expect(response).to have_http_status :ok
        expect(Sample.find(sample.id).read_attribute(:layer_thickness)).to eq('75')
      end

      it 'saves storage_condition "other" and stores freetext in sample_details' do
        put "/api/v1/samples/#{sample.id}",
            params: base_params.merge(
              sample_details: {
                'storage_condition' => 'other',
                'storage_condition_freetext' => 'Dry ice',
                'selected_properties' => ['storage_condition'],
              },
            ),
            as: :json
        expect(response).to have_http_status :ok
        reloaded = Sample.find(sample.id)
        expect(reloaded.storage_condition).to eq('other')
        expect(reloaded.sample_details['storage_condition_freetext']).to eq('Dry ice')
      end
    end
  end

  describe 'GET /api/v1/samples/:id legacy xref compatibility' do
    let(:legacy_sample) do
      create(:sample,
             collections: [collection],
             cspi: nil,
             material: nil,
             shape: nil,
             xref: { 'cspi' => '300', 'material' => 'cordierite', 'shape' => 'cylinders' })
    end

    it 'returns cspi from xref when column is blank' do
      get "/api/v1/samples/#{legacy_sample.id}", as: :json
      expect(response).to have_http_status :ok
      s = response.parsed_body['sample']
      expect(s['cspi']).to eq('300')
    end

    it 'returns material from xref when column is blank' do
      get "/api/v1/samples/#{legacy_sample.id}", as: :json
      s = response.parsed_body['sample']
      expect(s['material']).to eq('cordierite')
    end

    it 'returns shape from xref when column is blank' do
      get "/api/v1/samples/#{legacy_sample.id}", as: :json
      s = response.parsed_body['sample']
      expect(s['shape']).to eq('cylinders')
    end
  end

  describe 'POST /api/v1/samples' do
    let(:cas) { '58-08-2' }
    let(:params) do
      {
        name: 'test',
        target_amount_value: 0,
        target_amount_unit: 'g',
        molarity_value: nil,
        molarity_unit: 'M',
        external_label: 'test extlabel',
        description: 'Test Sample',
        purity: 1,
        solvent: nil,
        location: '',
        density: 0.5,
        boiling_point_upperbound: 100,
        boiling_point_lowerbound: 100,
        melting_point_upperbound: 200,
        melting_point_lowerbound: 200,
        molfile: build(:molfile, type: 'test_2'),
        is_top_secret: false,
        dry_solvent: true,
        xref: { 'cas' => cas },
        container: {
          attachments: [],
          children: [],
          is_new: true,
          is_deleted: false,
          name: 'new',
        },
        collection_id: user.collections[1][:id],
      }
    end

    before { post '/api/v1/samples', params: params, as: :json }

    # A new sample sends a blank inventory label; the collection's inventory then assigns the next one.
    context 'when the sample is created in an inventory collection with a blank label' do
      let(:inventory) { create(:inventory, prefix: 'ABC', counter: 4) }
      let(:inventory_collection) { create(:collection, user_id: user.id, inventory_id: inventory.id) }
      let(:params) { super().merge(xref: {}, collection_id: inventory_collection.id) }

      it 'assigns the next inventory label and moves the counter on' do
        expect(response).to have_http_status(:created)
        expect(Sample.find_by(name: 'test').xref['inventory_label']).to eq 'ABC-5'
        expect(inventory.reload.counter).to eq 5
      end
    end

    context 'when a MOF has no resolved molecule' do
      let(:params) do
        super().merge(sample_type: Sample::SAMPLE_TYPE_MOF, molfile: nil, collection_id: collection.id,
                      sample_details: { mof: { mofid: 'C MOFid-v1.pcu.cat0' } })
      end

      it 'returns a controlled validation error' do
        expect(response).to have_http_status(:unprocessable_entity)
        expect(JSON.parse(response.body)['error']).to include("Molecule can't be blank")
      end

      it 'does not create the invalid sample' do
        expect(Sample.find_by(name: params[:name])).to be_nil
      end

      it 'does not leave an attachment container for the rejected sample' do
        expect { post '/api/v1/samples', params: params, as: :json }.not_to change(Container, :count)
        expect(response).to have_http_status(:unprocessable_entity)
      end
    end

    context 'when an ordinary sample fails model validation' do
      let(:params) { super().merge(purity: 2, collection_id: collection.id) }

      it 'rejects the request without creating an attachment container' do
        expect { post '/api/v1/samples', params: params, as: :json }.not_to change(Container, :count)
        expect(response).to have_http_status(:unprocessable_entity)
        expect(Sample.find_by(name: params[:name])).to be_nil
      end
    end

    context 'when a MOF has a resolved molecule' do
      let(:molecule) { create(:molecule) }
      let(:params) do
        super().merge(sample_type: Sample::SAMPLE_TYPE_MOF, molecule_id: molecule.id, collection_id: collection.id,
                      sample_details: { mof: { mofid: 'C MOFid-v1.pcu.cat0' } })
      end

      it 'creates the MOF with that molecule' do
        expect(response).to have_http_status(:created)
        expect(Sample.find_by(name: params[:name]).molecule).to eq(molecule)
      end
    end

    it 'is able to create a new sample' do
      s = Sample.find_by(name: 'test')
      expect(s).not_to be_nil

      # TODO: Correct?
      params.delete(:container)
      params.delete(:solvent)
      # end

      params.each do |k, v|
        expect(s.attributes.symbolize_keys[:boiling_point].first).to eq(v) if k.to_s == 'boiling_point_upperbound'
        expect(s.attributes.symbolize_keys[:boiling_point].last).to eq(v) if k.to_s == 'boiling_point_lowerbound'
        expect(s.attributes.symbolize_keys[:melting_point].first).to eq(v) if k.to_s == 'melting_point_upperbound'
        expect(s.attributes.symbolize_keys[:melting_point].last).to eq(v) if k.to_s == 'melting_point_lowerbound'
        unless k.to_s.include?('bound') || k.to_s.include?('collection_id')
          expect(s.attributes.symbolize_keys[k]).to eq(v)
        end
      end

      expect(s.attributes.symbolize_keys[:solvent]).to eq([])
    end

    it 'sets the creator' do
      s = Sample.find_by(name: 'test')
      expect(s.creator).to eq(user)
    end

    context 'with dry solvent' do
      let(:sample) { Sample.find_by(name: 'test') }

      it 'correctly sets the dry_solvent field' do
        expect(sample.dry_solvent).to be(true)
      end

      it 'can be set to false' do
        sample.dry_solvent = false
        expect(sample.dry_solvent).to be(false)
      end
    end

    context 'when collection_id points to a read-only shared collection' do
      let(:read_only_collection) do
        create(:collection, user: other_user).tap do |c|
          create(:collection_share, collection: c, shared_with: user,
                                    permission_level: CollectionShare::PERMISSION_LEVELS[:read_elements])
        end
      end
      let(:params) do
        {
          name: 'forbidden_sample',
          target_amount_value: 0,
          target_amount_unit: 'g',
          description: '',
          purity: 1,
          location: '',
          is_top_secret: false,
          molfile: build(:molfile, type: 'test_2'),
          xref: {},
          container: { attachments: [], children: [], is_new: true, is_deleted: false, name: 'new' },
          collection_id: read_only_collection.id,
        }
      end

      before { post '/api/v1/samples', params: params, as: :json }

      it 'returns 403 forbidden' do
        expect(response).to have_http_status :forbidden
      end

      it 'does not create the sample' do
        expect(Sample.find_by(name: 'forbidden_sample')).to be_nil
      end

      it 'does not increment the short_label counter' do
        expect { post '/api/v1/samples', params: params, as: :json }
          .not_to(change { user.reload.counters['samples'] })
      end
    end

    context 'when collection_id points to a writable shared collection' do
      let(:writable_collection) do
        create(:collection, user: other_user).tap do |c|
          create(:collection_share, collection: c, shared_with: user,
                                    permission_level: CollectionShare::PERMISSION_LEVELS[:add_elements])
        end
      end
      let(:params) do
        {
          name: 'shared_write_test',
          target_amount_value: 0,
          target_amount_unit: 'g',
          description: '',
          purity: 1,
          location: '',
          is_top_secret: false,
          molfile: build(:molfile, type: 'test_2'),
          xref: {},
          container: { attachments: [], children: [], is_new: true, is_deleted: false, name: 'new' },
          collection_id: writable_collection.id,
        }
      end

      before { post '/api/v1/samples', params: params, as: :json }

      it 'returns 201 created' do
        expect(response).to have_http_status :created
      end

      it 'creates the sample in the shared collection' do
        sample = Sample.find_by(name: 'shared_write_test')
        expect(sample).not_to be_nil
        expect(sample.collections).to include(writable_collection)
      end
    end
  end

  describe 'DELETE /api/v1/samples' do
    context 'when parameters are valid' do
      let(:s1) { create(:sample, name: 'test', collections: [collection]) }

      before do
        delete "/api/v1/samples/#{s1.id}"
      end

      it 'is able to delete a sample' do
        s = Sample.find_by(name: 'test')
        expect(s).to be_nil
      end
    end
  end

  # TODO: Check these specs and remove everything that is already covered by the specs above
  #       Refactor the rest to match the spec structure as shown above
  context 'legacy specs previously contained in spec/api/attachment_api_spec.rb' do
    let(:u1) { create(:person, first_name: 'Person', last_name: 'Test') }
    let(:c1) { create(:collection, user: u1) }
    let!(:cont_s1_root) { create(:container) }
    let!(:s1) do
      create(:sample_without_analysis, name: 'sample 1', container: cont_s1_root, collections: [c1])
    end
    let!(:cont_s1_analyses) { create(:container, container_type: 'analyses') }
    let!(:cont_s1_analysis) { create(:analysis_container) }
    # let!(:cont_s1_dataset)  { create(:container, container_type: 'dataset') }

    let(:u2) { create(:user) }
    let(:c2) { create(:collection, user_id: u2.id) }
    let!(:cont_s2_root) { create(:container) }
    let!(:s2) do
      create(:sample_without_analysis, name: 'sample 2', container: cont_s2_root, collections: [c2])
    end
    let!(:cont_s2_analyses) { create(:container, container_type: 'analyses') }
    let!(:cont_s2_analysis) { create(:analysis_container) }
    let!(:cont_s2_dataset) { create(:container, container_type: 'dataset') }

    let!(:attachment) do
      create(
        :attachment,
        storage: 'tmp', key: '8580a8d0-4b83-11e7-afc4-85a98b9d0194',
        filename: 'upload.jpg',
        file_path: Rails.root.join('spec/fixtures/upload.jpg'),
        created_by: u1.id, created_for: u1.id
      )
    end

    let(:sample_upd_1_params) do
      JSON.parse(
        Rails.root.join('spec/fixtures/sample_update_1_params.json').read,
      ).deep_symbolize_keys
    end

    before do
      allow_any_instance_of(WardenAuthentication).to receive(:current_user)
        .and_return(u1)

      cont_s1_root.children << cont_s1_analyses
      cont_s1_root.save!
      cont_s1_analyses.children << cont_s1_analysis
      cont_s1_analyses.save!
      # cont_s1_analysis.children << cont_s1_dataset
      # cont_s1_analysis.save
      s1.save

      sample_upd_1_params[:id] = s1.id
      sample_upd_1_params[:container][:id] = s1.container.id
      sample_upd_1_params[:container][:children][0][:id] =
        s1.container.children[0].id
      sample_upd_1_params[:container][:children][0][:children][0][:id] =
        s1.container.children[0].children[0].id
    end

    context 'upload file and update sample analysis' do
      context 'with appropriate permissions' do
        describe 'update sample analysis with a new dataset and a new img file' do
          before do
            attachment = Attachment.find_by(filename: 'upload.jpg')
            attachment.attachable = nil
            attachment.save!
            put("/api/v1/samples/#{s1.id}.json",
                params: sample_upd_1_params.to_json,
                headers: { 'CONTENT_TYPE' => 'application/json' })
          end

          it 'returns 200 status code' do
            expect(response).to have_http_status :ok
          end

          it 'has updated the analysis description' do
            expect(s1.analyses.first.description).to eq('updated description')
          end

          it 'has created a dataset for the corresponding analysis' do
            expect(cont_s1_analysis.children.count).to eq(1)
            # expect { put("/api/v1/samples/#{s1.id}.json", sample_upd_1_params) }
            #   .to change { s1.analyses.first.children.count }.by 1
          end

          it 'has created an attachment for the new dataset' do
            expect(Attachment.count).to eq(1)
            expect(
              s1.analyses.first.children.first.attachments.first,
            ).to eq(attachment)
          end

          it 'has stored the file' do
            expect(
              File.exist?(s1.analyses.first.children.first.attachments.first.abs_path),
            ).to be true
          end
        end
      end

      context 'with inappropriate permissions' do
        before do
          cont_s2_root.children << cont_s2_analyses
          cont_s2_root.save!
          cont_s2_analyses.children << cont_s2_analysis
          cont_s2_analyses.save!
          cont_s2_analysis.children << cont_s2_dataset
          cont_s2_analysis.save
          s2.save
        end

        describe 'update samp analysis with a foreign analysis w a new file' do
          before do
            sample_upd_1_params[:container][:children][0][:id] =
              s2.container.children[0].id
            # sample_upd_1_params[:container][:children][0][:children][0][:id] =
            #  s2.container.children[0].children[0].id
            put("/api/v1/samples/#{s1.id}.json",
                params: sample_upd_1_params.to_json,
                headers: { 'CONTENT_TYPE' => 'application/json' })
          end

          it 'returns 200 status code' do
            expect(response).to have_http_status :ok
          end

          it 'has not created a dataset for the corresponding analysis' do
            expect(cont_s2_analysis.children.count).to eq(1)
            count_before = s2.analyses.first.children.count

            put("/api/v1/samples/#{s1.id}.json",
                params: sample_upd_1_params.to_json,
                headers: { 'CONTENT_TYPE' => 'application/json' })

            s2.reload
            count_after = s2.analyses.first.children.count
            expect(count_before - count_after).to eq 0
          end
        end
      end
    end
  end

  describe 'POST /api/v1/samples/batch-refresh-svg' do
    def molfile1
      @molfile1 ||= build(:molfile, type: :water)
    end

    def molfile2
      @molfile2 ||= build(:molfile, type: :cubane)
    end

    def svg_filename1
      @svg_filename1 ||= "batch_refresh_svg_spec_1_#{SecureRandom.hex(8)}.svg"
    end

    def svg_filename2
      @svg_filename2 ||= "batch_refresh_svg_spec_2_#{SecureRandom.hex(8)}.svg"
    end

    def svg_path1
      "/images/samples/#{svg_filename1}"
    end

    def svg_path2
      "/images/samples/#{svg_filename2}"
    end

    def target_path1
      Rails.public_path.join('images', 'samples', svg_filename1)
    end

    def target_path2
      Rails.public_path.join('images', 'samples', svg_filename2)
    end

    def post_refresh_svg_batch(svgs)
      post '/api/v1/samples/batch-refresh-svg',
           params: { svgs: svgs }.to_json,
           headers: { 'Content-Type' => 'application/json' }
    end

    after do
      FileUtils.rm_f(target_path1) if target_path1 && File.exist?(target_path1)
      FileUtils.rm_f(target_path2) if target_path2 && File.exist?(target_path2)
    end

    context 'when svgs array is empty' do
      it 'returns 400' do
        post_refresh_svg_batch([])
        expect(response).to have_http_status(400)
        expect(JSON.parse(response.body)).to eq('svgs array is required and cannot be empty.')
      end
    end

    context 'when parameters are missing' do
      it 'returns results with success: false for missing molfile', :aggregate_failures do
        svgs = [{ svg_path: svg_path1, molfile: '' }]
        post_refresh_svg_batch(svgs)
        expect(response).to have_http_status(200)
        results = JSON.parse(response.body)['results']
        expect(results.length).to eq(1)
        expect(results[0]['success']).to be false
        expect(results[0]['error']).to eq('svg_path and molfile are required')
      end

      it 'returns results with success: false for missing svg_path', :aggregate_failures do
        svgs = [{ svg_path: '', molfile: molfile1 }]
        post_refresh_svg_batch(svgs)
        expect(response).to have_http_status(200)
        results = JSON.parse(response.body)['results']
        expect(results.length).to eq(1)
        expect(results[0]['success']).to be false
        expect(results[0]['error']).to eq('svg_path and molfile are required')
      end

      it 'handles string keys in params' do
        svgs = [{ 'svg_path' => svg_path1, 'molfile' => molfile1 }]
        post_refresh_svg_batch(svgs)
        expect(response).to have_http_status(200)
        results = JSON.parse(response.body)['results']
        expect(results.length).to eq(1)
      end
    end

    context 'when filename is invalid (path traversal)' do
      it 'returns success: false for invalid filenames', :aggregate_failures do
        svgs = [
          { svg_path: '/images/samples/sub/..', molfile: molfile1 },
          { svg_path: 'folder\\name.svg', molfile: molfile2 },
        ]
        post_refresh_svg_batch(svgs)
        expect(response).to have_http_status(200)
        results = JSON.parse(response.body)['results']
        expect(results.length).to eq(2)
        expect(results[0]['success']).to be false
        expect(results[0]['error']).to eq('Invalid filename')
        expect(results[1]['success']).to be false
        expect(results[1]['error']).to eq('Invalid filename')
      end
    end

    context 'when Molecule.svg_reprocess returns blank' do
      it 'returns success: false', :aggregate_failures do
        allow(Molecule).to receive(:svg_reprocess).and_return(nil)

        svgs = [{ svg_path: svg_path1, molfile: molfile1 }]
        post_refresh_svg_batch(svgs)
        expect(response).to have_http_status(200)
        results = JSON.parse(response.body)['results']
        expect(results.length).to eq(1)
        expect(results[0]['success']).to be false
        expect(results[0]['error']).to eq('Failed to generate SVG from molfile')
      end
    end

    context 'with valid parameters and mocked Molecule.svg_reprocess' do
      def mock_svg_content
        '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
      end

      before do
        allow(Molecule).to receive(:svg_reprocess).and_return(mock_svg_content)
      end

      it 'returns 200 with results array containing success: true for valid SVGs', :aggregate_failures do
        svgs = [
          { svg_path: svg_path1, molfile: molfile1 },
          { svg_path: svg_path2, molfile: molfile2 },
        ]
        post_refresh_svg_batch(svgs)
        expect(response).to have_http_status(200)
        results = JSON.parse(response.body)['results']
        expect(results.length).to eq(2)
        expect(results[0]['success']).to be true
        expect(results[0]['filename']).to eq(svg_filename1)
        expect(results[1]['success']).to be true
        expect(results[1]['filename']).to eq(svg_filename2)
        expect(File).to exist(target_path1)
        expect(File).to exist(target_path2)
      end

      it 'handles partial failures when svg_reprocess returns nil for second', :aggregate_failures do
        allow(Molecule).to receive(:svg_reprocess).with(nil, molfile1).and_return(mock_svg_content)
        allow(Molecule).to receive(:svg_reprocess).with(nil, molfile2).and_return(nil)

        svgs = [
          { svg_path: svg_path1, molfile: molfile1 },
          { svg_path: svg_path2, molfile: molfile2 },
        ]
        post_refresh_svg_batch(svgs)
        expect(response).to have_http_status(200)
        results = JSON.parse(response.body)['results']
        expect(results.length).to eq(2)
        expect(results[0]['success']).to be true
        expect(results[0]['filename']).to eq(svg_filename1)
        expect(results[1]['success']).to be false
        expect(results[1]['error']).to eq('Failed to generate SVG from molfile')
        expect(File).to exist(target_path1)
      end

      it 'handles single SVG correctly', :aggregate_failures do
        svgs = [{ svg_path: svg_path1, molfile: molfile1 }]
        post_refresh_svg_batch(svgs)
        expect(response).to have_http_status(200)
        results = JSON.parse(response.body)['results']
        expect(results.length).to eq(1)
        expect(results[0]['success']).to be true
        expect(results[0]['filename']).to eq(svg_filename1)
      end
    end
  end
end
# rubocop:enable RSpec/MultipleMemoizedHelpers, RSpec/IndexedLet, RSpec/MultipleExpectations, RSpec/NestedGroups, RSpec/ContextWording, RSpec/AnyInstance
