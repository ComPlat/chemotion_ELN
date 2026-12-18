# frozen_string_literal: true

# Reaction-variations flow, parallel to the attachment flow in ThirdPartyAppHelpers
# (whose cache/token helpers it relies on).
module ThirdPartyAppVariationsHelpers
  extend Grape::API::Helpers

  # +with_upload_slot+ lets uploads through until the counter goes negative, so 0
  # allows exactly one: a retried result POST must not create a second analysis.
  VARIATIONS_UPLOADS = 0

  # Prepares the token payload for the reaction-variations flow.
  #
  # The row selection and +columnOrder+ (the grid's visible colIds in display order,
  # known only to the browser) go into the cache entry, not the JWT: the JWT is the
  # public callback path, and a few hundred uuids would push it past the server's
  # request-line limit.
  #
  # @return [Hash] the JWT payload, ids only
  def prepare_variations_payload
    @variation_uuids = params[:variationUuids] || []
    @column_order = params[:columnOrder] || []
    @payload = {
      'appID' => params[:appID],
      'userID' => current_user.id,
      'reactionID' => params[:reactionID],
      'requestID' => SecureRandom.uuid,
    }
  end

  # Encodes the token and caches it with the row selection and a single upload.
  def encode_and_cache_variations_token
    encode_and_cache_token(
      upload: VARIATIONS_UPLOADS,
      variation_uuids: @variation_uuids,
      column_order: @column_order,
    )
  end

  # Loads the records named in a variations payload and checks write access.
  # +@cache_key+ is reaction-namespaced, so reaction ids can't collide with attachment ids.
  #
  # @param payload [Hash] the JWT payload, see {#prepare_variations_payload}
  def parse_variations_payload(payload = @payload)
    @user = User.find(payload['userID'].to_i)
    @app = find_third_party_app(payload['appID'])
    @reaction = Reaction.find(payload['reactionID'].to_i)
    @request_id = payload['requestID']
    @cache_key = "reaction/#{@reaction.id}/#{@user.id}/#{@app.id}/#{@request_id}"

    # update? rather than read?: the result is written back to the reaction, and for a
    # shared reaction it also demands the reaction detail level at which variations show.
    error!('No write access to reaction', 403) unless ElementPolicy.new(@user, @reaction).update?
  rescue ActiveRecord::RecordNotFound
    error!('Record not found', 404)
  end

  # Serves the variations selected for this token, spending one download.
  #
  # @return [Hash] the selected variations with the identity envelope, for the third-party app
  def download_variations_to_third_party_app
    check_counter!(:download)
    take_counter!(:download, @reaction)
    @variation_uuids = Array(cached_token[:variation_uuids])
    @column_order = Array(cached_token[:column_order])

    sample_detail_level = ElementDetailLevelCalculator.new(user: @user, element: @reaction).detail_levels[Sample]
    export = Usecases::Reactions::Variations::ThirdPartyAppExport.new(
      @reaction, @variation_uuids, sample_detail_level: sample_detail_level
    )
    content_type 'application/json'
    {
      id: @reaction.id.to_s,
      request_id: @request_id,
      columnOrder: @column_order,
      segment: export.segment,
      variations: export.variations,
    }
  end

  # Stores the statistics result POSTed back by the third-party app as a new analysis.
  #
  # @return [Hash] the new analysis id and the request id
  def upload_variations_result_from_third_party_app
    check_counter!(:upload)
    verify_variations_result_envelope!
    return error!('No write access to reaction', 403) unless ElementPolicy.new(@user, @reaction).update?

    with_row_lock(@reaction) { ensure_reaction_container! }
    result = with_upload_slot(@reaction) { store_variations_result_files(params[:file]) }
    notify_variations_result_uploaded(result.excel) if result.excel
    {
      message: 'Statistical analysis stored successfully',
      analysis_id: result.dataset.parent.id,
      request_id: @request_id,
    }
  end

  # The token is authoritative; an echoed +request_id+ / +id+ is only checked when present.
  def verify_variations_result_envelope!
    if params[:request_id].present? && params[:request_id] != @request_id
      error!('request_id does not match the token', 422)
    end
    return if params[:id].blank? || params[:id].to_s == @reaction.id.to_s

    error!('id does not match the token', 422)
  end

  # A reaction created through the API always carries a container with an analyses child,
  # but legacy or imported ones may lack either; build what is missing so the upload
  # can't 500 on them. Run under the reaction's row lock, so overlapping uploads can't
  # each build an analyses node.
  def ensure_reaction_container!
    @reaction.reload
    @reaction.update!(container: Container.create_root_container) unless @reaction.container
    @reaction.container.children.find_or_create_by!(container_type: 'analyses')
  end

  # Stores the uploaded archive as a new analysis, answering 422 if it is rejected.
  #
  # @param file [Hash] the uploaded +result.zip+ as Grape passes it
  # @return [Usecases::Reactions::Variations::StoreStatisticsResult]
  def store_variations_result_files(file)
    return error!('No result file uploaded', 422) if file.blank?

    Usecases::Reactions::Variations::StoreStatisticsResult.new(
      @reaction.container.analyses_container, file[:tempfile].path, @user
    ).call
  rescue Zip::Error
    error!('Uploaded result file is not a valid zip', 422)
  rescue Usecases::Reactions::Variations::StoreStatisticsResult::InvalidResult => e
    error!(e.message, 422)
  end

  # Reuses the existing TPA attachment-arrival notification. The analysis is already
  # stored and the slot spent by now, so a failure here is logged rather than turned
  # into an error response that the app would read as a failed upload.
  def notify_variations_result_uploaded(attachment)
    Message.create_msg_notification(
      channel_subject: Channel::SEND_TPA_ATTACHMENT_NOTIFICATION,
      message_from: @user.id,
      attachment: Entities::NotificationAttachmentEntity.represent(attachment).as_json,
      data_args: { app: @app.name },
    )
  rescue StandardError => e
    Rails.logger.error("Variations result notification failed: #{e.class}: #{e.message}")
  end

  # Builds the callback URL handed to the third-party app.
  #
  # @return [URI] the public reaction-variations endpoint for +@token+
  def variations_token_uri
    url = URI.parse Rails.application.config.root_url
    url.path = Pathname.new(url.path)
                       .join('/', API.prefix.to_s, API.version,
                             'public/third_party_app_variations', @token)
                       .to_s

    url
  end
end
