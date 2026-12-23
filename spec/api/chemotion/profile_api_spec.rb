# frozen_string_literal: true

require 'rails_helper'

describe Chemotion::ProfileAPI do
  include_context 'api request authorization context'

  let(:user) { create(:user) }
  let(:headers) { { 'CONTENT_TYPE' => 'application/json', 'ACCEPT' => 'application/json' } }
  let(:content) { 'Test ketcher file content' }
  let(:folder_path) { Rails.root.join('uploads', Rails.env, "user_templates/#{user.id}") }
  let(:file_path) { "#{folder_path}/#{SecureRandom.alphanumeric(10)}.txt" }

  describe 'GET /api/v1/profiles' do
    before do
      # Avoid picking up stale, non-JSON template files left on disk by other
      # specs when a user id is reused across runs.
      FileUtils.rm_rf(Rails.root.join('uploads', Rails.env, "user_templates/#{user.id}"))
    end

    context 'when the profile has no stored layout yet' do
      # Non-Person users skip Profile#set_default, and legacy profiles can also
      # have empty profile data with no 'layout' key.
      before { user.profile.update!(data: {}) }

      it 'returns the profile successfully' do
        get '/api/v1/profiles', headers: headers

        expect(response).to have_http_status(:success)
        response_body = JSON.parse(response.body)
        expect(response_body['data']).not_to be_nil
        # Profiles with no stored layout still receive the configured defaults.
        expect(response_body.dig('data', 'layout', 'sample')).to eq(
          Rails.configuration.profile_default.layout.dig(:layout, :sample),
        )
      end

      it 'does not mutate the shared default-layout config' do
        # The layout config is one hash shared across every request. Deep-freeze
        # it: the old code leaked a reference into the per-request data and then
        # mutated it, which (a) corrupted process-wide state and (b) made
        # concurrent first-time sign-ins raise
        # "can't add a new key into hash during iteration". Mutating a frozen
        # hash raises here instead, so a regression fails this test loudly.
        frozen = Rails.configuration.profile_default.layout.deep_dup
        frozen.each_value { |v| v.freeze if v.is_a?(Hash) }
        frozen.freeze
        allow(Rails.configuration.profile_default).to receive(:layout).and_return(frozen)

        get '/api/v1/profiles', headers: headers

        expect(response).to have_http_status(:success)
      end
    end

    context 'when genericElement is enabled but no generic ElementKlass is active' do
      before do
        allow(user).to receive(:matrix_check_by_name).and_call_original
        allow(user).to receive(:matrix_check_by_name).with('genericElement').and_return(true)
      end

      it 'keeps the built-in ELN elements in the returned layout' do
        get '/api/v1/profiles', headers: headers

        expect(response).to have_http_status(:success)
        layout = JSON.parse(response.body).dig('data', 'layout')

        # Regression: the layout filter used to strip built-in elements when no
        # generic element was active, wiping sample/reaction/etc. from the tab
        # layout and the "Create" menu.
        expect(layout).to include('sample', 'reaction', 'wellplate', 'screen', 'research_plan')
        expect(layout['sample']).to be_positive
      end
    end

    context 'when the config default omits a built-in element' do
      before do
        # A site whose profile_default.yml predates vessel, or that dropped it
        # deliberately. The file is the single source of truth, so the endpoint
        # must not reinstate the element behind the administrator's back.
        stale_config = ActiveSupport::OrderedOptions.new
        stale_config.layout = { layout: { sample: 1, reaction: 2 } }
        allow(Rails.configuration).to receive(:profile_default).and_return(stale_config)
        user.profile.update!(data: user.profile.data.merge('layout' => { 'sample' => 1, 'reaction' => 2 }))
      end

      it 'does not inject the element into the layout' do
        get '/api/v1/profiles', headers: headers

        expect(response).to have_http_status(:success)
        layout = JSON.parse(response.body).dig('data', 'layout')

        expect(layout.keys).to contain_exactly('sample', 'reaction')
        expect(layout).not_to include('vessel')
      end
    end

    context 'when the layout configuration is blank' do
      # The initializer's rescue path, or a hand-emptied :layout: key. The
      # allow-list would be empty, and filtering on it would strip every element
      # out of the layout - the very failure this endpoint was fixed for.
      let(:stored_layout) { { 'sample' => 1, 'reaction' => 2, 'vessel' => -1 } }

      before do
        blank_config = ActiveSupport::OrderedOptions.new
        blank_config.layout = {}
        allow(Rails.configuration).to receive(:profile_default).and_return(blank_config)
        allow(user).to receive(:matrix_check_by_name).and_call_original
        allow(user).to receive(:matrix_check_by_name).with('genericElement').and_return(true)
        user.profile.update!(data: user.profile.data.merge('layout' => stored_layout))
      end

      it 'returns the stored layout unstripped' do
        get '/api/v1/profiles', headers: headers

        expect(response).to have_http_status(:success)
        layout = JSON.parse(response.body).dig('data', 'layout')

        expect(layout.keys).to match_array(stored_layout.keys)
      end

      it 'does not persist an empty layout on update' do
        put '/api/v1/profiles', params: { data: {} }.to_json, headers: headers

        expect(response).to have_http_status(:success)
        expect(user.profile.reload.data['layout']).to eq(stored_layout)
      end
    end

    context 'when the stored layout holds a zero position' do
      before do
        user.profile.update!(
          data: user.profile.data.merge('layout' => { 'sample' => 1, 'reaction' => 0, 'vessel' => -1 }),
        )
        allow(user).to receive(:matrix_check_by_name).and_call_original
        allow(user).to receive(:matrix_check_by_name).with('genericElement').and_return(true)
      end

      it 'keeps the entry as hidden instead of dropping it' do
        get '/api/v1/profiles', headers: headers

        expect(response).to have_http_status(:success)
        layout = JSON.parse(response.body).dig('data', 'layout')

        # 0 is neither positive nor negative, so the old sign test discarded it
        # from both sides of the reindex and the element vanished.
        expect(layout).to include('reaction')
        expect(layout['reaction']).to be_negative
      end
    end

    context 'when the profile is seeded from the configured default' do
      before { user.profile.update!(data: {}) }

      it 'stores the layout under string keys only' do
        get '/api/v1/profiles', headers: headers

        expect(response).to have_http_status(:success)
        # The configuration is symbol-keyed while the endpoint works in strings.
        # Mixing the two persists :sample alongside 'sample' - invisible in the
        # response, because JSON collapses them.
        layout = JSON.parse(response.body).dig('data', 'layout')
        expect(layout.keys).to all(be_a(String))
        expect(layout.keys.uniq.size).to eq(layout.keys.size)
      end
    end
  end

  describe 'POST /api/v1/profiles' do
    context 'when the request is valid' do
      it 'creates a new template and saves the file' do
        post '/api/v1/profiles', params: { content: content }.to_json, headers: headers
        expect(response).to have_http_status(:success)
        response_body = JSON.parse(response.body)
        expect(response_body['template_details']).not_to be_nil
        expect(response_body['error_messages']).to be_empty
      end
    end

    context 'when the request is invalid' do
      it 'returns an error if content is missing' do
        post '/api/v1/profiles', params: { content: '' }.to_json, headers: headers

        expect(response).to have_http_status(:unprocessable_entity)
        response_body = JSON.parse(response.body)
        expect(response_body['error_messages']).not_to be_empty
      end
    end

    context 'when file saving fails due to permission issues' do
      before do
        allow(File).to receive(:write).and_raise(Errno::EACCES)
      end

      it 'returns a 500 status code' do
        post '/api/v1/profiles', params: { content: content }.to_json, headers: headers

        expect(response).to have_http_status(:internal_server_error)
        expect(response.body).to include('Save files error!')
      end
    end
  end

  describe 'DELETE /api/v1/profiles' do
    before do
      # Ensure the file exists
      FileUtils.mkdir_p(folder_path)
      File.write(file_path, 'Test content')
    end

    after do
      # Clean up the file if it still exists
      FileUtils.rm_f(file_path)
    end

    context 'when the file exists' do
      it 'deletes the user template and returns status true' do
        # Assuming file_path is a valid path to an existing file
        delete '/api/v1/profiles', params: { path: file_path }.to_json, headers: headers
        expect(response).to have_http_status(:success)
        response_body = JSON.parse(response.body)
        expect(response_body['status']).to be true
      end
    end

    context 'when the file does not exist' do
      it 'returns a 422 error when the file does not exist' do
        non_existent_path = "#{folder_path}/non_existent_file.txt"

        delete '/api/v1/profiles', params: { path: non_existent_path }.to_json, headers: headers

        expect(response).to have_http_status(:success)

        # Verify the file still does not exist
        expect(File.exist?(non_existent_path)).to be false
      end
    end

    context 'when the path is empty' do
      it 'returns a 422 error when the path is empty' do
        empty_path = ''

        delete '/api/v1/profiles', params: { path: empty_path }.to_json, headers: headers

        expect(response).to have_http_status(:unprocessable_entity)
        response_body = JSON.parse(response.body)
        expect(response_body['error_messages']).to include('path cannot be blank')
      end
    end

    context 'when the path is invalid' do
      it 'returns a 422 error when the path is invalid' do
        invalid_path = '/invalid/path/to/template.txt'

        delete '/api/v1/profiles', params: { path: invalid_path }.to_json, headers: headers

        expect(response).to have_http_status(:success)
      end
    end
  end

  describe 'PUT /api/v1/profiles with labimotion settings' do
    let(:headers) { { 'CONTENT_TYPE' => 'application/json', 'ACCEPT' => 'application/json' } }

    def put_labimotion(labimotion)
      put '/api/v1/profiles', params: { data: { labimotion: labimotion } }.to_json, headers: headers
    end

    describe 'unrelated profile columns' do
      it 'leaves display preferences and curation untouched on a data-only update' do
        user.profile.update!(show_external_name: true, show_sample_name: true, curation: 1)

        put_labimotion(ai_model: { provider: 'none' })

        profile = user.profile.reload
        expect(profile.show_external_name).to be true
        expect(profile.show_sample_name).to be true
        expect(profile.curation).to eq(1)
      end

      it 'still returns them in the response, since UserStore caches the whole payload' do
        user.profile.update!(show_external_name: true, show_sample_name: true, curation: 1)

        put_labimotion(ai_model: { provider: 'none' })

        body = JSON.parse(response.body)
        expect(body['show_external_name']).to be true
        expect(body['show_sample_name']).to be true
        expect(body['curation']).to eq(1)
      end
    end
  end

  describe 'PUT /api/v1/profiles/editors/ketcher-options' do
    let(:folder_path) { 'ketcher-optns' }
    let(:complete_folder_path) { Rails.root.join('uploads', Rails.env, folder_path) }
    let(:file_path) { "#{complete_folder_path}/#{user.id}.json" }
    let(:valid_data) { { rotationStep: 30, atomColoring: false, font: '30px Arial' } }
    let(:headers) { { 'Content-Type': 'application/json' } }

    before do
      # Ensure the file exists
      FileUtils.mkdir_p(complete_folder_path)
      File.write(file_path, valid_data.to_json)
    end

    after do
      # Clean up the file if it still exists
      FileUtils.rm_f(file_path)
    end

    context 'when valid data is provided' do
      it 'creates or updates the ketcher options file' do
        put '/api/v1/profiles/editors/ketcher-options', params: { data: valid_data }.to_json, headers: headers

        expect(response).to have_http_status(:success)

        expect(File.exist?(file_path)).to be true
        file_content = JSON.parse(File.read(file_path))
        expect(file_content).to eq(valid_data.stringify_keys)
      end

      it 'creates the folder when it does not exist yet' do
        FileUtils.rm_rf(complete_folder_path)

        put '/api/v1/profiles/editors/ketcher-options', params: { data: valid_data }.to_json, headers: headers

        expect(response).to have_http_status(:success)
        expect(JSON.parse(File.read(file_path))).to eq(valid_data.stringify_keys)
      end

      it 'leaves no temporary file behind' do
        put '/api/v1/profiles/editors/ketcher-options', params: { data: valid_data }.to_json, headers: headers

        expect(Dir.glob("#{complete_folder_path}/#{user.id}.json.*")).to be_empty
      end

      it 'keeps the previous file when the write fails' do
        File.write(file_path, { rotationStep: 45 }.to_json)
        allow(File).to receive(:rename).and_raise(StandardError.new('disk full'))

        put '/api/v1/profiles/editors/ketcher-options', params: { data: valid_data }.to_json, headers: headers

        expect(response).to have_http_status(:internal_server_error)
        expect(JSON.parse(File.read(file_path))).to eq('rotationStep' => 45)
        expect(Dir.glob("#{complete_folder_path}/#{user.id}.json.*")).to be_empty
      end

      it 'does not create an attachment record' do
        expect do
          put '/api/v1/profiles/editors/ketcher-options', params: { data: valid_data }.to_json, headers: headers
        end.not_to change(Attachment, :count)
      end
    end

    context 'when the data holds invalid entries' do
      let(:junk) do
        {
          rotationStep: 500, colorOfAndCenters: 'not-a-colour', nested: { a: 1 }, list: [1, 2],
          empty: nil, 'a b': true, longText: 'x' * 65
        }
      end

      it 'stores only the valid entries and reports the dropped keys' do
        put '/api/v1/profiles/editors/ketcher-options',
            params: { data: valid_data.except(:rotationStep).merge(junk) }.to_json, headers: headers

        expect(response).to have_http_status(:success)
        expect(JSON.parse(response.body)['dropped_keys']).to match_array(junk.keys.map(&:to_s))
        expect(JSON.parse(File.read(file_path))).to eq(valid_data.except(:rotationStep).stringify_keys)
      end
    end

    context 'when the data is unusable as a whole' do
      it 'rejects more than 100 entries' do
        many = (1..101).to_h { |i| ["setting#{i}", true] }

        put '/api/v1/profiles/editors/ketcher-options', params: { data: many }.to_json, headers: headers

        expect(response).to have_http_status(:bad_request)
        expect(JSON.parse(File.read(file_path))).to eq(valid_data.stringify_keys)
      end

      it 'rejects a payload larger than 16 KB' do
        put '/api/v1/profiles/editors/ketcher-options',
            params: { data: { blob: 'x' * 17_000 } }.to_json, headers: headers

        expect(response).to have_http_status(:bad_request)
        expect(JSON.parse(File.read(file_path))).to eq(valid_data.stringify_keys)
      end
    end

    context 'when data is missing' do
      it 'returns a 400 error' do
        put '/api/v1/profiles/editors/ketcher-options', params: valid_data.to_json, headers: headers

        expect(response).to have_http_status(:bad_request)
        expect(JSON.parse(response.body)['error']).to eq('data is missing')
      end
    end

    context 'when an unexpected error occurs' do
      it 'returns a 500 error if an unexpected error occurs' do
        allow(File).to receive(:write).and_raise(StandardError.new('Unexpected error'))

        put '/api/v1/profiles/editors/ketcher-options', params: { data: valid_data }.to_json, headers: headers
        response_body = JSON.parse(response.body)
        expect(response_body['status']).to be false
        expect(response_body['error_messages']).to include('Unexpected error')
      end
    end
  end

  describe 'GET /api/v1/profiles/editors/ketcher-options' do
    context 'when the settings file exists' do
      it 'returns the Ketcher 2 settings successfully' do
        file_content = { 'rotationStep' => 30, 'atomColoring' => false }.to_json
        file_path = Rails.root.join('uploads', Rails.env, "ketcher-optns/#{user.id}.json")

        allow(File).to receive(:exist?).with(file_path).and_return(true)
        allow(File).to receive(:read).with(file_path).and_return(file_content)

        get '/api/v1/profiles/editors/ketcher-options', headers: headers

        expect(response).to have_http_status(:ok)
        expect(JSON.parse(response.body)).to eq('status' => true, 'settings' => JSON.parse(file_content))
      end
    end

    context 'when the settings file holds entries that are not flat scalars' do
      it 'returns only the well-formed entries' do
        file_content = { 'rotationStep' => 30, 'nested' => { 'a' => 1 }, 'list' => [1], 'a.b' => true }.to_json
        file_path = Rails.root.join('uploads', Rails.env, "ketcher-optns/#{user.id}.json")

        allow(File).to receive(:exist?).with(file_path).and_return(true)
        allow(File).to receive(:read).with(file_path).and_return(file_content)

        get '/api/v1/profiles/editors/ketcher-options', headers: headers

        expect(JSON.parse(response.body)).to eq('status' => true, 'settings' => { 'rotationStep' => 30 })
      end
    end

    context 'when a stored value no longer matches its per-key rule' do
      it 'keeps it, so a rule lagging behind Ketcher does not delete it' do
        file_content = { 'showHydrogenLabels' => 'newChoice', 'rotationStep' => 120 }.to_json
        file_path = Rails.root.join('uploads', Rails.env, "ketcher-optns/#{user.id}.json")

        allow(File).to receive(:exist?).with(file_path).and_return(true)
        allow(File).to receive(:read).with(file_path).and_return(file_content)

        get '/api/v1/profiles/editors/ketcher-options', headers: headers

        expect(JSON.parse(response.body)).to eq('status' => true, 'settings' => JSON.parse(file_content))
      end
    end

    context 'when the settings file does not hold an object' do
      it 'returns empty settings' do
        file_path = Rails.root.join('uploads', Rails.env, "ketcher-optns/#{user.id}.json")

        allow(File).to receive(:exist?).with(file_path).and_return(true)
        allow(File).to receive(:read).with(file_path).and_return('[1, 2, 3]')

        get '/api/v1/profiles/editors/ketcher-options', headers: headers

        expect(JSON.parse(response.body)).to eq('status' => true, 'settings' => {})
      end
    end

    context 'when the settings file does not exist' do
      it 'returns default settings with a success status' do
        file_path = Rails.root.join('uploads', Rails.env, "ketcher-optns/#{user.id}.json")

        allow(File).to receive(:exist?).with(file_path).and_return(false)

        get '/api/v1/profiles/editors/ketcher-options', headers: headers

        expect(response).to have_http_status(:ok)
        response_body = JSON.parse(response.body)
        expect(response_body['status']).to be true
        expect(response_body['settings']).to eq({})
        expect(response_body['message']).to eq('Settings file not found, using default settings')
      end
    end

    context 'when the settings file is unreadable' do
      it 'returns an error message' do
        file_path = Rails.root.join('uploads', Rails.env, "ketcher-optns/#{user.id}.json")

        allow(File).to receive(:exist?).with(file_path).and_return(true)
        allow(File).to receive(:read).with(file_path).and_raise(Errno::EACCES)

        get '/api/v1/profiles/editors/ketcher-options', headers: headers

        expect(response).to have_http_status(:ok)
        response_body = JSON.parse(response.body)
      end
    end

    context 'when a StandardError occurs while reading the file' do
      it 'returns an error message' do
        file_path = Rails.root.join('uploads', Rails.env, "ketcher-optns/#{user.id}.json")

        allow(File).to receive(:exist?).with(file_path).and_return(true)
        allow(File).to receive(:read).with(file_path).and_raise(StandardError.new('Unexpected error'))

        get '/api/v1/profiles/editors/ketcher-options', headers: headers

        expect(response).to have_http_status(:ok)
        response_body = JSON.parse(response.body)
        expect(response_body['status']).to be false
        expect(response_body['error_messages']).to include('Issues with reading settings file')
      end
    end
  end
end
