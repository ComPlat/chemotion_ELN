# frozen_string_literal: true

require 'rails_helper'

describe Chemotion::ChemicalAPI do
  let!(:user) { create(:person) }
  let!(:s) { create(:sample, collections: [create(:collection, user: user)]) }
  let!(:chemical) { create(:chemical, sample_id: s.id) }

  # Global authentication stub to avoid extra nesting contexts
  before do
    allow(WardenAuthentication).to receive(:new).and_return(instance_double(WardenAuthentication,
                                                                            current_user: user))
  end

  describe 'GET find chemical /api/v1/chemicals' do
    before { get "/api/v1/chemicals?sample_id=#{s.id}" }

    it 'is allowed' do
      expect(response).to have_http_status(:ok)
    end

    it 'is able to find chemical entry using sample_id' do
      chem = Chemical.find_by(sample_id: s.id)
      expect(chem).not_to be_nil
      expect(chemical.sample_id).to eq(s.id)
    end

    context 'when chemical does not exist' do
      it 'returns new chemical object with null id' do
        sample_without_chemical = create(:sample, collections: s.collections)
        get "/api/v1/chemicals?sample_id=#{sample_without_chemical.id}"
        expect(response.status).to eq 200
        expect(response.body).to include('"id":null')
      end
    end
  end

  describe 'POST create chemical /api/v1/chemicals/create' do
    let(:params) do
      {
        chemical_data: [{ 'cas' => 64_197 }],
        cas: '64197',
        sample_id: s.id,
      }
    end

    before { post '/api/v1/chemicals/create', params: params }

    it 'is able to create a new chemical entry' do
      chem_entry = Chemical.find(chemical.id)
      expect(chem_entry).not_to be_nil
    end

    it 'is able to find chemical using sample_id' do
      chem_entry = Chemical.find_by(sample_id: s.id)
      expect(chem_entry).not_to be_nil
    end

    context 'when ActiveRecord::RecordInvalid is raised' do
      it 'returns error payload (201 status due to implementation)' do
        allow(Chemical).to receive(:create!).and_raise(ActiveRecord::RecordInvalid.new(Chemical.new))
        post '/api/v1/chemicals/create', params: {
          sample_id: s.id, cas: '10-10-0', chemical_data: [{ 'x' => 'y' }]
        }
        expect(response.status).to eq 201
        expect(response.body).to include('error')
      end
    end
  end

  describe 'POST update chemical /api/v1/chemicals/:id' do
    let(:chemical) { create(:chemical, id: 1, sample_id: s.id) }
    let(:params) do
      {
        chemical_data: [{ 'cas' => 64_197 }],
        sample_id: s.id,
      }
    end
    let(:attributes) { { chemical_data: params[:chemical_data] } }

    before { put '/api/v1/chemicals', params: params }

    it 'is able to update a new chemical' do
      chemical_entry = Chemical.find(chemical.id).update!(attributes)
      expect(chemical_entry).not_to be_nil
    end
  end

  describe 'POST save safety data sheet /api/v1/chemicals/save_sds' do
    let(:chemical) { create(:chemical, id: 1, sample_id: s.id) }
    let(:params) do
      {
        chemical_data: [{
          'alfaProductInfo' => {
            'productNumber' => 'A14672',
            'vendor' => 'Thermofisher',
            'sdsLink' => 'https://www.alfa.com/en/catalog/A14672',
          },
        }],
        cas: '629-59-4',
        sample_id: s.id,
        vendor_product: 'alfaProductInfo',
      }
    end

    before do
      # Short-circuit SDS creation to avoid filesystem/network dependencies in this API spec
      allow(Chemotion::ChemicalsService).to receive_messages(
        create_sds_file: '/safety_sheets/thermofischer/A14672_web_1234567890abcdef.pdf',
      )

      post '/api/v1/chemicals/save_safety_datasheet', params: params
    end

    it 'saves the safety data sheet' do
      expect(response).to have_http_status(:created)
    end
  end

  describe 'GET fetch response from vendors API /api/v1/chemicals/fetch_safetysheet' do
    let(:chemical) { create(:chemical, id: 1, sample_id: s.id) }
    let(:params) do
      {
        id: 2,
        vendor: 'thermofischer',
        option: 'CAS',
        language: 'en',
      }
    end

    before do
      stub_request(:get, 'https://www.alfa.com/en/search/?q=')
        .with(headers:
        {
          'Accept' => '*/*',
          'Accept-Encoding' => 'gzip, deflate, br',
          'Access-Control-Request-Method' => 'GET',
        })
        .to_return(status: 200, body: '', headers: {})
      # Absorbed the merck search scrape, which now resolves through PubChem instead.
      # stub_request(:get, 'https://www.sigmaaldrich.com/US/en/search')
      #   .with(headers:
      #   {
      #     'Accept' => '*/*',
      #     'Accept-Encoding' => 'gzip, deflate, br',
      #     'Access-Control-Request-Method' => 'GET',
      #     'User-Agent' => 'Google Chrome',
      #   })
      #   .to_return(status: 200, body: '', headers: {})
      get(
        "/api/v1/chemicals/fetch_safetysheet/#{chemical.sample_id}?" \
        "data[vendor]=#{params[:vendor]}&" \
        "data[option]=#{params[:option]}&" \
        "data[language]=#{params[:language]}",
        params: params,
      )
    end

    it 'fetches the response from merck/thermofischer api' do
      expect(response).to have_http_status(:ok)
    end
  end

  describe 'PUT update chemicals with no changes' do
    context 'when chemical_data param omitted (validation error)' do
      before do
        # Omitting required chemical_data param triggers 400 via Grape validation
        put '/api/v1/chemicals', params: { sample_id: s.id }
      end

      it 'returns 400 bad request' do
        expect(response.status).to eq 400
      end
    end

    context 'when empty chemical_data provided (validation error)' do
      before do
        put '/api/v1/chemicals', params: { sample_id: s.id, chemical_data: [] }
      end

      it 'returns 400 bad request' do
        expect(response.status).to eq 400
      end
    end

    # Insert success and error handling specs from additional coverage
    context 'when chemical_data present (success path)' do
      let(:sample2) { create(:sample, collections: s.collections) }
      let(:chem) { create(:chemical, sample_id: sample2.id) }

      it 'updates chemical when chemical_data present' do
        allow(Chemical).to receive(:find_by).and_return(chem)
        allow(chem).to receive(:update!).and_call_original
        put '/api/v1/chemicals',
            params: { sample_id: chem.sample_id, chemical_data: [{ 'k' => 'v' }] }
        expect(response.status).to eq 200
        expect(chem).to have_received(:update!)
      end
    end

    context 'when update raises ActiveRecord::RecordInvalid' do
      let(:sample2) { create(:sample, collections: s.collections) }

      it 'returns error hash with 200' do
        chem = create(:chemical, sample_id: sample2.id)
        allow(Chemical).to receive(:find_by).and_return(chem)
        allow(chem).to receive(:update!).and_raise(ActiveRecord::RecordInvalid.new(chem))
        put '/api/v1/chemicals',
            params: { sample_id: chem.sample_id, chemical_data: [{ 'a' => 'b' }] }
        expect(response.status).to eq 200
        expect(response.body).to include('error')
      end
    end

    context 'when update raises ActiveRecord::StatementInvalid' do
      let(:sample2) { create(:sample, collections: s.collections) }

      it 'returns error hash with 200' do
        chem = create(:chemical, sample_id: sample2.id)
        allow(Chemical).to receive(:find_by).and_raise(ActiveRecord::StatementInvalid.new('bad SQL'))
        put '/api/v1/chemicals',
            params: { sample_id: chem.sample_id, chemical_data: [{ 'a' => 'b' }] }
        expect(response.status).to eq 200
        expect(response.body).to include('error')
      end
    end
  end

  # Re-added sections originally below this point (integrated additional coverage tests)
  describe 'POST save safety data sheet error handling' do
    let(:params) do
      {
        chemical_data: [{
          'alfaProductInfo' => {
            'productNumber' => 'A14672',
            'vendor' => 'Thermofisher',
            'sdsLink' => 'https://www.alfa.com/en/catalog/A14672',
          },
        }],
        cas: '629-59-4',
        sample_id: s.id,
        vendor_product: 'alfaProductInfo',
      }
    end

    before do
      allow(Chemotion::ChemicalsService)
        .to receive(:create_sds_file)
        .and_return({ error: 'download failed' })
      post '/api/v1/chemicals/save_safety_datasheet', params: params
    end

    it 'returns 400 with error body' do
      expect(response.status).to eq 400
      expect(JSON.parse(response.body)['error']).to eq 'download failed'
    end
  end

  describe 'POST save safety data sheet refusals' do
    let(:params) do
      { chemical_data: [{ 'merckProductInfo' => { 'productNumber' => '1', 'vendor' => 'Merck',
                                                  'sdsLink' => 'https://www.sigmaaldrich.com/x' } }],
        cas: '629-59-4', sample_id: s.id, vendor_product: 'merckProductInfo' }
    end

    it 'passes the service status and final flag through' do
      allow(Chemotion::ChemicalsService).to receive(:save_vendor_sheet)
        .and_return({ error: 'already held', final: true, status: 422 })
      post '/api/v1/chemicals/save_safety_datasheet', params: params

      expect(response.status).to eq 422
      expect(JSON.parse(response.body)).to eq('error' => 'already held', 'final' => true)
    end

    it 'reports an unexpected failure as a 400, not as a saved chemical' do
      allow(Chemotion::ChemicalsService).to receive(:create_sds_file).and_raise(StandardError, 'boom')
      post '/api/v1/chemicals/save_safety_datasheet', params: params

      expect(response.status).to eq 400
      expect(JSON.parse(response.body)['error']).to eq 'boom'
    end
  end

  describe 'POST save safety data sheet success updates chemical' do
    let(:params) do
      {
        chemical_data: [{
          'alfaProductInfo' => {
            'productNumber' => 'A14672',
            'vendor' => 'Thermofisher',
            'sdsLink' => 'https://www.alfa.com/en/catalog/A14672',
          },
        }],
        cas: '629-59-4',
        sample_id: s.id,
        vendor_product: 'alfaProductInfo',
      }
    end
    let(:sds_path) { '/safety_sheets/thermofisher/A14672_web_1234567890abcd12.pdf' }

    before do
      allow(Chemotion::ChemicalsService).to receive_messages(
        create_sds_file: sds_path,
      )
      post '/api/v1/chemicals/save_safety_datasheet', params: params
    end

    it 'returns 201 and persists safetySheetPath entry' do
      expect(response.status).to eq 201
      chem = Chemical.find_by(sample_id: s.id)
      safety_paths = chem.chemical_data[0]['safetySheetPath']
      expect(safety_paths).to be_an(Array)
      key = 'A14672_1234567890abcd12_link'
      mapped = safety_paths.map(&:keys).flatten
      expect(mapped).to include(key)
    end
  end

  describe 'POST save safety data sheet at the sheet limit' do
    let(:full_sheets) do
      Array.new(Chemotion::ChemicalsService::MAX_SAVED_SDS) do |i|
        { "p#{i}_link" => "/safety_sheets/merck/p#{i}_web_1234567890abcd1#{i}.pdf" }
      end
    end

    # Posted as JSON, the way ChemicalFetcher does, so the sheet list stays a real array.
    it 'refuses the save and names the cap' do
      body = { sample_id: s.id, cas: '629-59-4', vendor_product: 'merckProductInfo',
               chemical_data: [{ 'safetySheetPath' => full_sheets,
                                 'merckProductInfo' => { 'productNumber' => '1',
                                                         'vendor' => 'Merck',
                                                         'sdsLink' => 'https://www.sigmaaldrich.com/x' } }] }
      post '/api/v1/chemicals/save_safety_datasheet', params: body.to_json,
                                                      headers: { 'CONTENT_TYPE' => 'application/json' }
      expect(response.status).to eq 422
      expect(JSON.parse(response.body)['error']).to include('at most 5')
    end
  end

  describe 'POST save safety data sheet missing nested product info' do
    let(:sample2) { create(:sample, collections: s.collections) }

    it 'returns 400 due to missing vendor product info' do
      post '/api/v1/chemicals/save_safety_datasheet',
           params: { sample_id: sample2.id, cas: '123-45-6', chemical_data: [{}] }
      expect(response.status).to eq 400
    end
  end

  describe 'GET extract_sds' do
    let(:link) { '/safety_sheets/merck/392693_c4f307a89d9fd8c2.pdf' }
    let(:body) { JSON.parse(response.body) }
    let(:upload) { Rails.root.join('spec/fixtures/upload.pdf') }

    def extract_sds
      get '/api/v1/chemicals/extract_sds', params: { path: link }
    end

    # Request specs queue on the ActiveJob test adapter; this runs what a worker would.
    def work_off_extractions
      perform_enqueued_jobs(only: SdsExtractionJob)
    end

    context 'with a saved sheet' do
      include SdsSheetHelpers

      let(:dir) { Dir.mktmpdir('sds_api') }
      let(:pdf) do
        sds_pdf_from_lines(['SAFETY DATA SHEET', 'SECTION 1: Identification', 'Sigma-Aldrich',
                            'SECTION 2: Hazards identification', '2.2 Label elements',
                            'Hazard statements', 'H225 Highly flammable liquid and vapour.', '2.3 Other hazards',
                            *(3..8).map { |number| "SECTION #{number}: Section" },
                            'SECTION 9: Physical and chemical properties', 'Flash point        :  4 °C'],
                           dir: dir)
      end

      before do
        # The synthetic sheet stands in for the gitignored vendor file the link names.
        allow(Chemotion::SdsExtractor).to receive(:saved_sheet_path).with(link).and_return(Pathname.new(pdf))
      end

      after { FileUtils.rm_rf(dir) }

      it 'answers pending and queues one run however often it is asked', :aggregate_failures do
        allow(SdsExtractionJob).to receive(:pending?).and_return(false, true)
        extract_sds
        expect(response.status).to eq 202
        expect(body['status']).to eq('pending')
        expect { extract_sds }.not_to have_enqueued_job(SdsExtractionJob)
        expect(SdsExtractionJob).to have_been_enqueued.exactly(:once).with(link, String)
      end

      it 'returns the codes and properties once the run is done', :aggregate_failures do
        extract_sds
        work_off_extractions
        extract_sds
        expect(response.status).to eq 200
        expect(body['safetyPhrases']['h_statements'].keys).to include('H225')
        expect(body['properties']['flash_point']).to eq('4 °C')
      end

      it 'answers a second request for the same sheet from the cache', :aggregate_failures do
        extract_sds
        work_off_extractions
        allow(Chemotion::SdsExtractor).to receive(:extract)
        expect { extract_sds }.not_to have_enqueued_job(SdsExtractionJob)
        expect(response.status).to eq 200
        expect(Chemotion::SdsExtractor).not_to have_received(:extract)
      end
    end

    context 'with a path outside the safety sheet folder' do
      before { get '/api/v1/chemicals/extract_sds', params: { path: '/etc/passwd' } }

      it 'refuses it as a bad request', :aggregate_failures do
        expect(response.status).to eq 400
        expect(body['error']).to eq(Chemotion::SdsExtractor::NOT_A_SAVED_SHEET)
      end
    end

    context 'with a saved-sheet link whose file is gone' do
      before { get '/api/v1/chemicals/extract_sds', params: { path: '/safety_sheets/merck/gone_0000000000000000.pdf' } }

      it 'answers not found' do
        expect(response.status).to eq 404
      end
    end

    context 'with a sheet ghostscript cannot read' do
      before do
        allow(Chemotion::SdsExtractor).to receive_messages(
          saved_sheet_path: upload,
          extract: { 'safetyPhrases' => {}, 'properties' => {},
                     'diagnostics' => { 'errors' => ['ghostscript produced no text'], 'notes' => [] } },
        )
        extract_sds
        work_off_extractions
        extract_sds
      end

      it 'answers unprocessable with the reason and the diagnostics', :aggregate_failures do
        expect(response.status).to eq 422
        expect(body['error']).to eq('ghostscript produced no text')
        expect(body['diagnostics']['errors']).to eq(['ghostscript produced no text'])
      end
    end

    context 'with the PDF text service' do
      def extract_through_service(misconfigured: nil)
        settings = ActiveSupport::OrderedOptions.new
        settings.url = misconfigured ? nil : 'http://pdftext:8080'
        settings.timeout = 25
        settings.misconfigured = misconfigured
        allow(Rails.configuration).to receive(:sds_text_service).and_return(settings)
        allow(Chemotion::SdsExtractor).to receive(:saved_sheet_path).and_return(upload)
        extract_sds
        work_off_extractions
        extract_sds
      end

      it 'answers a busy service as unavailable, with when to retry', :aggregate_failures do
        stub_request(:post, 'http://pdftext:8080/text')
          .to_return(status: 429, body: "busy\n", headers: { 'Retry-After' => '5' })
        extract_through_service
        expect(response.status).to eq 503
        expect(response.headers['Retry-After']).to eq('5')
        expect(body['error']).to eq('the PDF text service is busy, try again shortly')
      end

      it 'answers a misconfigured service as unavailable', :aggregate_failures do
        extract_through_service(misconfigured: true)
        expect(response.status).to eq 503
        expect(body['error']).to eq('the PDF text service is misconfigured')
      end

      it 'still answers a sheet that timed Ghostscript out as unprocessable', :aggregate_failures do
        stub_request(:post, 'http://pdftext:8080/text').to_return(status: 504, body: "timed out\n")
        extract_through_service
        expect(response.status).to eq 422
        expect(body['error']).to eq('ghostscript timed out')
      end
    end

    context 'when the extractor raises in the job' do
      before do
        allow(Chemotion::SdsExtractor).to receive(:saved_sheet_path).and_return(upload)
        allow(Chemotion::SdsExtractor).to receive(:extract).and_raise(StandardError, 'boom at /srv/secret/path')
        extract_sds
        work_off_extractions
        extract_sds
      end

      it 'answers the fixed reason without the exception text', :aggregate_failures do
        expect(response.status).to eq 422
        expect(body['error']).to eq('the safety data sheet could not be read')
        expect(response.body).not_to include('/srv/secret/path')
      end
    end

    context 'when the request itself fails' do
      before do
        allow(Chemotion::SdsExtractor).to receive(:saved_sheet_path).and_return(upload)
        allow(Chemotion::SdsExtractionCache).to receive(:key).and_raise(StandardError, 'boom at /srv/secret/path')
        extract_sds
      end

      it 'answers a server error without the exception text', :aggregate_failures do
        expect(response.status).to eq 500
        expect(body['error']).to eq('the safety data sheet could not be read')
        expect(response.body).not_to include('/srv/secret/path')
      end
    end
  end

  describe 'GET fetch_safetysheet unknown vendor triggers both' do
    let(:molecule) { create(:molecule, names: ['Water'], cas: ['7732-18-5']) }

    before do
      allow(Molecule).to receive(:find).and_return(molecule)
      allow(Chemotion::ChemicalsService).to receive_messages(thermofisher: { fisher_link: 'fisher' },
                                                             merck: { merck_link: 'merck' })
      get "/api/v1/chemicals/fetch_safetysheet/#{molecule.id}?data[vendor]=Unknown&data[option]=CAS&data[language]=en"
    end

    it 'returns both vendor links' do
      body = JSON.parse(response.body)
      expect(body).to have_key('alfa_link')
      expect(body).to have_key('merck_link')
    end
  end

  describe 'GET fetch_safetysheet with the All vendors option' do
    let(:molecule) { create(:molecule, names: ['Water'], cas: ['7732-18-5']) }
    let(:overview) do
      { 'sds_vendors' => [{ 'vendor' => 'Sigma-Aldrich', 'count' => 2, 'sds_supported' => true,
                            'products' => [{ 'merck_link' => 'https://www.sigmaaldrich.com/DE/en/sds/sigald/1',
                                             'merck_product_number' => '1' }] }],
        'catalogue_vendors' => [{ 'vendor' => 'abcr GmbH', 'count' => 1, 'sds_supported' => false,
                                  'products' => [{ 'label' => 'AB1',
                                                   'product_link' => 'https://abcr.com/de_en/AB1' }] }],
        'vendor_count' => 31,
        'pubchem_url' => 'https://pubchem.ncbi.nlm.nih.gov/compound/962#section=Chemical-Vendors' }
    end

    before do
      allow(Molecule).to receive(:find).and_return(molecule)
      allow(Chemotion::ChemicalsService).to receive(:vendor_overview).and_return(overview)
      get "/api/v1/chemicals/fetch_safetysheet/#{molecule.id}?data[vendor]=All&data[option]=CAS&data[language]=en"
    end

    it 'answers with the two vendor sets separated' do
      body = JSON.parse(response.body)
      expect(body['sds_vendors'].first['vendor']).to eq('Sigma-Aldrich')
      expect(body['catalogue_vendors'].first['vendor']).to eq('abcr GmbH')
    end

    it 'reports how many vendors PubChem lists in total' do
      expect(JSON.parse(response.body)['vendor_count']).to eq(31)
    end

    it 'links to the compound Chemical Vendors section on PubChem' do
      expect(JSON.parse(response.body)['pubchem_url']).to include('#section=Chemical-Vendors')
    end
  end

  describe 'GET fetch_safetysheet vendor branches' do
    let(:molecule) { create(:molecule, names: ['Water'], cas: ['7732-18-5']) }

    before { allow(Molecule).to receive(:find).and_return(molecule) }

    it 'returns merck_link only for Merck vendor' do
      allow(Chemotion::ChemicalsService).to receive(:merck).and_return('merck_link_val')
      get "/api/v1/chemicals/fetch_safetysheet/#{molecule.id}?data[vendor]=Merck&data[option]=CAS&data[language]=en"
      expect(response.status).to eq 200
      expect(response.body).to include('merck_link')
      expect(response.body).not_to include('alfa_link')
    end

    it 'returns alfa_link only for Thermofisher vendor' do
      allow(Chemotion::ChemicalsService).to receive(:thermofisher).and_return('alfa_link_val')
      path = "/api/v1/chemicals/fetch_safetysheet/#{molecule.id}" \
             '?data[vendor]=Thermofisher&data[option]=CAS&data[language]=en'
      get path
      expect(response.status).to eq 200
      expect(response.body).to include('alfa_link')
      expect(response.body).not_to include('merck_link')
    end
  end

  describe 'POST /api/v1/chemicals/save_manual_sds' do
    let(:chemical_data) { { cas: 64_197 }.to_json }

    # The endpoint rewrites the sample's chemical record, so the caller has to be
    # allowed to edit that sample.
    let(:own_sample) { create(:sample, collections: [create(:collection, user_id: user.id)]) }
    let(:params) do
      {
        sample_id: own_sample.id,
        vendor_info: { productNumber: 'ABC123', vendor: 'testVendor' }.to_json,
        vendor_name: 'TestVendor',
        vendor_product: 'testVendorProductInfo',
      }
    end
    let(:mock_file) { fixture_file_upload('spec/fixtures/upload.pdf', 'application/pdf') }

    let(:warden_authentication_instance) { instance_double(WardenAuthentication) }

    before do
      allow(WardenAuthentication).to receive(:new).and_return(warden_authentication_instance)
      allow(warden_authentication_instance).to receive(:current_user).and_return(user)
      allow(Chemotion::ManualSdsService).to receive(:create_manual_sds)
    end

    context 'when saving SDS is successful' do
      before do
        chemical = Chemical.new(sample_id: s.id)
        allow(Chemotion::ManualSdsService).to receive(:create_manual_sds)
          .with(anything)
          .and_return(chemical)
      end

      it 'returns a 201 created status' do
        post '/api/v1/chemicals/save_manual_sds', params: params.merge(attached_file: mock_file)
        expect(response.status).to eq 201
      end

      it 'returns a 201 created status with chemical_data' do
        post '/api/v1/chemicals/save_manual_sds', params: params.merge(
          attached_file: mock_file,
          chemical_data: chemical_data,
        )
        expect(response.status).to eq 201
      end
    end

    context 'when the sample belongs to someone else' do
      it 'refuses without calling the service' do
        post '/api/v1/chemicals/save_manual_sds',
             params: params.merge(sample_id: create(:sample).id, attached_file: mock_file)

        expect(response).to have_http_status(:unauthorized)
        expect(Chemotion::ManualSdsService).not_to have_received(:create_manual_sds)
      end
    end

    context 'when error occurs during saving SDS' do
      before do
        allow(Chemotion::ManualSdsService).to receive(:create_manual_sds)
          .with(anything)
          .and_return({ error: 'attached_file is missing' })
      end

      it 'returns a 400 status with error message' do
        post '/api/v1/chemicals/save_manual_sds', params: params
        expect(response.status).to eq 400
        expect(JSON.parse(response.body)['error']).to eq 'attached_file is missing'
      end
    end

    context 'when the service refuses the upload' do
      before do
        allow(Chemotion::ManualSdsService).to receive(:create_manual_sds)
          .and_return({ error: 'limit reached', final: true, status: 422 })
      end

      it 'passes its status and final flag through' do
        post '/api/v1/chemicals/save_manual_sds', params: params.merge(attached_file: mock_file)
        expect(response.status).to eq 422
        expect(JSON.parse(response.body)).to eq('error' => 'limit reached', 'final' => true)
      end
    end

    context 'when exception occurs' do
      before do
        allow(Chemotion::ManualSdsService).to receive(:create_manual_sds)
          .with(anything)
          .and_raise(StandardError.new('Test error'))
      end

      it 'returns a 500 status with error message' do
        post '/api/v1/chemicals/save_manual_sds', params: params.merge(attached_file: mock_file)
        expect(response.status).to eq 500
        expect(JSON.parse(response.body)['error']).to include 'Test error'
      end
    end
  end

  # ---------------------------------------------------------------------------
  # SBMM (Sequence Based Macromolecule) chemical endpoints
  # ---------------------------------------------------------------------------
  context 'with SBMM-based chemicals' do
    let(:sbmm) { create(:uniprot_sbmm) }
    let(:sbmm_sample) do
      create(:sequence_based_macromolecule_sample, sequence_based_macromolecule: sbmm, user: user,
                                                   collections: s.collections.to_a)
    end
    let(:sbmm_chemical) { create(:chemical, :for_sbmm, sequence_based_macromolecule_sample: sbmm_sample) }

    describe 'GET /api/v1/chemicals with sequence_based_macromolecule_sample_id' do
      it 'finds a chemical by sequence_based_macromolecule_sample_id' do
        sbmm_chemical # ensure created
        get '/api/v1/chemicals', params: {
          sequence_based_macromolecule_sample_id: sbmm_sample.id,
        }
        expect(response).to have_http_status(:ok)
        body = JSON.parse(response.body)
        expect(body['id']).to eq sbmm_chemical.id
      end

      it 'returns new chemical object when none exists for given SBMM sample' do
        get '/api/v1/chemicals', params: {
          sequence_based_macromolecule_sample_id: sbmm_sample.id,
        }
        expect(response).to have_http_status(:ok)
        body = JSON.parse(response.body)
        expect(body['id']).to be_nil
      end

      it 'returns 400 when neither sample_id nor sequence_based_macromolecule_sample_id is provided' do
        get '/api/v1/chemicals', params: {}
        expect(response.status).to eq 400
        expect(response.body).to include('are missing, exactly one parameter must be provided')
      end

      it 'returns 400 when both sample_id and sequence_based_macromolecule_sample_id are provided' do
        get '/api/v1/chemicals', params: {
          sample_id: s.id,
          sequence_based_macromolecule_sample_id: sbmm_sample.id,
        }
        expect(response.status).to eq 400
        expect(response.body).to include('are mutually exclusive')
      end
    end

    describe 'POST /api/v1/chemicals/create with sequence_based_macromolecule_sample_id' do
      let(:create_params) do
        {
          chemical_data: [{ 'cas' => '123-45-6' }],
          cas: '123-45-6',
          sequence_based_macromolecule_sample_id: sbmm_sample.id,
        }
      end

      it 'creates a chemical linked to the SBMM sample' do
        expect { post '/api/v1/chemicals/create', params: create_params }.to change(Chemical, :count).by(1)
        expect(response).to have_http_status(:created)
        created = Chemical.last
        expect(created.sequence_based_macromolecule_sample_id).to eq sbmm_sample.id
      end

      it 'returns error when RecordInvalid is raised' do
        allow(Chemical).to receive(:create!).and_raise(ActiveRecord::RecordInvalid.new(Chemical.new))
        post '/api/v1/chemicals/create', params: create_params
        expect(response.status).to eq 201
        expect(response.body).to include('error')
      end
    end

    describe 'PUT /api/v1/chemicals with sequence_based_macromolecule_sample_id' do
      it 'updates a chemical found by sequence_based_macromolecule_sample_id' do
        sbmm_chemical # ensure created
        put '/api/v1/chemicals', params: {
          sequence_based_macromolecule_sample_id: sbmm_sample.id,
          chemical_data: [{ 'status' => 'Available' }],
        }
        expect(response).to have_http_status(:ok)
        sbmm_chemical.reload
        expect(sbmm_chemical.chemical_data).to eq [{ 'status' => 'Available' }]
      end

      it 'returns 400 when both sample_id and sequence_based_macromolecule_sample_id are provided' do
        put '/api/v1/chemicals', params: {
          sample_id: s.id,
          sequence_based_macromolecule_sample_id: sbmm_sample.id,
          chemical_data: [{ 'status' => 'Available' }],
        }
        expect(response.status).to eq 400
        expect(response.body).to include('are mutually exclusive')
      end

      it 'returns 404 when no chemical exists for the given SBMM sample' do
        put '/api/v1/chemicals', params: {
          sequence_based_macromolecule_sample_id: sbmm_sample.id,
          chemical_data: [{ 'status' => 'Available' }],
        }
        expect(response.status).to eq 404
        expect(response.body).to include('chemical not found')
      end

      it 'nullifies sample_id when updating via sequence_based_macromolecule_sample_id' do
        sbmm_chemical # ensure created
        put '/api/v1/chemicals', params: {
          sequence_based_macromolecule_sample_id: sbmm_sample.id,
          chemical_data: [{ 'note' => 'test' }],
        }
        expect(response).to have_http_status(:ok)
        sbmm_chemical.reload
        expect(sbmm_chemical.sample_id).to be_nil
      end
    end

    describe 'mutual exclusivity validation' do
      it 'rejects a chemical that belongs to both sample and SBMM sample' do
        chem = Chemical.new(
          sample_id: s.id,
          sequence_based_macromolecule_sample_id: sbmm_sample.id,
          chemical_data: [{}],
        )
        expect(chem).not_to be_valid
        expect(chem.errors[:base]).to include(
          'Chemical can belong to either a sample or a sequence_based_macromolecule_sample, not both',
        )
      end

      it 'rejects a chemical that belongs to neither sample nor SBMM sample' do
        chem = Chemical.new(sample_id: nil, sequence_based_macromolecule_sample_id: nil, chemical_data: [{}])
        expect(chem).not_to be_valid
        expect(chem.errors[:base]).to include(
          'Chemical must belong to either a sample or a sequence_based_macromolecule_sample',
        )
      end

      it 'accepts a chemical that belongs only to a sample' do
        chem = Chemical.new(sample_id: s.id, chemical_data: [{}])
        expect(chem).to be_valid
      end

      it 'accepts a chemical that belongs only to an SBMM sample' do
        chem = Chemical.new(sequence_based_macromolecule_sample_id: sbmm_sample.id, chemical_data: [{}])
        expect(chem).to be_valid
      end
    end
  end

  describe 'authorization' do
    let(:foreign_collection) { create(:collection) }
    let(:foreign_sample) { create(:sample, collections: [foreign_collection]) }
    let!(:foreign_chemical) do
      create(:chemical, sample_id: foreign_sample.id, chemical_data: [{ 'status' => 'Available' }])
    end

    def update_foreign_chemical
      put '/api/v1/chemicals', params: { sample_id: foreign_sample.id, chemical_data: [{ 'status' => 'Ordered' }] }
    end

    def share_foreign_collection(permission, sample_detail_level, sbmm_detail_level: 10)
      create(:collection_share, collection: foreign_collection, shared_with: user,
                                permission_level: CollectionShare.permission_level(permission),
                                sample_detail_level: sample_detail_level,
                                sequencebasedmacromoleculesample_detail_level: sbmm_detail_level)
    end

    context 'when the sample is in no collection the user owns or is shared' do
      it 'refuses to read the chemical' do
        get "/api/v1/chemicals?sample_id=#{foreign_sample.id}"
        expect(response).to have_http_status(:unauthorized)
      end

      it 'refuses to update the chemical' do
        update_foreign_chemical
        expect(response).to have_http_status(:unauthorized)
        expect(foreign_chemical.reload.chemical_data).to eq [{ 'status' => 'Available' }]
      end

      it 'refuses to create a chemical' do
        params = { sample_id: foreign_sample.id, cas: '64-17-5', chemical_data: [{ 'status' => 'Ordered' }] }
        expect { post '/api/v1/chemicals/create', params: params }.not_to change(Chemical, :count)
        expect(response).to have_http_status(:unauthorized)
      end

      it 'refuses to save a vendor safety data sheet' do
        allow(Chemotion::ChemicalsService).to receive(:save_vendor_sheet)
        post '/api/v1/chemicals/save_safety_datasheet',
             params: { sample_id: foreign_sample.id, cas: '64-17-5', chemical_data: [{ 'status' => 'Ordered' }] }
        expect(response).to have_http_status(:unauthorized)
        expect(Chemotion::ChemicalsService).not_to have_received(:save_vendor_sheet)
      end

      it 'refuses to save an uploaded safety data sheet' do
        allow(Chemotion::ManualSdsService).to receive(:create_manual_sds)
        post '/api/v1/chemicals/save_manual_sds',
             params: { sample_id: foreign_sample.id, vendor_info: '{}', vendor_name: 'Vendor',
                       vendor_product: 'vendorProductInfo',
                       attached_file: fixture_file_upload('spec/fixtures/upload.pdf', 'application/pdf') }
        expect(response).to have_http_status(:unauthorized)
        expect(Chemotion::ManualSdsService).not_to have_received(:create_manual_sds)
      end

      it 'refuses an unknown sample id' do
        get "/api/v1/chemicals?sample_id=#{foreign_sample.id + 100_000}"
        expect(response).to have_http_status(:unauthorized)
      end

      it 'checks the declared sample, not an undeclared SBMM id the user owns' do
        own_sbmm_sample = create(:sequence_based_macromolecule_sample,
                                 sequence_based_macromolecule: create(:uniprot_sbmm),
                                 user: user, collections: s.collections.to_a)
        allow(Chemotion::ChemicalsService).to receive(:save_vendor_sheet)
        post '/api/v1/chemicals/save_safety_datasheet',
             params: { sample_id: foreign_sample.id, sequence_based_macromolecule_sample_id: own_sbmm_sample.id,
                       cas: '64-17-5', chemical_data: [{ 'status' => 'Ordered' }] }
        expect(response).to have_http_status(:unauthorized)
        expect(Chemotion::ChemicalsService).not_to have_received(:save_vendor_sheet)
      end
    end

    context 'when shared read-only with full sample detail' do
      before { share_foreign_collection(:read_elements, 10) }

      it 'returns the chemical' do
        get "/api/v1/chemicals?sample_id=#{foreign_sample.id}"
        expect(response).to have_http_status(:ok)
        expect(response.parsed_body['id']).to eq foreign_chemical.id
      end

      it 'refuses to update the chemical' do
        update_foreign_chemical
        expect(response).to have_http_status(:unauthorized)
      end
    end

    context 'when shared read-only below full sample detail' do
      before { share_foreign_collection(:read_elements, 2) }

      it 'refuses to read the chemical' do
        get "/api/v1/chemicals?sample_id=#{foreign_sample.id}"
        expect(response).to have_http_status(:unauthorized)
      end
    end

    context 'when shared for editing with full sample detail' do
      before { share_foreign_collection(:edit_elements, 10) }

      it 'updates the chemical' do
        update_foreign_chemical
        expect(response).to have_http_status(:ok)
        expect(foreign_chemical.reload.chemical_data).to eq [{ 'status' => 'Ordered' }]
      end

      it 'creates a chemical' do
        params = { sample_id: foreign_sample.id, cas: '64-17-5', chemical_data: [{ 'status' => 'Ordered' }] }
        expect { post '/api/v1/chemicals/create', params: params }.to change(Chemical, :count).by(1)
        expect(response).to have_http_status(:created)
      end

      it 'saves a vendor safety data sheet' do
        allow(Chemotion::ChemicalsService).to receive(:save_vendor_sheet).and_return(foreign_chemical)
        post '/api/v1/chemicals/save_safety_datasheet',
             params: { sample_id: foreign_sample.id, cas: '64-17-5', chemical_data: [{ 'status' => 'Ordered' }] }
        expect(response).to have_http_status(:created)
        expect(Chemotion::ChemicalsService).to have_received(:save_vendor_sheet)
      end
    end

    context 'when shared for editing below full sample detail' do
      before { share_foreign_collection(:edit_elements, 2) }

      it 'refuses to update the chemical' do
        update_foreign_chemical
        expect(response).to have_http_status(:unauthorized)
      end
    end

    context 'with an SBMM sample in a foreign collection' do
      let(:foreign_sbmm_sample) do
        create(:sequence_based_macromolecule_sample, sequence_based_macromolecule: create(:uniprot_sbmm),
                                                     user: foreign_collection.user,
                                                     collections: [foreign_collection])
      end

      it 'refuses to read, create or update its chemical' do
        params = { sequence_based_macromolecule_sample_id: foreign_sbmm_sample.id }
        get '/api/v1/chemicals', params: params
        expect(response).to have_http_status(:unauthorized)
        post '/api/v1/chemicals/create',
             params: params.merge(cas: '64-17-5', chemical_data: [{ 'status' => 'Ordered' }])
        expect(response).to have_http_status(:unauthorized)
        put '/api/v1/chemicals', params: params.merge(chemical_data: [{ 'status' => 'Ordered' }])
        expect(response).to have_http_status(:unauthorized)
      end

      it 'checks the SBMM detail level, not the sample detail level' do
        share_foreign_collection(:read_elements, 10, sbmm_detail_level: 2)
        get '/api/v1/chemicals', params: { sequence_based_macromolecule_sample_id: foreign_sbmm_sample.id }
        expect(response).to have_http_status(:unauthorized)
      end

      it 'returns the chemical at full SBMM detail' do
        share_foreign_collection(:read_elements, 2, sbmm_detail_level: 10)
        get '/api/v1/chemicals', params: { sequence_based_macromolecule_sample_id: foreign_sbmm_sample.id }
        expect(response).to have_http_status(:ok)
      end

      it 'refuses an unknown SBMM sample id' do
        get '/api/v1/chemicals', params: { sequence_based_macromolecule_sample_id: foreign_sbmm_sample.id + 100_000 }
        expect(response).to have_http_status(:unauthorized)
      end
    end
  end

  describe 'POST extract SDS /api/v1/chemicals/extract_sds' do
    let(:own_sample) { create(:sample, collections: [create(:collection, user_id: user.id)]) }

    let!(:foreign_sample) { create(:sample) }

    before { create(:chemical, sample_id: own_sample.id) }

    it 'refuses a sample the caller may not edit, without queueing a job' do
      expect do
        post '/api/v1/chemicals/extract_sds', params: { sample_id: foreign_sample.id }.to_json,
                                              headers: { 'CONTENT_TYPE' => 'application/json' }
      end.not_to change(ExtractSdsJob.queue_adapter.enqueued_jobs, :size)

      expect(response).to have_http_status(:forbidden)
    end

    it 'returns 404 for a sample that does not exist' do
      post '/api/v1/chemicals/extract_sds', params: { sample_id: s.id + 100_000 }.to_json,
                                            headers: { 'CONTENT_TYPE' => 'application/json' }

      expect(response).to have_http_status(:not_found)
    end

    it 'reports the missing provider only once the caller is allowed the sample' do
      post '/api/v1/chemicals/extract_sds', params: { sample_id: own_sample.id }.to_json,
                                            headers: { 'CONTENT_TYPE' => 'application/json' }

      expect(response).to have_http_status(:service_unavailable)
    end

    it 'reports a missing chemical before a missing provider' do
      bare_sample = create(:sample, collections: [create(:collection, user_id: user.id)])
      post '/api/v1/chemicals/extract_sds', params: { sample_id: bare_sample.id }.to_json,
                                            headers: { 'CONTENT_TYPE' => 'application/json' }

      expect(response).to have_http_status(:not_found)
    end

    context 'with a provider configured' do
      let(:link) { '/safety_sheets/merck/33009_0123456789abcdef.pdf' }

      before { allow(LlmProviderResolver).to receive(:resolve).and_return(true) }

      def extract(params)
        post '/api/v1/chemicals/extract_sds', params: { sample_id: own_sample.id, **params }.to_json,
                                              headers: { 'CONTENT_TYPE' => 'application/json' }
      end

      # A row as the delayed_job adapter writes it.
      def queue_job(sample_id)
        job = ExtractSdsJob.new(sample_id: sample_id, user_id: user.id, sheet_path: nil)
        wrapper = ActiveJob::QueueAdapters::DelayedJobAdapter::JobWrapper.new(job.serialize)
        Delayed::Job.enqueue(wrapper, queue: 'extract_sds')
      end

      def record_run(times)
        run = { 'job_id' => 'earlier-job', 'token' => 'earlier-run', **times }
        Chemical.find_by(sample_id: own_sample.id).update!(chemical_data: [{ 'extraction_run' => run }])
      end

      it 'queues the job for the sheet the caller names' do
        expect { extract(path: link) }.to have_enqueued_job(ExtractSdsJob)
          .with(sample_id: own_sample.id, user_id: user.id, sheet_path: link)
        expect(response).to have_http_status(:accepted)
      end

      it 'leaves the sheet to the job when none is named' do
        expect { extract({}) }.to have_enqueued_job(ExtractSdsJob)
          .with(sample_id: own_sample.id, user_id: user.id, sheet_path: nil)
      end

      it 'refuses a path that is not a saved sheet, without queueing a job' do
        expect { extract(path: '/etc/passwd') }.not_to have_enqueued_job(ExtractSdsJob)
        expect(response).to have_http_status(:bad_request)
      end

      it 'answers an unexpected failure with a server error that names no internals' do
        allow(ExtractSdsJob).to receive(:perform_later).and_raise(StandardError, 'queue connection lost')
        extract({})

        expect(response).to have_http_status(:internal_server_error)
        expect(JSON.parse(response.body)['error']).not_to include('queue connection lost')
      end

      it 'refuses a second extraction while the first is running, without queueing a job' do
        record_run('started_at' => 1.minute.ago.iso8601)

        expect { extract({}) }.not_to have_enqueued_job(ExtractSdsJob)
        expect(response).to have_http_status(:conflict)
        expect(JSON.parse(response.body)).to eq('error' => 'An extraction is already running for this sample.')
      end

      it 'refuses a second extraction while the first still waits in the queue' do
        queue_job(own_sample.id)

        expect { extract({}) }.not_to have_enqueued_job(ExtractSdsJob)
        expect(response).to have_http_status(:conflict)
      end

      it 'accepts an extraction while another sample waits in the queue' do
        queue_job("#{own_sample.id}0".to_i)

        expect { extract({}) }.to have_enqueued_job(ExtractSdsJob)
        expect(response).to have_http_status(:accepted)
      end

      it 'accepts an extraction when the queued one is too old to be alive' do
        queue_job(own_sample.id).update!(created_at: (Delayed::Worker.max_run_time + 1.minute).ago)

        expect { extract({}) }.to have_enqueued_job(ExtractSdsJob)
        expect(response).to have_http_status(:accepted)
      end

      it 'accepts an extraction once the last run has finished' do
        record_run('started_at' => 1.minute.ago.iso8601, 'finished_at' => Time.current.iso8601)

        expect { extract({}) }.to have_enqueued_job(ExtractSdsJob)
        expect(response).to have_http_status(:accepted)
      end

      it 'accepts an extraction once the last run is too old to be alive' do
        record_run('started_at' => (Delayed::Worker.max_run_time + 1.minute).ago.iso8601)

        expect { extract({}) }.to have_enqueued_job(ExtractSdsJob)
        expect(response).to have_http_status(:accepted)
      end
    end
  end
end
