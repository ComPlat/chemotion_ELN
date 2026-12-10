# frozen_string_literal: true

require 'rails_helper'

# sds_text_service.* (config/app_config.yml) is read on every call: an unusable value must not mean
# "run gs here", and must not raise into the extraction.
RSpec.describe Chemotion::SdsTextService, '.settings' do
  subject(:settings) { described_class.settings }

  def configure(url: nil, timeout: nil)
    ENV['SDS_TEXT_SERVICE__URL'] = url
    ENV['SDS_TEXT_SERVICE__TIMEOUT'] = timeout&.to_s
  end

  before { allow(Rails.logger).to receive(:warn) }

  context 'without a url' do
    before { configure }

    it 'leaves Ghostscript running locally', :aggregate_failures do
      expect(settings.url).to be_nil
      expect(settings.misconfigured).to be_falsey
      expect(described_class.mode).to eq(:local)
    end
  end

  ['pdftext:8080', 'ftp://pdftext:8080', 'http://', 'http://pdf text:8080'].each do |url|
    context "with the url #{url.inspect}" do
      before { configure(url: url) }

      it 'marks the service misconfigured', :aggregate_failures do
        expect(settings.misconfigured).to be(true)
        expect(described_class.mode).to eq(:misconfigured)
        expect(Rails.logger).to have_received(:warn).with(/SdsTextService/).at_least(:once)
      end
    end
  end

  [['abc', true], [0, true], ['45', false]].each do |timeout, misconfigured|
    context "with the timeout #{timeout.inspect}" do
      before { configure(url: 'http://pdftext:8080', timeout: timeout) }

      it(misconfigured ? 'marks the service misconfigured' : 'reads it as seconds') do
        if misconfigured
          expect(settings.misconfigured).to be(true)
        else
          expect(settings.timeout).to eq(45)
        end
      end
    end
  end

  context 'with a valid url' do
    before { configure(url: 'http://pdftext:8080') }

    it 'keeps it, with the default timeout', :aggregate_failures do
      expect(settings.url).to eq('http://pdftext:8080')
      expect(settings.timeout).to eq(30)
      expect(settings.misconfigured).to be_falsey
      expect(settings.desc).to eq('service hosted at: http://pdftext:8080')
      expect(described_class.mode).to eq(:service)
    end
  end
end
