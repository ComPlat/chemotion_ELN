# frozen_string_literal: true

require 'rails_helper'

# With DEVISE_DISABLED_SIGN_UP=true the registration routes are drawn by hand
# (config/routes.rb). Account changes and deletion must still go through
# Users::RegistrationsController, which asks for the one-time code.
RSpec.describe 'Account changes with sign up disabled' do
  let(:user) { create(:person) }

  around do |example|
    original = ENV.fetch('DEVISE_DISABLED_SIGN_UP', nil)
    ENV['DEVISE_DISABLED_SIGN_UP'] = 'true'
    Rails.application.reload_routes!
    example.run
  ensure
    ENV['DEVISE_DISABLED_SIGN_UP'] = original
    Rails.application.reload_routes!
  end

  before do
    user.update!(otp_secret: User.generate_otp_secret, otp_required_for_login: true)
    post '/users/sign_in', params: { user: { login: user.name_abbreviation, password: 'testtest',
                                             otp_attempt: user.current_otp } }
  end

  it 'asks for the code to change the email' do
    put '/users', params: { user: { email: 'changed@example.com', current_password: 'testtest' } }

    expect(response).to have_http_status(:unprocessable_entity)
    expect(response.parsed_body).to include('otp_required' => true)
    expect(user.reload.email).not_to eq('changed@example.com')
  end

  it 'asks for the code to delete the account without user params' do
    delete '/users'

    expect(response).to have_http_status(:unprocessable_entity)
    expect(User.find_by(id: user.id)).to be_present
  end

  it 'asks for the code to delete the account' do
    delete '/users', params: { user: { current_password: 'testtest' } }

    expect(response).to have_http_status(:unprocessable_entity)
    expect(User.find_by(id: user.id)).to be_present
  end
end
