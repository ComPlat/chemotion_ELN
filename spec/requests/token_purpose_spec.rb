# frozen_string_literal: true

require 'rails_helper'

# All JSON web tokens are signed with the same secret. These specs make sure a
# token is only accepted where it was issued for, and that only login tokens
# log a user in.
RSpec.describe 'JSON web token purposes' do
  let(:user) { create(:person) }

  def token_for(purpose, payload = { user_id: user.id, kind: 'api', ver: 0 })
    JsonWebToken.encode(payload, 1.day.from_now, purpose: purpose)
  end

  def bearer(token)
    { 'Authorization' => "Bearer #{token}" }
  end

  describe 'Grape API' do
    it 'accepts a login token' do
      get '/api/v1/users/current', headers: bearer(token_for(:login))

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body.dig('user', 'id')).to eq(user.id)
    end

    %i[editor two_factor_auth third_party_app].each do |purpose|
      it "answers 401 to a #{purpose} token" do
        get '/api/v1/users/current', headers: bearer(token_for(purpose))

        expect(response).to have_http_status(:unauthorized)
      end
    end

    it 'answers 401 to the token of a two-factor mail link' do
      jwt = Rack::Utils.parse_query(URI(OtpWebToken.enable_link(user)).query)['jwt']

      get '/api/v1/users/current', headers: bearer(jwt)

      expect(response).to have_http_status(:unauthorized)
    end
  end

  describe 'OnlyOffice download (GET /api/v1/public/download)' do
    let(:attachment) { create(:attachment, created_by: user.id, created_for: user.id, attachable: nil) }
    let(:payload) { { att_id: attachment.id, user_id: user.id } }

    it 'accepts an editor token' do
      get '/api/v1/public/download', params: { token: token_for(:editor, payload) }

      expect(response).to have_http_status(:ok)
    end

    it 'rejects a login token' do
      get '/api/v1/public/download', params: { token: token_for(:login, payload) }

      expect(response).to have_http_status(:unauthorized)
    end

    it 'answers 401 to a token that is not a string' do
      get '/api/v1/public/download', params: { token: { 'a' => 'b' } }

      expect(response).to have_http_status(:unauthorized)
    end

    it 'rejects an editor token of a deactivated account' do
      user.update_columns(account_active: false) # rubocop:disable Rails/SkipsModelValidations

      get '/api/v1/public/download', params: { token: token_for(:editor, payload) }

      expect(response).to have_http_status(:unauthorized)
    end

    it 'rejects an editor token of a user who cannot read the attachment' do
      other = create(:person)

      get '/api/v1/public/download', params: { token: token_for(:editor, payload.merge(user_id: other.id)) }

      expect(response).to have_http_status(:unauthorized)
    end
  end

  describe 'OnlyOffice callback (POST /api/v1/public/callback)' do
    let(:attachment) { create(:attachment, created_by: user.id, created_for: user.id, attachable: nil) }
    let(:payload) { { att_id: attachment.id, user_id: user.id } }

    it 'rejects a login token' do
      post '/api/v1/public/callback', params: { key: token_for(:login, payload), status: 4 }

      expect(response).to have_http_status(:unauthorized)
    end

    context 'when saving a document of a user who cannot read the attachment' do
      let(:other) { create(:person) }
      let(:docserver) { 'http://docserver.test' }

      around do |example|
        original = Rails.configuration.editors
        Rails.configuration.editors = ActiveSupport::OrderedOptions.new.merge(docserver: { uri: docserver })
        example.run
      ensure
        Rails.configuration.editors = original
      end

      before do
        attachment.editing_start!
        attachment.save!
        allow(Faraday).to receive(:get)
        key = token_for(:editor, payload.merge(user_id: other.id))
        post '/api/v1/public/callback', params: { key: key, status: 2, url: "#{docserver}/file" }, as: :json
      end

      it 'answers 401 without fetching the document' do
        expect(response).to have_http_status(:unauthorized)
        expect(Faraday).not_to have_received(:get)
      end

      it 'ends the editing session' do
        expect(attachment.reload).to be_not_editing
      end
    end
  end

  describe 'third party app links' do
    %w[third_party_apps third_party_app_variations].each do |resource|
      it "rejects a login token on /api/v1/public/#{resource}" do
        get "/api/v1/public/#{resource}/#{token_for(:login, { userID: user.id })}"

        expect(response).to have_http_status(:unauthorized)
      end
    end
  end

  describe 'EditorAPI#start' do
    include_context 'api request authorization context'

    let(:attachment) { create(:attachment, created_by: user.id, filename: 'document.docx') }
    let(:claims) { JWT.decode(parsed_json_response['token'], nil, false).first }

    around do |example|
      original = Rails.configuration.editors
      Rails.configuration.editors = ActiveSupport::OrderedOptions.new.merge(
        docserver: { callback_server: 'http://eln.test' }, info: {},
      )
      example.run
    ensure
      Rails.configuration.editors = original
    end

    before do
      allow(Attachment).to receive(:find_by).and_return(attachment)
      allow(attachment).to receive(:editable_document?).and_return(true)
      allow_any_instance_of(AttachmentHelpers).to receive(:read_access?).and_return(true) # rubocop:disable RSpec/AnyInstance
      get "/api/v1/editor/#{attachment.id}/start"
    end

    it 'issues an editor token that expires after a day' do
      expect(claims['purpose']).to eq('editor')
      expect(claims['exp']).to be_within(5).of(1.day.from_now.to_i)
    end
  end

  describe 'session cookie' do
    it 'is not readable from JavaScript' do
      post '/users/sign_in', params: { user: { login: user.email, password: 'testtest' } }

      cookie = Array(response.headers['Set-Cookie']).join("\n").lines.find { |l| l.start_with?('_chemotion_session=') }
      expect(cookie).to be_present
      expect(cookie.downcase).to include('httponly')
    end
  end

  describe '2FA mail link (GET /users/two_factor_auth/request_enable)' do
    it 'accepts the token from the mail' do
      get OtpWebToken.enable_link(user).sub(Rails.application.config.root_url.to_s, '')

      expect(response).to have_http_status(:ok)
    end

    it 'rejects a login token' do
      get '/users/two_factor_auth/request_enable', params: { jwt: token_for(:login) }

      expect(response).to have_http_status(:unauthorized)
    end
  end
end
