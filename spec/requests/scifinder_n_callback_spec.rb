# frozen_string_literal: true

require 'rails_helper'

RSpec.describe 'SciFinder-n sign in callback' do
  let(:user) { create(:person) }

  before do
    post '/users/sign_in', params: { user: { login: user.name_abbreviation, password: 'testtest' } }, as: :json
  end

  it 'logs a failed token registration and shows the error page' do
    allow(Chemotion::ScifinderNService).to receive(:provider_authorize).and_raise(StandardError, 'unreachable')
    allow(Rails.logger).to receive(:error)

    get '/sfn_cb', params: { code: 'a-code' }

    expect(response).to redirect_to('/500.html')
    expect(Rails.logger).to have_received(:error).with(/SciFinder-n token registration failed: StandardError: unreachable/)
  end
end
