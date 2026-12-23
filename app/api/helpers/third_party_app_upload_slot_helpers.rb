# frozen_string_literal: true

# Token counters for flows that must store at most one upload per token. Unlike
# {ThirdPartyAppHelpers#update_cache}, every counter change re-reads the token under a
# row lock, so a download and an upload on the same token, or two uploads, cannot undo
# each other's write. The upload slot is taken before the upload is stored and handed
# back if nothing was stored, so a rejected attempt can be retried but two overlapping
# ones cannot both be stored. Relies on the cache helpers of {ThirdPartyAppHelpers}.
module ThirdPartyAppUploadSlotHelpers
  extend Grape::API::Helpers

  # Rejects a request whose token is unknown or whose +key+ counter is spent, before
  # any work is done.
  #
  # @param key [Symbol] +:upload+ or +:download+
  def check_counter!(key)
    return error!('Invalid token', 403) if cached_token.nil? || cached_token[:token] != params[:token]

    error!("Token #{key} permission expired", 403) if cached_token[key].negative?
  end

  # Spends one use of the +key+ counter.
  #
  # @param key [Symbol] +:upload+ or +:download+
  # @param lock_record [ActiveRecord::Base] the record whose row lock serialises the
  #   counter updates of this token
  def take_counter!(key, lock_record)
    taken = with_row_lock(lock_record) { adjust_counter(key, -1) { |token| token[key].negative? } }
    error!("Token #{key} permission expired", 403) unless taken
  end

  # Runs the block holding an upload slot, and hands the slot back unless the block
  # completed. +ensure+ rather than +rescue+: Grape's +error!+ throws, it does not raise.
  #
  # @param lock_record [ActiveRecord::Base] see {#take_counter!}
  # @return [Object] the block's value
  def with_upload_slot(lock_record)
    take_counter!(:upload, lock_record)
    completed = false
    result = yield
    completed = true
    result
  ensure
    hand_back_upload_slot(lock_record) if completed == false
  end

  # Takes the row lock with a fresh query instead of +lock!+, which refuses a record
  # that counts as changed (a serialized column that does not round-trip, say).
  #
  # @return [Object] the block's value
  def with_row_lock(record)
    record.class.transaction do
      record.class.lock.where(id: record.id).pluck(:id)
      yield
    end
  end

  private

  # A failing handback must not hide why the upload failed; the slot then stays spent.
  def hand_back_upload_slot(lock_record)
    with_row_lock(lock_record) { adjust_counter(:upload, 1) }
  rescue StandardError => e
    Rails.logger.error("Could not hand back the upload slot: #{e.class}: #{e.message}")
  end

  # Re-reads the cached token and adds +delta+ to its +key+ counter, unless the token is
  # gone or the block rejects it. Call under the row lock.
  #
  # @return [Hash] the updated token
  # @return [nil] if the token is gone or the block rejected it
  def adjust_counter(key, delta)
    token = cache.read(cache_key)
    return if token.nil? || token[:token] != params[:token] || (block_given? && yield(token))

    token[key] += delta
    cache.write(cache_key, token)
    @cached_token = token
  end
end
