# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Reporter::Worker do
  include_context 'DOCX report fixture'
  let(:report) { create(:report) }
  let(:worker) { described_class.new({ report: report }) }
  let(:expected_attachment) { Attachment.find_by(filename: 'ELN_Report.docx') }

  describe '#process' do
    let(:failure_reason) { 'Report too large; please select fewer items.' }

    before do
      allow(ENV).to receive(:fetch).and_call_original
      allow(ENV).to receive(:fetch).with('REPORT_DOCX_CHUNK_SIZE', 10).and_return('2')
      allow(PubchemLookupJob).to receive(:perform_later)
      create(:channel, subject: Channel::REPORT_GENERATOR_NOTIFICATION, channel_type: 8)
    end

    def render(report, worker_class = described_class, template = 'standard')
      worker_class.new(report: report, template_path: Report.template_path(template)).process
    end

    def part_documents(attachment)
      Zip::File.open_buffer(attachment.read_file).entries.to_h do |entry|
        [entry.name, Zip::File.open_buffer(entry.get_input_stream.read).read('word/document.xml')]
      end
    end

    # Each Sablon render grows the measured RSS by 10 MiB against a 1 MiB budget.
    def simulate_growth_per_render
      allow(ENV).to receive(:fetch).with('REPORT_MAX_RSS_GROWTH_MB', 1400).and_return('1')
      rss_kb = 500_000
      allow(Reporter::Docx::Parts).to receive(:rss_kb) { rss_kb }
      allow(Sablon).to receive(:template).and_wrap_original do |template, *args|
        template.call(*args).tap do |tpl|
          allow(tpl).to receive(:render_to_file).and_wrap_original do |render_to_file, *render_args|
            render_to_file.call(*render_args).tap { rss_kb += 10 * 1024 }
          end
        end
      end
    end

    it 'keeps one DOCX at the chunk boundary' do
      report_fixture(2) do |fixture|
        render(fixture)
        attachment = fixture.attachments.sole
        expect(attachment.filename).to eq('ELN_Report.docx')
        xml = Zip::File.open_buffer(attachment.read_file).read('word/document.xml')
        expect(xml).to include('Fixture reaction 1', 'Fixture reaction 2')
      end
    end

    it 'delivers ordered DOCX files in a ZIP above the chunk boundary', :aggregate_failures do
      report_fixture(3) do |fixture|
        render(fixture)
        attachment = fixture.attachments.sole
        expect(attachment).to have_attributes(filename: 'ELN_Report.zip', content_type: 'application/zip')
        documents = part_documents(attachment)
        expect(documents.keys).to eq(%w[ELN_Report_part01-of-02.docx ELN_Report_part02-of-02.docx])
        expect(documents.values.first).to include('Fixture reaction 1', 'Fixture reaction 2')
        expect(documents.values.first).not_to include('Fixture reaction 3')
        expect(documents.values.last).to include('Fixture reaction 3')
        expect(documents.values.last).not_to include('Fixture reaction 1', 'Fixture reaction 2')
      end
    end

    it 'splits supporting information into parts', :aggregate_failures do
      report_fixture(3) do |fixture|
        render(fixture, Reporter::WorkerSi, 'supporting_information')
        documents = part_documents(fixture.attachments.sole)
        expect(documents.keys).to eq(%w[ELN_Report_part01-of-02.docx ELN_Report_part02-of-02.docx])
        expect(documents.values.first).to include('Fixture reaction 1', 'Fixture reaction 2')
        expect(documents.values.last).to include('Fixture reaction 3')
        expect(documents.values.last).not_to include('Fixture reaction 1', 'Fixture reaction 2')
      end
    end

    it 'splits spectra into parts' do
      report_fixture(3) do |fixture|
        render(fixture, Reporter::WorkerSpectrum, 'spectrum')
        expect(fixture.reload).to have_attributes(generation_error: nil, generated_at: be_present)
        expect(part_documents(fixture.attachments.sole).keys)
          .to eq(%w[ELN_Report_part01-of-02.docx ELN_Report_part02-of-02.docx])
      end
    end

    it 'skips elements deleted after the report was queued' do
      report_fixture(2) do |fixture|
        Reaction.find(fixture.objects.first['id']).destroy!
        render(fixture)
        xml = Zip::File.open_buffer(fixture.attachments.sole.read_file).read('word/document.xml')
        expect(xml).to include('Fixture reaction 2')
        expect(xml).not_to include('Fixture reaction 1')
      end
    end

    it 'publishes a finished DOCX even if rendering grew past the budget' do
      simulate_growth_per_render
      report_fixture(2) do |fixture|
        render(fixture)
        expect(fixture.reload).to have_attributes(generation_error: nil, generated_at: be_present)
        expect(fixture.attachments.sole.filename).to eq('ELN_Report.docx')
      end
    end

    it 'stops before the next part and notifies the author once over the budget' do
      simulate_growth_per_render
      report_fixture(3) do |fixture|
        render(fixture)
        expect(fixture.reload).to have_attributes(generated_at: nil, generation_error: failure_reason)
        expect(fixture.attachments).to be_empty
        expect(Message.last.content).to include('report_id' => fixture.id, 'level' => 'error',
                                                'data' => "ELN_Report: #{failure_reason}")
      end
    end

    it 'ignores memory already held by the worker before the report started' do
      allow(ENV).to receive(:fetch).with('REPORT_MAX_RSS_GROWTH_MB', 1400).and_return('1')
      allow(Reporter::Docx::Parts).to receive(:rss_kb).and_return(4 * 1024 * 1024)
      report_fixture(3) do |fixture|
        render(fixture)
        expect(fixture.reload).to have_attributes(generation_error: nil, generated_at: be_present)
      end
    end

    it 'records other generation errors instead of leaving the report processing', :aggregate_failures do
      allow(Sablon).to receive(:template).and_raise(RuntimeError, 'boom')
      expect { render(report) }.not_to raise_error
      expect(report.reload).to have_attributes(generated_at: nil,
                                               generation_error: described_class::GENERATION_FAILED)
      expect(report.attachments).to be_empty
      expect(Message.last.content).to include('report_id' => report.id, 'level' => 'error')
    end
  end

  describe '.create_attachment' do
    context 'when no objects are selected' do
      before do
        # bypass private accessor
        Tempfile.create { |tmp| worker.send(:create_attachment, tmp) }
      end

      it 'attachment was created' do
        expect(expected_attachment).not_to be_nil
      end

      it 'file was attached' do
        expect(expected_attachment.attachment_data).not_to be_nil
      end
    end
  end
end
