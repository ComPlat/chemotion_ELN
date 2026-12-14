# frozen_string_literal: true

require 'rails_helper'

# Successful logins are not audited; a failed login is, with the
# account it named. See config/initializers/audit_warden.rb.
describe 'Devise session audit', type: :request do
  let(:user) do
    create(:person, confirmed_at: Time.zone.now, account_active: true)
  end

  def auth_events
    AuditEvent.where('action LIKE ?', 'auth.%')
  end

  describe 'POST /users/sign_in' do
    it 'records nothing for a successful login' do
      expect do
        post '/users/sign_in', params: { user: { login: user.name_abbreviation, password: 'testtest' } }, as: :json
      end.not_to change(auth_events, :count)

      expect(response).to have_http_status(:ok)
    end

    it 'records auth.login_failed with the account', :aggregate_failures do
      expect do
        post '/users/sign_in', params: { user: { login: user.name_abbreviation, password: 'wrong' } }, as: :json
      end.to change { AuditEvent.where(action: 'auth.login_failed').count }.by(1)

      event = AuditEvent.order(:id).last
      expect(event).to have_attributes(actor_id: user.id, actor_type: 'user')
    end

    it 'records auth.login_failed for a wrong one-time code', :aggregate_failures do
      user.update!(otp_secret: User.generate_otp_secret, otp_required_for_login: true)

      expect do
        post '/users/sign_in',
             params: { user: { login: user.name_abbreviation, password: 'testtest', otp_attempt: '000000' } }, as: :json
      end.to change { AuditEvent.where(action: 'auth.login_failed').count }.by(1)

      expect(AuditEvent.order(:id).last).to have_attributes(actor_id: user.id, actor_type: 'user')
    end

    it 'records auth.login_failed for an inactive account with the right password', :aggregate_failures do
      user.update!(account_active: false)

      expect do
        post '/users/sign_in', params: { user: { login: user.name_abbreviation, password: 'testtest' } }, as: :json
      end.to change { AuditEvent.where(action: 'auth.login_failed').count }.by(1)

      expect(response).to have_http_status(:bad_request)
      expect(AuditEvent.order(:id).last).to have_attributes(actor_id: user.id, actor_type: 'user')
    end

    it 'stores nothing of the typed input when the account does not exist', :aggregate_failures do
      post '/users/sign_in', params: { user: { login: 'typo-or-a-password-x9q', password: 'wrong' } }, as: :json

      event = AuditEvent.where(action: 'auth.login_failed').sole
      expect(event.actor_id).to be_nil
      expect(event.attributes.to_json).not_to include('typo-or-a-password-x9q')
    end
  end

  it 'records nothing when a page needs a login' do
    expect { get '/mydb' }.not_to change(auth_events, :count)
  end

  describe 'DELETE /users/sign_out' do
    it 'records nothing' do
      post '/users/sign_in', params: { user: { login: user.name_abbreviation, password: 'testtest' } }, as: :json

      expect { delete '/users/sign_out', as: :json }.not_to change(auth_events, :count)
    end
  end
end
