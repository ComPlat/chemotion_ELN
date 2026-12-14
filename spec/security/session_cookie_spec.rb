# frozen_string_literal: true

require 'rails_helper'

# Locks in the flags on the session cookie itself.
describe 'Session cookie hardening', type: :request do
  let(:user) { create(:person, confirmed_at: Time.zone.now, account_active: true) }

  def session_cookie
    Array(response.headers['Set-Cookie']).flat_map { |h| h.split("\n") }
                                         .find { |c| c.start_with?('_chemotion_session=') }
  end

  # The login the single-page app uses: Users::SessionsController answers JSON only.
  before do
    post '/users/sign_in', params: { user: { login: user.name_abbreviation, password: 'testtest' } }, as: :json
  end

  it 'signs the user in and sets a session cookie' do
    expect(response).to have_http_status(:ok)
    expect(session_cookie).to be_present
  end

  # Without this, any script running on the page can read the session and
  # replay it elsewhere. Nothing in app/javascript reads document.cookie.
  it 'marks the session cookie HttpOnly' do
    expect(session_cookie).to match(/;\s*HttpOnly/i)
  end

  # Lax keeps the cookie off cross-site POSTs while leaving normal top-level
  # navigation to the app working.
  it 'marks the session cookie SameSite=Lax' do
    expect(session_cookie).to match(/;\s*SameSite=Lax/i)
  end
end
