# frozen_string_literal: true

# rubocop:disable RSpec/AnyInstance -- the object under test is built inside the code path
# rubocop:disable RSpec/MessageSpies -- reads better as an expectation set before the call

require 'rails_helper'

RSpec.describe ExtractSdsJob do
  let(:user) { create(:person) }
  let(:extraction_result) do
    {
      'chemical_name' => 'Phenol',
      'cas_number' => '108-95-2',
      'signal_word' => 'Danger',
      'hazard_statements' => %w[H301 H311],
      'precautionary_statements' => ['P260'],
      'ghs_codes' => ['GHS06'],
      'properties' => { 'boiling_point' => '181.7 °C' },
    }
  end
  # The job drives LlmTaskRunner through its *instance* API, because it needs
  # `model_used` / `requested_model` afterwards to record which model produced the
  # data. An instance_double keeps that contract verified.
  let(:runner) do
    instance_double(
      LlmTaskRunner,
      run:             extraction_result,
      model_used:      'kit.qwen3.5-397b-A17b',
      requested_model: nil,
      fell_back?:      false,
      resolution:      resolution,
    )
  end
  let(:resolution) do
    LlmProviderResolver::LlmResolution.new(
      provider: nil,
      model:    'kit.qwen3.5-397b-A17b',
      api_key:  'sk-test',
      base_url: 'https://ki-toolbox.scc.kit.edu/api',
      protocol: 'openai',
    )
  end
  let(:sample) { create(:sample, collections: [create(:collection, user_id: user.id)]) }
  let(:chemical) do
    Chemical.create!(
      sample_id: sample.id,
      chemical_data: [{ 'safetySheetPath' => [{ 'sds_key' => '/safety_sheets/merck/test.pdf' }] }],
    )
  end
  # The isolated sheet folder of spec/support/isolated_safety_sheets.rb.
  let(:sheet_root) { Chemotion::GenerateFileHashUtils.safety_sheets_root }
  let(:file_path) { sheet_root.join('merck/test.pdf').to_s }

  def save_sheet(relative)
    path = sheet_root.join(relative)
    FileUtils.mkdir_p(path.dirname)
    FileUtils.touch(path)
    path.to_s
  end

  before do
    chemical # ensure it is persisted
    save_sheet('merck/test.pdf')
    # Stub phrase lookups so tests don't need JSON files on disk
    allow_any_instance_of(described_class).to receive(:hazard_phrases_lookup).and_return(
      'H301' => 'Toxic if swallowed',
      'H311' => 'Toxic in contact with skin',
    )
    allow_any_instance_of(described_class).to receive(:precautionary_phrases_lookup).and_return(
      'P260' => 'Do not breathe dust',
    )
    allow(Chemotion::ChemicalsService).to receive(:construct_pictograms).and_return(['ghs06.png'])
  end

  describe '#perform' do
    context 'when user has an LLM provider configured (SF-05 path)' do
      before do
        # Stub the resolver to succeed (provider available)
        allow(LlmProviderResolver).to receive(:resolve)
          .with(user: user, task_name: 'sds_extraction')
          .and_return(resolution)

        # Stub PDF text extraction
        allow(SdsPdfTextExtractor).to receive(:extract).with(file_path).and_return('SDS text content')

        # Stub the task runner
        allow(LlmTaskRunner).to receive(:new).with(
          task_name:  'sds_extraction',
          user:       user,
          context:    'SDS text content',
          resolution: resolution,
        ).and_return(runner)
      end

      it 'calls LlmTaskRunner with extracted PDF text' do
        described_class.new.perform(sample_id: sample.id, user_id: user.id)

        expect(LlmTaskRunner).to have_received(:new).with(
          task_name:  'sds_extraction',
          user:       user,
          context:    'SDS text content',
          resolution: resolution,
        )
      end

      it 'resolves the provider once and hands it to the runner' do
        described_class.new.perform(sample_id: sample.id, user_id: user.id)

        expect(LlmProviderResolver).to have_received(:resolve)
          .with(user: user, task_name: 'sds_extraction').once
      end

      it 'reads the sheet it is given rather than the last saved one' do
        other = save_sheet('merck/other.pdf')
        allow(SdsPdfTextExtractor).to receive(:extract).with(other).and_return('SDS text content')

        described_class.new.perform(sample_id: sample.id, user_id: user.id,
                                    sheet_path: '/safety_sheets/merck/other.pdf')

        expect(SdsPdfTextExtractor).to have_received(:extract).with(other)
      end

      it 'records which sheet the result was read from' do
        other = save_sheet('merck/other.pdf')
        allow(SdsPdfTextExtractor).to receive(:extract).with(other).and_return('SDS text content')

        described_class.new.perform(sample_id: sample.id, user_id: user.id,
                                    sheet_path: '/safety_sheets/merck/other.pdf')

        expect(chemical.reload.chemical_data[0]['aiExtraction']['sheet_path']).to eq('/safety_sheets/merck/other.pdf')
      end

      it 'records no sheet when it read the last saved one' do
        described_class.new.perform(sample_id: sample.id, user_id: user.id)

        expect(chemical.reload.chemical_data[0]['aiExtraction']).not_to have_key('sheet_path')
      end

      it 'refuses a given sheet outside the safety sheets folder' do
        job = described_class.new
        job.perform(sample_id: sample.id, user_id: user.id, sheet_path: '/safety_sheets/../../config/database.yml')

        expect(job.instance_variable_get(:@notification_message)).to include('no SDS file found')
      end

      it 'refuses a link that is not the shape of a saved sheet' do
        ['/safety_sheets/../config/x.pdf', '/safety_sheets/merck/x.txt'].each do |link|
          data = chemical.chemical_data.deep_dup
          data[0]['safetySheetPath'] = [{ 'k' => link }]
          chemical.update!(chemical_data: data)

          job = described_class.new
          job.perform(sample_id: sample.id, user_id: user.id)

          expect(job.instance_variable_get(:@notification_message)).to include('no SDS file found')
        end
      end

      it 'refuses a sheet that is a symlink leading out of the safety sheets folder' do
        FileUtils.mkdir_p(sheet_root.join('evil'))
        File.symlink(Rails.root.join('Gemfile').to_s, sheet_root.join('evil/x.pdf').to_s)

        job = described_class.new
        job.perform(sample_id: sample.id, user_id: user.id, sheet_path: '/safety_sheets/evil/x.pdf')

        expect(job.instance_variable_get(:@notification_message)).to include('no SDS file found')
      end

      it 'updates the chemical record with extracted data' do
        described_class.new.perform(sample_id: sample.id, user_id: user.id)

        chemical.reload
        entry = chemical.chemical_data[0]
        expect(entry['aiExtraction']['chemical_name']).to eq('Phenol')
        expect(entry['aiExtraction']['cas_number']).to eq('108-95-2')
        expect(entry['extractedProperties']['boiling_point']).to eq('181.7 °C')
      end

      it 'drops the properties of an earlier result when the new one has none' do
        data = chemical.chemical_data.deep_dup
        data[0]['extractedProperties'] = { 'boiling_point' => '100 °C' }
        chemical.update!(chemical_data: data)
        allow(runner).to receive(:run).and_return(extraction_result.except('properties'))

        described_class.new.perform(sample_id: sample.id, user_id: user.id)

        expect(chemical.reload.chemical_data[0]).not_to have_key('extractedProperties')
      end

      it 'extracts once and notifies once when the same job is executed twice' do
        first  = described_class.new(sample_id: sample.id, user_id: user.id)
        second = described_class.new(sample_id: sample.id, user_id: user.id)
        second.job_id = first.job_id

        expect do
          first.perform_now
          second.perform_now
        end.to change(Message, :count).by(1)
        expect(LlmTaskRunner).to have_received(:new).once
      end

      # Checked while the run is in flight, not afterwards: the success path drops
      # the marker too, so only a mid-run read shows that the claim did it.
      it 'clears an earlier failure marker when it claims the extraction' do
        data = chemical.chemical_data.deep_dup
        data[0]['extraction_error'] = { 'message' => 'old failure', 'failed_at' => '2026-01-01T00:00:00Z' }
        chemical.update!(chemical_data: data)

        marker_during_run = 'unread'
        allow(runner).to receive(:run) do
          marker_during_run = chemical.reload.chemical_data[0]['extraction_error']
          extraction_result
        end

        described_class.new.perform(sample_id: sample.id, user_id: user.id)

        expect(marker_during_run).to be_nil
      end

      it 'does not depend on the job status store' do
        allow(ActiveJob::Status.store).to receive(:write).and_raise(StandardError, 'store down')
        job = described_class.new
        job.perform(sample_id: sample.id, user_id: user.id)

        expect(job.instance_variable_get(:@notification_level)).to eq('info')
      end

      it 'sets success notification' do
        job = described_class.new
        job.perform(sample_id: sample.id, user_id: user.id)
        expect(job.instance_variable_get(:@notification_level)).to eq('info')
        expect(job.instance_variable_get(:@notification_action)).to eq('ElementActions.fetchSampleById')
      end
    end

    context 'when no code of a phrase list resolves' do
      let(:stored_phrases) do
        { 'h_statements' => { 'H225' => ' kept' }, 'p_statements' => { 'P210' => ' kept' },
          'pictograms' => ['GHS02'] }
      end

      before do
        allow(LlmProviderResolver).to receive(:resolve).and_return(resolution)
        allow(SdsPdfTextExtractor).to receive(:extract).and_return('SDS text')
        allow(LlmTaskRunner).to receive(:new).and_return(runner)
        data = chemical.chemical_data.deep_dup
        data[0]['safetyPhrases'] = stored_phrases
        chemical.update!(chemical_data: data)
        allow(Chemotion::ChemicalsService).to receive(:construct_pictograms).and_call_original
      end

      def phrases_after(result)
        allow(runner).to receive(:run).and_return(result)
        described_class.new.perform(sample_id: sample.id, user_id: user.id)
        chemical.reload.chemical_data[0]['safetyPhrases']
      end

      it 'keeps the stored hazard statements' do
        result = extraction_result.merge('hazard_statements' => ['Highly flammable liquid and vapour'],
                                         'eu_h_statements' => ['EUH999'])
        expect(phrases_after(result)['h_statements']).to eq(stored_phrases['h_statements'])
      end

      it 'keeps the stored precautionary statements' do
        result = extraction_result.merge('precautionary_statements' => ['Keep away from heat'])
        expect(phrases_after(result)['p_statements']).to eq(stored_phrases['p_statements'])
      end

      it 'keeps the stored pictograms' do
        result = extraction_result.merge('ghs_codes' => ['flame'])
        expect(phrases_after(result)['pictograms']).to eq(['GHS02'])
      end
    end

    context 'when no LLM provider is configured (no provider path)' do
      before do
        allow(LlmProviderResolver).to receive(:resolve)
          .with(user: user, task_name: 'sds_extraction')
          .and_raise(Errors::LlmNotConfiguredError)
      end

      it 'does NOT call LlmTaskRunner and sets an error notification' do
        expect(LlmTaskRunner).not_to receive(:run)
        job = described_class.new
        job.perform(sample_id: sample.id, user_id: user.id)
        expect(job.instance_variable_get(:@notification_level)).to eq('error')
        expect(job.instance_variable_get(:@notification_message)).to include('no LLM provider')
      end
    end

    context 'when no chemical record is found' do
      it 'sets error notification and returns early' do
        job = described_class.new
        job.perform(sample_id: 999_999, user_id: user.id)
        expect(job.instance_variable_get(:@notification_level)).to eq('error')
        expect(job.instance_variable_get(:@notification_message)).to include('no chemical record')
      end
    end

    context 'when PDF text extraction raises an error' do
      before do
        allow(LlmProviderResolver).to receive(:resolve).and_return(resolution)
        allow(SdsPdfTextExtractor).to receive(:extract)
          .and_raise(SdsPdfTextExtractor::ExtractionError, 'gs failed')
      end

      it 'sets error notification' do
        job = described_class.new
        job.perform(sample_id: sample.id, user_id: user.id)
        expect(job.instance_variable_get(:@notification_level)).to eq('error')
        message = job.instance_variable_get(:@notification_message)
        expect(message).to include('no text could be read from the safety data sheet')
        expect(message).not_to include('gs failed')
      end
    end

    context 'when the PDF text service is unavailable' do
      before do
        allow(LlmProviderResolver).to receive(:resolve).and_return(resolution)
        allow(SdsPdfTextExtractor).to receive(:extract)
          .and_raise(SdsPdfTextExtractor::ServiceUnavailableError, 'the PDF text service timed out')
      end

      it 'says so instead of blaming the sheet' do
        job = described_class.new
        job.perform(sample_id: sample.id, user_id: user.id)

        expect(job.instance_variable_get(:@notification_message))
          .to eq('SDS extraction failed: the PDF text service is unavailable, try again later.')
      end
    end

    context 'when a newer extraction claims the sample mid-run' do
      before do
        allow(LlmProviderResolver).to receive(:resolve).and_return(resolution)
        allow(SdsPdfTextExtractor).to receive(:extract).and_return('SDS text')
        allow(LlmTaskRunner).to receive(:new).and_return(runner)
        allow(runner).to receive(:run) do
          data = chemical.reload.chemical_data.deep_dup
          data[0]['extraction_run'] = { 'token' => 'newer-run', 'started_at' => Time.current.iso8601 }
          chemical.update_columns(chemical_data: data) # rubocop:disable Rails/SkipsModelValidations
          raise Errors::LlmProviderError, 'API timeout'
        end
      end

      it 'notifies nobody and leaves no failure marker' do
        expect { described_class.perform_now(sample_id: sample.id, user_id: user.id) }
          .not_to change(Message, :count)
        expect(chemical.reload.chemical_data[0]).not_to have_key('extraction_error')
      end
    end

    context 'when LlmTaskRunner raises LlmProviderError' do
      before do
        allow(LlmProviderResolver).to receive(:resolve).and_return(resolution)
        allow(SdsPdfTextExtractor).to receive(:extract).and_return('SDS text')
        allow(LlmTaskRunner).to receive(:new).and_return(runner)
        allow(runner).to receive(:run).and_raise(Errors::LlmProviderError, 'API timeout')
      end

      it 'sets an error notification with a generic reason, not the raw error' do
        job = described_class.new
        job.perform(sample_id: sample.id, user_id: user.id)
        message = job.instance_variable_get(:@notification_message)
        expect(job.instance_variable_get(:@notification_level)).to eq('error')
        expect(message).to include('the LLM provider returned an error.')
        expect(message).not_to include('API timeout')
      end

      it 'keeps provider response bodies and server paths out of the notification' do
        allow(runner).to receive(:run)
          .and_raise(Errors::LlmAuthenticationError, 'Provider response: secret-body /srv/path')
        job = described_class.new
        job.perform(sample_id: sample.id, user_id: user.id)

        message = job.instance_variable_get(:@notification_message)
        expect(message).to include('the LLM provider refused the API key.', '(model kit.qwen3.5-397b-A17b)')
        expect(message).not_to include('secret-body', '/srv/path')
      end

      it 'does not report a provider the client refuses to use as a missing one' do
        allow(runner).to receive(:run)
          .and_raise(Errors::LlmNotConfiguredError, 'The endpoint llm.internal resolves to a private address')
        job = described_class.new
        job.perform(sample_id: sample.id, user_id: user.id)

        message = job.instance_variable_get(:@notification_message)
        expect(message).to include('the LLM provider cannot be used as it is set up.', '(model kit.qwen3.5-397b-A17b)')
        expect(message).not_to include('no LLM provider is configured', 'llm.internal')
      end

      it 'names the model and provider that refused the request' do
        provider = instance_double(LlmProvider, name: 'KIT KI-Toolbox')
        allow(runner).to receive(:resolution).and_return(
          LlmProviderResolver::LlmResolution.new(provider: provider, model: 'gemini-3.6-flash',
                                                 api_key: 'k', base_url: 'u', protocol: 'openai'),
        )
        job = described_class.new
        job.perform(sample_id: sample.id, user_id: user.id)

        expect(job.instance_variable_get(:@notification_message))
          .to end_with('the LLM provider returned an error. (model gemini-3.6-flash on KIT KI-Toolbox)')
      end

      it 'tells the user a generic cause and stores only a generic failure marker' do
        expect { described_class.perform_now(sample_id: sample.id, user_id: user.id) }
          .to change(Message, :count).by(1)
        expect(Message.last.content['data'])
          .to include('the LLM provider returned an error.').and(satisfy { |data| data.exclude?('API timeout') })
        expect(chemical.reload.chemical_data[0]['extraction_error'])
          .to include('message' => described_class::FAILURE_MARKER_MESSAGE, 'failed_at' => be_present)
      end

      it 'records the failure without overwriting a write that lands meanwhile' do
        allow(runner).to receive(:run) do
          snapshot = Chemical.find(chemical.id)
          edit = "chemical_data = jsonb_set(chemical_data, '{0,note}', '\"kept\"')"
          Chemical.where(id: chemical.id).update_all(edit) # rubocop:disable Rails/SkipsModelValidations
          allow(Chemical).to receive(:find_by).with(sample_id: sample.id).and_return(snapshot)
          raise Errors::LlmProviderError, 'API timeout'
        end
        described_class.perform_now(sample_id: sample.id, user_id: user.id)

        entry = chemical.reload.chemical_data[0]
        expect(entry['note']).to eq('kept')
        expect(entry['extraction_error']).to be_present
      end
    end

    context 'with a run marker already on the chemical' do
      let(:job) { described_class.new(sample_id: sample.id, user_id: user.id) }

      before do
        allow(LlmProviderResolver).to receive(:resolve).and_return(resolution)
        allow(SdsPdfTextExtractor).to receive(:extract).and_return('SDS text')
        allow(LlmTaskRunner).to receive(:new).and_return(runner)
      end

      def stamp_run(run)
        data = chemical.chemical_data.deep_dup
        data[0]['extraction_run'] = run
        chemical.update!(chemical_data: data)
      end

      it 'takes over a run of this job that died without finishing' do
        stamp_run('job_id' => job.job_id, 'token' => 'dead', 'started_at' => 2.hours.ago.iso8601)

        expect { job.perform_now }.to change(Message, :count).by(1)
        expect(chemical.reload.chemical_data[0]['aiExtraction']).to be_present
      end

      it 'refuses a second execution of this job while the first is running' do
        stamp_run('job_id' => job.job_id, 'token' => 'live', 'started_at' => 1.minute.ago.iso8601)

        expect { job.perform_now }.not_to change(Message, :count)
        expect(LlmTaskRunner).not_to have_received(:new)
      end

      it 'refuses a re-run of this job once it has finished' do
        stamp_run('job_id' => job.job_id, 'token' => 'done', 'started_at' => 2.hours.ago.iso8601,
                  'finished_at' => 2.hours.ago.iso8601)

        expect { job.perform_now }.not_to change(Message, :count)
        expect(LlmTaskRunner).not_to have_received(:new)
      end

      it 'skips silently when a run of the same sheet started after it was queued' do
        job.enqueued_at = 5.minutes.ago.utc.iso8601
        stamp_run('job_id' => 'other', 'token' => 'done', 'started_at' => 2.minutes.ago.iso8601,
                  'finished_at' => 1.minute.ago.iso8601, 'sheet_path' => nil)

        expect { job.perform_now }.not_to change(Message, :count)
        expect(LlmTaskRunner).not_to have_received(:new)
        expect(chemical.reload.chemical_data[0]).not_to have_key('extraction_error')
      end

      it 'runs when the last run of the sheet started before it was queued' do
        job.enqueued_at = 1.minute.ago.utc.iso8601
        stamp_run('job_id' => 'other', 'token' => 'done', 'started_at' => 3.minutes.ago.iso8601,
                  'finished_at' => 2.minutes.ago.iso8601, 'sheet_path' => nil)

        expect { job.perform_now }.to change(Message, :count).by(1)
        expect(LlmTaskRunner).to have_received(:new)
      end

      it 'runs when the later run read another sheet' do
        save_sheet('merck/other.pdf')
        job = described_class.new(sample_id: sample.id, user_id: user.id, sheet_path: '/safety_sheets/merck/other.pdf')
        job.enqueued_at = 5.minutes.ago.utc.iso8601
        stamp_run('job_id' => 'other', 'token' => 'done', 'started_at' => 2.minutes.ago.iso8601,
                  'finished_at' => 1.minute.ago.iso8601, 'sheet_path' => nil)

        job.perform_now

        expect(LlmTaskRunner).to have_received(:new)
      end

      it 'marks its own run finished on success and on failure' do
        job.perform_now
        expect(chemical.reload.chemical_data[0]['extraction_run']['finished_at']).to be_present

        allow(runner).to receive(:run).and_raise(Errors::LlmProviderError, 'API timeout')
        described_class.perform_now(sample_id: sample.id, user_id: user.id)
        expect(chemical.reload.chemical_data[0]['extraction_run']['finished_at']).to be_present
      end
    end

    context 'when the worker is stopped mid-run' do
      before do
        allow(LlmProviderResolver).to receive(:resolve).and_return(resolution)
        allow(SdsPdfTextExtractor).to receive(:extract).and_return('SDS text')
        allow(LlmTaskRunner).to receive(:new).and_return(runner)
        allow(runner).to receive(:run).and_raise(SignalException, 'TERM')
      end

      it 'records the failure and finishes its run before the signal goes on' do
        expect { described_class.perform_now(sample_id: sample.id, user_id: user.id) }
          .to raise_error(SignalException)

        entry = chemical.reload.chemical_data[0]
        expect(entry['extraction_error']).to be_present
        expect(entry['extraction_run']['finished_at']).to be_present
      end
    end

    context 'when a newer extraction claims the sample while the model answers' do
      before do
        allow(LlmProviderResolver).to receive(:resolve).and_return(resolution)
        allow(SdsPdfTextExtractor).to receive(:extract).and_return('SDS text')
        allow(LlmTaskRunner).to receive(:new).and_return(runner)
        allow(runner).to receive(:run) do
          data = chemical.reload.chemical_data.deep_dup
          data[0]['extraction_run'] = { 'token' => 'newer-run', 'started_at' => Time.current.iso8601 }
          chemical.update_columns(chemical_data: data) # rubocop:disable Rails/SkipsModelValidations
          extraction_result
        end
      end

      it 'leaves the record to the newer run and notifies nobody' do
        expect { described_class.perform_now(sample_id: sample.id, user_id: user.id) }
          .not_to change(Message, :count)
        entry = chemical.reload.chemical_data[0]
        expect(entry).not_to have_key('aiExtraction')
        expect(entry['extraction_run']['token']).to eq('newer-run')
      end
    end

    context 'when the user may no longer edit the sample' do
      let(:outsider) { create(:person) }

      before do
        allow(LlmProviderResolver).to receive(:resolve).and_return(resolution)
        allow(SdsPdfTextExtractor).to receive(:extract).and_return('SDS text')
        allow(LlmTaskRunner).to receive(:new).and_return(runner)
      end

      it 'fails before calling the model' do
        job = described_class.new
        job.perform(sample_id: sample.id, user_id: outsider.id)

        expect(LlmTaskRunner).not_to have_received(:new)
        expect(job.instance_variable_get(:@notification_message)).to include('may not edit')
      end

      it 'leaves no failure marker on the chemical' do
        described_class.perform_now(sample_id: sample.id, user_id: outsider.id)

        expect(chemical.reload.chemical_data[0]).not_to have_key('extraction_error')
      end
    end

    context 'when the run fails before it claims the sample' do
      def stamp_run(run)
        data = chemical.chemical_data.deep_dup
        data[0]['extraction_run'] = run
        chemical.update!(chemical_data: data)
      end

      def fail_without_sheet
        described_class.perform_now(sample_id: sample.id, user_id: user.id, sheet_path: '/safety_sheets/merck/gone.pdf')
        chemical.reload.chemical_data[0]
      end

      it 'leaves a live run of another job alone' do
        stamp_run('job_id' => 'other', 'token' => 'live', 'started_at' => 1.minute.ago.iso8601)

        expect(fail_without_sheet).not_to have_key('extraction_error')
      end

      it 'records the failure when no run is live' do
        stamp_run('job_id' => 'other', 'token' => 'done', 'started_at' => 1.minute.ago.iso8601,
                  'finished_at' => 1.minute.ago.iso8601)

        expect(fail_without_sheet['extraction_error']).to be_present
      end
    end

    context 'when the chemical has no chemical_data yet' do
      before do
        allow(LlmProviderResolver).to receive(:resolve).and_return(resolution)
        allow(SdsPdfTextExtractor).to receive(:extract).and_return('SDS text')
        allow(LlmTaskRunner).to receive(:new).and_return(runner)
        chemical.update_columns(chemical_data: nil) # rubocop:disable Rails/SkipsModelValidations
      end

      it 'writes the result for the sheet it is given' do
        job = described_class.new
        job.perform(sample_id: sample.id, user_id: user.id, sheet_path: '/safety_sheets/merck/test.pdf')

        expect(job.instance_variable_get(:@notification_level)).to eq('info')
        expect(chemical.reload.chemical_data[0]['aiExtraction']['chemical_name']).to eq('Phenol')
      end
    end
  end

  describe 'notification state' do
    it 'starts as a failure, so a run that ends early cannot report success' do
      job = described_class.new
      job.send(:start_notification, sample.id, user.id)

      expect(job.instance_variable_get(:@notification_level)).to eq('error')
    end
  end

  describe 'queue priority' do
    it 'runs ahead of ordinary jobs' do
      expect(described_class.new.priority).to eq(-10)
    end
  end

  describe '.stale_before' do
    it 'uses the shorter of the worker run limit and the run deadline' do
      freeze_time do
        allow(Delayed::Worker).to receive(:max_run_time).and_return(4.hours)
        expect(described_class.stale_before).to eq(described_class::RUN_DEADLINE.ago)
        allow(Delayed::Worker).to receive(:max_run_time).and_return(5.minutes)
        expect(described_class.stale_before).to eq(5.minutes.ago)
      end
    end
  end
end
# rubocop:enable RSpec/AnyInstance
# rubocop:enable RSpec/MessageSpies
