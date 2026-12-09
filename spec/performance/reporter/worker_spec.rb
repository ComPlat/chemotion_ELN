# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Reporter::Worker, if: ENV.key?('REPORT_FIXTURE_ITEMS') do
  include_context 'DOCX report fixture'

  it 'publishes the complete selection within the configured budget' do
    count = Integer(ENV.fetch('REPORT_FIXTURE_ITEMS'))
    raise ArgumentError, 'Invalid fixture size' unless (1..Report::MAX_DOCX_ITEMS).cover?(count)

    allow(PubchemLookupJob).to receive(:perform_later)
    report_fixture(count) do |report|
      described_class.new(report: report, template_path: Report.template_path('standard')).process
      expect(report.reload.generated_at).to be_present, report.generation_error
      expect(report.attachments.size).to eq(1)
    end
  end
end
