# frozen_string_literal: true

require 'rails_helper'

RSpec.describe DocumentEditorConfig do
  let(:app_config) { instance_double(AppConfig) }
  let(:api_path) { 'web-apps/apps/api/documents/api.js' }

  def script_url(uri, api: api_path)
    allow(app_config).to receive(:get_value).with('editors.docserver.uri').and_return(uri)
    allow(app_config).to receive(:get_value).with('editors.docserver.api').and_return(api)
    described_class.new(app_config).docserver_script_url
  end

  describe '#docserver_script_url' do
    it 'builds the same URL with or without a trailing slash on the base', :aggregate_failures do
      expected = 'https://office.example.org/web-apps/apps/api/documents/api.js'

      expect(script_url('https://office.example.org')).to eq(expected)
      expect(script_url('https://office.example.org/')).to eq(expected)
    end

    it 'keeps a path on the base' do
      expect(script_url('http://office.example.org/office')).to eq(
        'http://office.example.org/office/web-apps/apps/api/documents/api.js',
      )
    end

    it 'is nil while uri or api is not set', :aggregate_failures do
      expect(script_url(nil)).to be_nil
      expect(script_url('https://office.example.org', api: '')).to be_nil
    end

    it 'ignores a scheme other than http(s), with a warning', :aggregate_failures do
      allow(Rails.logger).to receive(:warn)

      expect(script_url('ftp://office.example.org')).to be_nil
      expect(script_url('javascript:alert(1)')).to be_nil
      expect(Rails.logger).to have_received(:warn).twice
    end

    it 'ignores an api that points somewhere else' do
      expect(script_url('https://office.example.org', api: 'javascript:alert(1)')).to be_nil
    end

    it 'is nil for a broken uri, with a warning' do
      allow(Rails.logger).to receive(:warn)

      expect(script_url('https://office example.org')).to be_nil
      expect(Rails.logger).to have_received(:warn).with(/invalid docserver URL/)
    end
  end
end
