# frozen_string_literal: true

require 'rails_helper'

describe Chemotion::UserAPI do
  include_context 'api request authorization context'

  describe 'GET /api/v1/users/name' do
    let(:query_param) { "name=#{name_param}&type=Group,Person" }

    before do
      create(:person, first_name: 'Jane', last_name: 'Doe')
      create(:person, first_name: 'Jill', last_name: 'Notfound')
      create(:group, first_name: 'Doe', last_name: 'Group Test')

      get "/api/v1/users/name.json?#{query_param}"
    end

    context 'when name is given' do
      let(:name_param) { 'Doe' }

      it 'returns 3 matched user and group names' do
        expect(JSON.parse(response.body)['users'].length).to eq(3)
      end

      it 'returns data from 2 people and 1 group' do
        expect(
          JSON.parse(response.body)['users'].pluck('type'),
        ).to contain_exactly('Person', 'Person', 'Group')
      end
    end

    context 'when name is missing' do
      let(:query_param) { '' }

      it 'returns an empty array' do
        expect(JSON.parse(response.body)['error']).to eq('name is missing')
      end
    end

    context 'when name is empty' do
      let(:name_param) { '' }

      it 'returns an empty array' do
        expect(JSON.parse(response.body)['users'].length).to eq(0)
      end
    end
  end

  describe 'GET /api/v1/users/current' do
    context 'when authorization runs via session' do
      let(:expected_response) do
        Entities::UserEntity.represent(user, root: :user, with_tokens: true).to_json
      end

      before do
        get '/api/v1/users/current'
      end

      it 'returns current user' do
        expect(response.body).to eq(expected_response)
      end
    end

    context 'when authorization runs via jwt' do
      include_context 'api request jwt context'

      let(:expected_response) do
        Entities::UserEntity.represent(jwt_user.reload, root: :user, with_tokens: true).to_json
      end

      before do
        get '/api/v1/users/current', headers: jwt_request_header
      end

      it 'returns current user' do
        expect(response.body).to eq(expected_response)
      end

      context 'when token is invalid' do
        let(:jwt_token) { 42 }

        it 'returns 401 unauthorized status code' do
          expect(response).to have_http_status :unauthorized
        end
      end
    end
  end

  describe 'GET /api/v1/users/list_editors' do
    before do
      allow(user).to receive(:matrix_check_by_name).and_return(false)
      allow(user).to receive(:matrix_check_by_name).with('chemdrawEditor').and_return(true)
      allow(user).to receive(:matrix_check_by_name).with('ketcherEditor').and_return(true)
    end

    it 'lists the enabled editors with their enabled_structure_editors.* value' do
      get '/api/v1/users/list_editors'

      expect(parsed_json_response).to eq(
        [
          { 'label' => 'chemdrawEditor (chemdraw)', 'value' => 'chemdraw' },
          { 'label' => 'ketcherEditor (ketcher)', 'value' => 'ketcher' },
        ],
      )
    end

    it 'takes the value from AppConfig' do
      allow(AppConfig).to receive(:get).and_call_original
      allow(AppConfig).to receive(:get).with('enabled_structure_editors.ketcher').and_return('ketcher2')

      get '/api/v1/users/list_editors'

      expect(parsed_json_response).to include({ 'label' => 'ketcherEditor (ketcher)', 'value' => 'ketcher2' })
    end

    it 'returns an empty list when no editor is enabled for the user' do
      allow(user).to receive(:matrix_check_by_name).and_return(false)

      get '/api/v1/users/list_editors'

      expect(parsed_json_response).to eq([])
    end
  end

  describe 'GET /api/v1/users/omniauth_providers' do
    before do
      get '/api/v1/users/omniauth_providers'
    end

    it 'returns the omniauth providers enabled for the tenant' do
      expect(parsed_json_response['providers']).to eq(Chemotion::OmniauthProviders.new.enabled.map(&:to_s))
    end

    context 'when github is enabled' do
      around do |example|
        ENV['OMNIAUTH__GITHUB__ENABLE'] = 'true'
        example.run
      ensure
        ENV.delete('OMNIAUTH__GITHUB__ENABLE')
      end

      it 'names it' do
        expect(parsed_json_response['providers']).to eq(['github'])
      end
    end

    # Regression: this used to serialize the whole current_user object, leaking
    # encrypted_otp_secret/otp_secret/otp_backup_codes to any authenticated user.
    it "returns only the current user's linked providers" do
      expect(parsed_json_response['current_user']).to eq('providers' => nil)
    end

    context 'when the user has linked providers' do
      let(:user) { create(:person, providers: { 'github' => { 'uid' => '123' } }) }

      it "returns the user's linked providers" do
        expect(parsed_json_response['current_user']['providers']).to eq('github' => { 'uid' => '123' })
      end
    end
  end

  describe 'PUT /api/v1/users/update_counter' do
    before do
      put '/api/v1/users/update_counter', params: { type: 'samples', counter: 5 }, as: :json
    end

    it 'updates the given counter and preserves the others' do
      expect(parsed_json_response['counters']).to eq('samples' => '5', 'reactions' => '0', 'wellplates' => '0')
    end
  end

  describe 'GET /api/v1/users/scifinder' do
    context 'when no credential exists for the current user' do
      before { get '/api/v1/users/scifinder' }

      it 'returns an empty credential' do
        expect(parsed_json_response).to eq(
          'id' => nil, 'access_token' => nil, 'refresh_token' => nil, 'expires_at' => nil, 'updated_at' => nil,
        )
      end
    end

    context 'when a credential exists for the current user' do
      let!(:credential) do
        ScifinderNCredential.create!(
          created_by: user.id, access_token: 'tok', refresh_token: 'ref', expires_at: 1.day.from_now,
        )
      end

      before { get '/api/v1/users/scifinder' }

      it "returns the current user's credential" do
        expect(parsed_json_response['id']).to eq(credential.id)
        expect(parsed_json_response['access_token']).to eq('tok')
      end
    end
  end

  describe 'GET /api/v1/users/devices' do
    # named against creation order, so the sort is not satisfied by id order
    let(:own_device) { create(:device, :novnc_settings, name: 'Zeta NMR', novnc_password: 'vnc-password') }
    let(:group_device) { create(:device, :novnc_settings, name: 'Alpha IR') }
    let!(:unrelated_device) { create(:device).tap { |device| device.people << create(:person) } }
    let!(:group) { create(:group, admins: [user], users: [user]) }

    before do
      own_device.people << user
      group_device.groups << group
      get '/api/v1/users/devices'
    end

    it "returns the user's own devices and their groups' devices" do
      ids = parsed_json_response['currentDevices'].pluck('id')
      expect(ids).to include(own_device.id, group_device.id)
      expect(ids).not_to include(unrelated_device.id)
    end

    it 'lists each device with its id, name and abbreviation', :aggregate_failures do
      devices = parsed_json_response['currentDevices']
      expect(devices.size).to eq(2)
      expect(devices.map(&:keys)).to all(contain_exactly('id', 'name', 'name_abbreviation'))
    end

    context 'when a device is linked to the user directly and through a group' do
      before do
        group_device.people << user
        get '/api/v1/users/devices'
      end

      it 'lists it once, with the devices sorted by name' do
        names = parsed_json_response['currentDevices'].pluck('name')
        expect(names).to eq(['Alpha IR', 'Zeta NMR'])
      end
    end
  end

  describe 'GET /api/v1/devices/{device_id}/metadata' do
    let(:device) { create(:device) }
    let!(:device_metadata) { create(:device_metadata, device: device) }

    context 'when the device belongs to the current user' do
      before do
        device.people << user
        get "/api/v1/devices/#{device.id}/metadata"
      end

      it 'returns the device metadata' do
        expect(response).to have_http_status(:ok)
        expect(parsed_json_response['device_metadata']['id']).to eq(device_metadata.id)
      end
    end

    context 'when the device belongs to one of the current user\'s groups' do
      let!(:group) { create(:group, admins: [user], users: [user]) }

      before do
        device.groups << group
        get "/api/v1/devices/#{device.id}/metadata"
      end

      it 'returns the device metadata' do
        expect(response).to have_http_status(:ok)
      end
    end

    context 'when the current user has no relation to the device' do
      before { get "/api/v1/devices/#{device.id}/metadata" }

      it 'returns 404' do
        expect(response).to have_http_status(:not_found)
      end
    end
  end

  describe 'GET /api/v1/devices/novnc' do
    let(:novnc_device) { create(:device, :novnc_settings) }
    let(:unrelated_novnc_device) { create(:device, :novnc_settings) }
    let(:device_without_target) { create(:device) }

    before do
      novnc_device.people << user
      device_without_target.people << user
      unrelated_novnc_device
      get '/api/v1/devices/novnc'
    end

    it 'returns only accessible devices that have a novnc target' do
      ids = parsed_json_response['devices'].pluck('id')
      expect(ids).to contain_exactly(novnc_device.id)
    end
  end

  describe 'GET /api/v1/devices/current_connection' do
    let(:device) { create(:device) }
    let(:store) { ActiveSupport::Cache::MemoryStore.new }
    let(:other_user) { create(:person) }

    before do
      stub_const('NOVNC_CONNECTIONS', store)
      # The endpoint caches its device-access check; keep it from leaking across examples and runs.
      allow(Rails).to receive(:cache).and_return(ActiveSupport::Cache::MemoryStore.new)
    end

    def poll(id: device.id, status: 'true')
      get '/api/v1/devices/current_connection', params: { id: id, status: status }
    end

    context 'when the device belongs to the current user' do
      before { device.people << user }

      it 'returns 200 and reports the user as watching' do
        poll
        expect(response).to have_http_status(:ok)
        expect(parsed_json_response['result']).to eq(["#{user.id},1"])
      end

      it 'reports the user as using when the display is focused' do
        poll(status: 'false')
        expect(parsed_json_response['result']).to eq(["#{user.id},0"])
      end

      it 'updates the entry of a user who polls again' do
        poll
        poll(status: 'false')
        expect(parsed_json_response['result']).to eq(["#{user.id},0"])
      end

      it 'lists the other viewers of the device' do
        store.write("device/#{device.id}", { other_user.id => [0, Time.current.to_i] })
        poll
        expect(parsed_json_response['result']).to contain_exactly("#{other_user.id},0", "#{user.id},1")
      end

      it 'drops viewers that stopped polling' do
        store.write("device/#{device.id}", { other_user.id => [0, Time.current.to_i] })
        travel(NOVNC_CONNECTION_TTL + 1.second) do
          poll
        end
        expect(parsed_json_response['result']).to eq(["#{user.id},1"])
      end

      it 'replaces a malformed entry with the current viewer' do
        store.write("device/#{device.id}", { other_user.id => [0, nil], 0 => 'x' })
        poll
        expect(response).to have_http_status(:ok)
        expect(parsed_json_response['result']).to eq(["#{user.id},1"])
      end

      it 'answers an empty result when the store cannot be written' do
        allow(store).to receive(:write).and_raise(Errno::ENOSPC)
        poll
        expect(response).to have_http_status(:ok)
        expect(parsed_json_response['result']).to eq([])
      end

      it 'returns 400 for an id with text after the number' do
        poll(id: "#{device.id}abc")
        expect(response).to have_http_status(:bad_request)
        expect(store.read("device/#{device.id}")).to be_nil
      end

      it 'returns 400 for a non-numeric id' do
        poll(id: 'abc')
        expect(response).to have_http_status(:bad_request)
      end
    end

    context 'when the current user has no relation to the device' do
      before do
        get '/api/v1/devices/current_connection', params: { id: device.id, status: 'true' }
      end

      it 'returns 404 and leaves the store untouched' do
        expect(response).to have_http_status(:not_found)
        expect(store.read("device/#{device.id}")).to be_nil
      end
    end
  end
end
