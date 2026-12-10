# frozen_string_literal: true

# Background job for LLM-based SDS (Safety Data Sheet) extraction.
#
# The PDF is converted to text locally and passed to LlmTaskRunner, which picks the
# provider and model through LlmProviderResolver: the task's own override, then the
# user's default provider, then the institution's.
#
# Usage:
#   ExtractSdsJob.perform_later(
#     sample_id: chemical.sample_id,
#     user_id: current_user.id,
#     sheet_path: '/safety_sheets/merck/33009_0123456789abcdef.pdf', # optional
#   )
#
# rubocop:disable Metrics/ClassLength -- this job owns the whole SDS pipeline end
# to end: locating the stored PDF, running the extraction, mapping H/P/EUH codes
# against the reference tables, writing the result back onto the chemical, and
# reporting through the notification channel. Splitting it purely for line count
# would scatter one sequence across several files.
class ExtractSdsJob < ApplicationJob
  queue_as :extract_sds
  # Read when the job is enqueued; a lower number runs earlier in Delayed::Job.
  queue_with_priority(-10)

  after_perform do
    # Only the run that owns the sample's extraction reports; see #superseded?.
    next if superseded?

    # Persist a failure marker so the frontend polling can stop the spinner and
    # surface the error promptly, instead of waiting out the 3-minute poll window.
    persist_extraction_failure if @notification_level == 'error'

    channel = Channel.find_by(subject: Channel::SYSTEM_NOTIFICATION)
    channel ||= Channel.create!(subject: Channel::SYSTEM_NOTIFICATION, channel_type: 9)

    content = {
      'channel_id' => channel.id,
      'data' => @notification_message,
      'level' => @notification_level || 'info',
      'autoDismiss' => 5,
    }
    if @notification_action.present?
      content['action'] = @notification_action
      content['sample_id'] = @sample_id
    end

    Message.create_msg_notification(
      message_content: content,
      message_from: @user_id,
      message_to: [@user_id],
    )
  rescue StandardError => e
    Delayed::Worker.logger.error "ExtractSdsJob notification error: #{e.message}"
  end

  NO_PROVIDER_MESSAGE = 'SDS extraction failed: no LLM provider is configured. ' \
                        'Set one up in Profile → AI Settings, or ask your admin ' \
                        'to configure the institution provider.'

  NOT_PERMITTED_MESSAGE = 'SDS extraction failed: you may not edit this sample.'

  # Readable by anyone who can read the sample; the cause goes to the requesting user only.
  FAILURE_MARKER_MESSAGE = 'SDS extraction did not complete.'

  # What the notification says per error class. First match wins: subclasses come first.
  FAILURE_REASONS = {
    Errors::LlmAuthenticationError => 'the LLM provider refused the API key.',
    Errors::LlmRateLimitError => 'the LLM provider is rate limiting requests, try again later.',
    Errors::LlmTimeoutError => 'the LLM provider did not answer in time.',
    Errors::LlmProviderError => 'the LLM provider returned an error.',
    Errors::LlmNotConfiguredError => 'the LLM provider cannot be used as it is set up.',
    SdsPdfTextExtractor::ServiceUnavailableError => 'the PDF text service is unavailable, try again later.',
    SdsPdfTextExtractor::ExtractionError => 'no text could be read from the safety data sheet.',
  }.freeze

  RUN_SQL = "chemical_data -> 0 -> 'extraction_run'"

  # Free unless this job's own run has finished or may still be alive. Cf. .stale_before.
  CLAIMABLE_SQL = "COALESCE(#{RUN_SQL} ->> 'job_id', '') <> :job_id OR " \
                  "(#{RUN_SQL} ->> 'finished_at' IS NULL AND " \
                  "(#{RUN_SQL} ->> 'started_at')::timestamptz < CAST(:stale_before AS timestamptz))"

  # A run of the same sheet started after this job was queued, finished or alive, served its request.
  SERVED_SQL = "NOT COALESCE((#{RUN_SQL} ->> 'sheet_path') IS NOT DISTINCT FROM :sheet_path AND " \
               "(#{RUN_SQL} ->> 'started_at')::timestamptz > CAST(:enqueued_at AS timestamptz) AND " \
               "(#{RUN_SQL} ->> 'finished_at' IS NOT NULL OR " \
               "(#{RUN_SQL} ->> 'started_at')::timestamptz >= CAST(:stale_before AS timestamptz)), false)"

  # Vendor product-info keys that may carry a locally stored SDS.
  VENDOR_INFO_KEYS = %w[merckProductInfo alfaProductInfo].freeze

  def perform(sample_id:, user_id:, sheet_path: nil)
    start_notification(sample_id, user_id)
    @sheet_path = sheet_path

    chemical = Chemical.find_by(sample_id: sample_id)
    return fail_with("SDS extraction failed: no chemical record for sample #{sample_id}.") unless chemical

    # Checked again here: access can be withdrawn while the job waits in the queue.
    user = User.find_by(id: user_id)
    # No marker: the user may no longer write to this chemical.
    permitted = ElementPolicy.new(user, Sample.find_by(id: sample_id)).update?
    return fail_with(NOT_PERMITTED_MESSAGE, mark: false) unless permitted

    file_path = sds_file_for(chemical, sheet_path)
    return fail_with('SDS extraction failed: no SDS file found for this chemical.') unless file_path

    # A second execution of this same job is doing the work already; bail out
    # before spending an LLM call on it.
    return unless claim_extraction(chemical)

    resolution = resolve_provider(user)
    return fail_with(NO_PROVIDER_MESSAGE) unless resolution

    run_with_provider(chemical, user, file_path, resolution)
  rescue StandardError => e
    handle_perform_error(e)
  rescue SignalException
    record_interrupted_run
    raise
  end

  def max_attempts
    1
  end

  # Whether a run holds this chemical's extraction: claimed, unfinished and not yet stale.
  def self.in_flight?(chemical)
    run = chemical.chemical_data&.dig(0, 'extraction_run')
    return false unless run.is_a?(Hash) && run['finished_at'].blank?

    started_at = Time.zone.parse(run['started_at'].to_s)
    started_at.present? && started_at > stale_before
  rescue ArgumentError, TypeError
    false
  end

  # Longer than Ghostscript plus the model calls, retries and fallback of
  # config/llm_tasks/sds_extraction.yml take together.
  RUN_DEADLINE = 20.minutes

  # A run started before this is dead or has overrun; a late write from it is
  # refused by #owns_run?, so a new run may claim the sample.
  # Whether an extraction for the sample waits in the queue: no run is stamped on the
  # chemical until a worker picks the job up. A row older than a run may live is ignored.
  def self.queued?(sample_id)
    Delayed::Job.where(queue: queue_name, failed_at: nil)
                .where('created_at > ?', stale_before)
                .exists?(['handler LIKE ?', "%job_class: #{name}\n%- sample_id: #{sample_id.to_i}\n%"])
  end

  def self.stale_before
    [Delayed::Worker.max_run_time, RUN_DEADLINE].min.ago
  end

  private

  # Failure is the default state: only #run_with_provider, once the record is
  # written, may report that the extraction completed.
  def start_notification(sample_id, user_id)
    @sample_id            = sample_id
    @user_id              = user_id
    @run_token            = SecureRandom.hex(8)
    @claimed              = false
    @duplicate            = false
    @notification_message = 'SDS extraction did not complete.'
    @notification_level   = 'error'
    @notification_action  = nil
    @mark_failure         = true
  end

  # Stamp this execution on the chemical, and answer whether it may proceed: one
  # conditional UPDATE, so of two executions of one job row exactly one claims it.
  # The same statement drops any earlier failure marker. Cf. ChemicalTab's polling.
  def claim_extraction(chemical)
    claim = { 'job_id' => job_id, 'token' => @run_token, 'started_at' => Time.current.iso8601,
              'sheet_path' => @sheet_path }
    # rubocop:disable Rails/SkipsModelValidations -- deliberate: the claim must be
    # one atomic statement, and fires no validations or callbacks.
    rows = claimable_scope(chemical)
           .update_all(["chemical_data = jsonb_set(chemical_data #- '{0,extraction_error}', " \
                        "'{0,extraction_run}', ?::jsonb, true)", claim.to_json])
    # rubocop:enable Rails/SkipsModelValidations
    @claimed = rows.positive?
    @duplicate = !@claimed
    Rails.logger.warn("[ExtractSdsJob] sample #{@sample_id}: job #{job_id} is running or done; skipping.") if @duplicate
    @claimed
  rescue StandardError => e
    # An unstamped run still runs and reports: a lost stamp must not cost the user
    # their extraction.
    Delayed::Worker.logger.error "ExtractSdsJob claim error: #{e.message}"
    true
  end

  # A job with no queue time (run inline) is never treated as served.
  def claimable_scope(chemical)
    stale_before = self.class.stale_before.iso8601
    scope = Chemical.where(id: chemical.id).where(CLAIMABLE_SQL, job_id: job_id.to_s, stale_before: stale_before)
    queued_at = enqueued_at.presence && Time.zone.parse(enqueued_at.to_s)
    return scope unless queued_at

    scope.where(SERVED_SQL, sheet_path: @sheet_path, enqueued_at: queued_at.iso8601, stale_before: stale_before)
  end

  # Whether another execution owns this sample's extraction — a duplicate of this
  # job, or a newer extraction started while this one was running.
  def superseded?
    return true if @duplicate
    return false unless @claimed

    return false if owns_run?(stored_run_token)

    Rails.logger.warn(
      "[ExtractSdsJob] sample #{@sample_id}: a newer extraction is in charge; " \
      "suppressing this run's #{@notification_level} notification.",
    )
    true
  rescue StandardError => e
    Delayed::Worker.logger.error "ExtractSdsJob supersede-check error: #{e.message}"
    false
  end

  # A claimed run gives way once another run's token replaces its own.
  def owns_run?(token)
    !@claimed || token.blank? || token == @run_token
  end

  def stored_run_token
    chemical = Chemical.find_by(sample_id: @sample_id)
    data = chemical&.chemical_data
    return nil unless data.is_a?(Array) && data[0].is_a?(Hash)

    data[0].dig('extraction_run', 'token')
  end

  # Record a failure for after_perform to surface, and return nil so callers can
  # `return fail_with(...)` as a guard.
  def fail_with(message, mark: true)
    @notification_message = message
    @notification_level   = 'error'
    @mark_failure         = mark
    nil
  end

  # The full error goes to the log only: provider bodies, server paths and
  # Ghostscript output stay out of the notification.
  def handle_perform_error(error)
    Rails.logger.error "ExtractSdsJob error: #{error.class} - #{error.message}"
    reason = failure_reason(error)
    Rails.logger.error error.backtrace&.first(5)&.join("\n") unless reason
    fail_with("SDS extraction failed: #{reason || 'an unexpected error occurred.'}#{attempted_model_note}")
  end

  # nil for an error the job does not expect.
  def failure_reason(error)
    FAILURE_REASONS.find { |error_class, _| error.is_a?(error_class) }&.last
  end

  # Names the model and provider that refused, so a misrouted task is visible in the notification.
  def attempted_model_note
    resolution = @runner&.resolution
    return '' unless resolution&.model

    provider = resolution.provider&.name
    " (model #{resolution.model}#{" on #{provider}" if provider})"
  end

  # nil when the user has no provider to run the task on.
  def resolve_provider(user)
    LlmProviderResolver.resolve(user: user, task_name: 'sds_extraction')
  rescue Errors::LlmNotConfiguredError
    nil
  end

  # Extract text from the SDS PDF and run it through LlmTaskRunner on +resolution+.
  def run_with_provider(chemical, user, file_path, resolution)
    pdf_text = SdsPdfTextExtractor.extract(file_path)
    runner = @runner = LlmTaskRunner.new(
      task_name: 'sds_extraction',
      user: user,
      context: pdf_text,
      resolution: resolution,
    )
    extraction_result = runner.run
    written = update_chemical_data(
      chemical,
      extraction_result,
      model_used: runner.model_used,
      requested_model: (runner.requested_model if runner.fell_back?),
    )
    return unless written # a newer run owns the record; #superseded? keeps this one quiet

    @notification_message = "SDS extraction completed. Safety data has been updated for sample #{@sample_id}."
    @notification_level   = 'info'
    @notification_action  = 'ElementActions.fetchSampleById'
  end

  # The named sheet, else the one chemical_data records last.
  def sds_file_for(chemical, sheet_path)
    sheet_path ? existing_public_file(sheet_path) : resolve_sds_path(chemical)
  end

  # Find the SDS file on disk from chemical_data. Two places record one:
  # safetySheetPath (written by save_safety_datasheet / save_manual_sds), and a
  # vendor's sdsLink when it points at a local copy rather than the vendor's site.
  def resolve_sds_path(chemical)
    data = chemical.chemical_data
    return nil unless data.is_a?(Array) && data[0].is_a?(Hash)

    sds_path_from_safety_sheet(data[0]) || sds_path_from_vendor_info(data[0])
  end

  def sds_path_from_safety_sheet(data)
    entries = data['safetySheetPath']
    return nil unless entries.is_a?(Array) && entries.any?

    existing_public_file(safety_sheet_relative_path(entries.last))
  end

  # Entries are hashes like
  #   { "295302_37d4e21b_link" => "/safety_sheets/merck/295302_web_37d4e21b.pdf" }
  # but older records store the path as a bare string.
  def safety_sheet_relative_path(entry)
    return entry unless entry.is_a?(Hash)

    entry.values.find { |v| v.is_a?(String) && v.include?('/safety_sheets/') }
  end

  def sds_path_from_vendor_info(data)
    VENDOR_INFO_KEYS.each do |key|
      info = data[key]
      next unless info.is_a?(Hash)

      link = info['sdsLink']
      next if link.blank? || link.start_with?('http')

      path = existing_public_file(link)
      return path if path
    end

    nil
  end

  # Absolute path of a saved sheet, or nil when the link is not one or the file is gone.
  # Same rule as the extract_sds API, since the link comes from chemical_data.
  def existing_public_file(link)
    path = Chemotion::SdsExtractor.saved_sheet_path(link)
    path.to_s if path && File.file?(path.to_s)
  end

  # Merge LLM extraction result into chemical_data.
  #
  # @param model_used      [String, nil] the LLM model that actually served the task
  #   (LlmTaskRunner#model_used), stored so the UI can show which model was used.
  # @param requested_model [String, nil] the task-specific model that was requested
  #   but was unavailable, when the runner fell back to the default model. nil when
  #   no fallback happened; lets the UI show "requested X, fell back to <model>".
  # @return [Boolean] false when a newer run owns the record and nothing was written
  def update_chemical_data(chemical, extraction_result, model_used: nil, requested_model: nil)
    # with_lock re-reads the row and holds it, so no claim lands between the check and the write.
    chemical.with_lock do
      data  = chemical.chemical_data.is_a?(Array) ? chemical.chemical_data.deep_dup : []
      entry = data[0].is_a?(Hash) ? data[0] : {}
      next false unless owns_run?(entry.dig('extraction_run', 'token'))

      merge_extraction(entry, extraction_result, model_used, requested_model)
      data[0] = entry
      chemical.update!(chemical_data: data)
      true
    end
  end

  def merge_extraction(entry, extraction_result, model_used, requested_model)
    # Safety phrases (H/P/EUH codes) from extracted data
    entry['safetyPhrases'] = (entry['safetyPhrases'] || {}).merge(build_safety_phrases(extraction_result))

    # Properties belong to the aiExtraction they came with, so a result without any drops the old ones.
    properties = extraction_result['properties']
    if properties.is_a?(Hash) && properties.any?
      entry['extractedProperties'] = properties
    else
      entry.delete('extractedProperties')
    end

    entry['aiExtraction'] = extraction_metadata(extraction_result, model_used, requested_model)
    entry.delete('extraction_error') # clear any prior failure marker on success

    run = entry['extraction_run']
    run['finished_at'] = Time.current.iso8601 if run.is_a?(Hash) && run['token'] == @run_token
  end

  # Raw extraction metadata — used by the frontend AI result modal.
  def extraction_metadata(extraction_result, model_used, requested_model)
    metadata = {
      'extracted_at' => Time.current.iso8601,
      'model' => model_used,
      'requested_model' => requested_model,
      'chemical_name' => extraction_result['chemical_name'],
      'signal_word' => extraction_result['signal_word'],
      # The sheet whose properties-view shows this result. Cf. ChemicalTab#aiExtractionFor.
      'sheet_path' => @sheet_path,
    }

    if extraction_result['is_mixture']
      metadata['is_mixture'] = true
      # Component list for mixtures (each entry has name, cas_number, concentration)
      components = present_array(extraction_result, 'mixture_components')
      metadata['mixture_components'] = components if components
    else
      metadata['cas_number'] = extraction_result['cas_number']
      metadata['molecular_formula'] = extraction_result['molecular_formula']
    end

    metadata.compact
  end

  # A stopped worker skips after_perform; without the marker the sample stays "running".
  def record_interrupted_run
    persist_extraction_failure if @notification_level == 'error'
  end

  # Failure marker for ChemicalTab's polling, which watches +failed_at+. One statement,
  # so it overwrites neither a concurrent write nor a newer run's claim.
  def persist_extraction_failure
    return unless @sample_id && @mark_failure

    now     = Time.current.iso8601
    scope   = Chemical.where(sample_id: @sample_id).where("jsonb_typeof(chemical_data -> 0) = 'object'")
    updated = "jsonb_set(chemical_data, '{0,extraction_error}', ?::jsonb)"
    binds   = [{ 'message' => FAILURE_MARKER_MESSAGE, 'failed_at' => now }.to_json]
    if @claimed
      scope   = scope.where("COALESCE(#{RUN_SQL} ->> 'token', ?) = ?", @run_token, @run_token)
      updated = "jsonb_set(#{updated}, '{0,extraction_run,finished_at}', to_jsonb(?::text))"
      binds << now
    else
      # Unclaimed: only while no live run holds the sample, whose user would read a failure.
      scope = scope.where("#{RUN_SQL} ->> 'finished_at' IS NOT NULL OR " \
                          "COALESCE((#{RUN_SQL} ->> 'started_at')::timestamptz < CAST(? AS timestamptz), true)",
                          self.class.stale_before.iso8601)
    end
    # rubocop:disable Rails/SkipsModelValidations -- deliberate: this writes only a
    # failure marker the frontend polls for, and must not fire validations or
    # callbacks on a chemical whose extraction just failed.
    scope.update_all(["chemical_data = #{updated}", *binds])
    # rubocop:enable Rails/SkipsModelValidations
  rescue StandardError => e
    Delayed::Worker.logger.error "ExtractSdsJob failure-marker error: #{e.message}"
  end

  # Convert flat code arrays to Chemotion's hash format using reference data.
  # A bucket where no code resolves is left out, so it keeps the chemical's stored one.
  def build_safety_phrases(extraction_result)
    phrases = hazard_statement_phrases(extraction_result)

    p_codes = present_array(extraction_result, 'precautionary_statements')
    p_statements = p_codes && map_codes_to_descriptions(p_codes, precautionary_phrases_lookup)
    phrases['p_statements'] = p_statements if p_statements.present?

    ghs_codes = present_array(extraction_result, 'ghs_codes')
    pictograms = ghs_codes && Chemotion::ChemicalsService.construct_pictograms(ghs_codes)
    phrases['pictograms'] = pictograms if pictograms.present?

    phrases
  end

  # GHS hazard statements and the European supplemental ones (EUH-XXX) are looked
  # up in the same table and share the one 'h_statements' bucket.
  def hazard_statement_phrases(extraction_result)
    h_codes  = present_array(extraction_result, 'hazard_statements')
    eu_codes = present_array(extraction_result, 'eu_h_statements')
    return {} unless h_codes || eu_codes

    statements = {}
    statements.merge!(map_codes_to_descriptions(h_codes, hazard_phrases_lookup)) if h_codes
    statements.merge!(map_codes_to_descriptions(eu_codes, hazard_phrases_lookup)) if eu_codes
    statements.any? ? { 'h_statements' => statements } : {}
  end

  # The value at +key+ when the model returned a non-empty Array there, else nil.
  def present_array(extraction_result, key)
    value = extraction_result[key]
    value if value.is_a?(Array) && value.any?
  end

  # Map an array of codes like ["H225", "H319"] to {"H225" => " description", ...}
  def map_codes_to_descriptions(codes, lookup)
    result = {}
    codes.each do |code|
      description = lookup[code]
      result[code] = " #{description}" if description
    end
    result
  end

  def hazard_phrases_lookup
    @hazard_phrases_lookup ||= JSON.parse(Rails.public_path.join('json', 'hazardPhrases.json').read)
  end

  def precautionary_phrases_lookup
    @precautionary_phrases_lookup ||= JSON.parse(Rails.public_path.join('json', 'precautionaryPhrases.json').read)
  end
end
# rubocop:enable Metrics/ClassLength
