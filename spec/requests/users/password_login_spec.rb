# frozen_string_literal: true

require 'rails_helper'

# devise.db_login_enabled: password login only for admins, on every path that takes a password.
describe 'Password login with devise.disabled_db_login', type: :request do
  let(:person) { create(:person, confirmed_at: Time.zone.now, account_active: true) }
  let(:admin) { create(:admin, confirmed_at: Time.zone.now, account_active: true) }
  let(:db_login_enabled) { false }

  before do
    allow(AppConfig).to receive(:get).and_call_original
    allow(AppConfig).to receive(:get).with('devise.db_login_enabled').and_return(db_login_enabled)
  end

  def sign_in_with_password(user)
    post '/users/sign_in', params: { user: { login: user.name_abbreviation, password: 'testtest' } }, as: :json
  end

  describe 'POST /users/sign_in' do
    it 'refuses a person with 400 and a message of its own, without counting a failed attempt',
       :aggregate_failures do
      sign_in_with_password(person)

      expect(response).to have_http_status(:bad_request)
      expect(response.parsed_body['message']).to eq(I18n.t('devise.failure.password_login_disabled'))
      expect(session['warden.user.user.key']).to be_nil
      expect(person.reload.failed_attempts).to eq(0)
    end

    # an answer of its own for admins would tell which login names belong to admins
    it 'answers a wrong admin password and an unknown login the same way as the refused person' do
      sign_in_with_password(person)
      refused = [response.status, response.parsed_body]

      answers = [{ login: admin.name_abbreviation, password: 'wrong' }, { login: 'nobody', password: 'testtest' }]
                .map do |credentials|
        post '/users/sign_in', params: { user: credentials }, as: :json
        [response.status, response.parsed_body]
      end

      expect(answers).to all(eq(refused))
    end

    it 'audits the refused attempt' do
      expect { sign_in_with_password(person) }.to change { AuditEvent.where(action: 'auth.login_failed').count }.by(1)
    end

    it 'lets an admin in' do
      sign_in_with_password(admin)

      expect(controller.current_user).to eq(admin)
    end

    context 'when the password login is not disabled' do
      let(:db_login_enabled) { true }

      it 'lets a person in' do
        sign_in_with_password(person)

        expect(controller.current_user).to eq(person)
      end

      it 'answers a wrong password as before' do
        post '/users/sign_in', params: { user: { login: person.name_abbreviation, password: 'wrong' } }, as: :json

        expect(response.parsed_body['message']).to eq('Invalid Login or password.')
      end

      it 'lets a person in with the email in another case' do
        post '/users/sign_in', params: { user: { login: person.email.upcase, password: 'testtest' } }, as: :json

        expect(controller.current_user).to eq(person)
      end

      it 'answers an unknown login as a wrong password, not as a disabled password login' do
        post '/users/sign_in', params: { user: { login: 'nobody', password: 'testtest' } }, as: :json

        expect(response).to have_http_status(:bad_request)
        expect(response.parsed_body['message']).to eq('Invalid Login or password.')
      end
    end

    it 'refuses a person who signs in with the email in another case' do
      post '/users/sign_in', params: { user: { login: person.email.upcase, password: 'testtest' } }, as: :json

      expect(response.parsed_body['message']).to eq(I18n.t('devise.failure.password_login_disabled'))
    end
  end

  describe 'token APIs' do
    it 'refuses a person', :aggregate_failures do
      post '/api/v1/public/token', params: { username: person.name_abbreviation, password: 'testtest' }
      expect(response).to have_http_status(:unauthorized)
    end

    it 'gives an admin a token' do
      post '/api/v1/public/token', params: { username: admin.name_abbreviation, password: 'testtest' }

      expect(response.parsed_body['token']).to be_present
    end
  end

  describe 'PUT /users/password (reset password)' do
    def reset_password(user)
      token = user.send_reset_password_instructions
      params = { reset_password_token: token, password: 'changed123', password_confirmation: 'changed123' }
      put '/users/password', params: { user: params }, as: :json
    end

    it 'changes the password of a person without signing in or returning a token', :aggregate_failures do
      reset_password(person)

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to include('message' => 'Your password has been changed successfully.',
                                              'token' => nil)
      expect(person.reload.valid_password?('changed123')).to be true
      expect(session['warden.user.user.key']).to be_nil
    end

    it 'signs an admin in' do
      reset_password(admin)

      expect(response.parsed_body['token']).to be_present
    end
  end

  describe 'GET /api/v1/public/omniauth_providers' do
    it 'tells the home page navigation to hide the password form' do
      allow(AppConfig).to receive(:get).with('devise.sign_up_enabled').and_return(false)

      get '/api/v1/public/omniauth_providers'

      expect(response.parsed_body['extra_rules']).to eq('signup_enabled' => false, 'db_login_enabled' => false)
    end
  end
end
