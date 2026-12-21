# frozen_string_literal: true

require 'rails_helper'

# Links in mails take host, protocol and port from the default_url_options in config/routes.rb,
# which reads them from Tenant.root_uri (public_url).
RSpec.describe 'Links in mails' do # rubocop:disable RSpec/DescribeClass -- spans every mailer, no single class
  let(:user) { create(:person) }
  let(:body) { Devise::Mailer.reset_password_instructions(user, 'token').body.to_s }

  it 'points the password reset link at the public url' do
    expect(body).to include("#{Tenant.root_uri.to_s.chomp('/')}/users/password/edit?reset_password_token=token")
  end
end
