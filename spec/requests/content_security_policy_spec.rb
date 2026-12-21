# frozen_string_literal: true

require 'rails_helper'

# The OnlyOffice script source is a tenant setting (editors.docserver.*): the CSP reads it per
# request, so a changed docserver applies without a restart.
RSpec.describe 'Content-Security-Policy' do
  def script_src_elem
    get '/users/sign_in'
    response.headers['Content-Security-Policy'].to_s[/script-src-elem[^;]*/]
  end

  around do |example|
    saved = ENV.fetch('EDITORS__DOCSERVER__URI', nil)
    example.run
  ensure
    saved ? ENV['EDITORS__DOCSERVER__URI'] = saved : ENV.delete('EDITORS__DOCSERVER__URI')
  end

  it 'allows only own scripts while no docserver is configured' do
    ENV.delete('EDITORS__DOCSERVER__URI')

    expect(script_src_elem).not_to include('api.js')
  end

  it 'allows the docserver script once a docserver is configured, without a restart' do
    ENV['EDITORS__DOCSERVER__URI'] = 'http://office.example/'

    expect(script_src_elem).to include('http://office.example/web-apps/apps/api/documents/api.js')
  end
end
