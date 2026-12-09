# frozen_string_literal: true

# Upload slots for flows that must store at most one upload per token. Unlike
# {ThirdPartyAppHelpers#update_cache}, the slot is taken before the upload is stored and
# handed back if nothing was stored, so a rejected attempt can be retried but two
# overlapping ones cannot both be stored. Relies on the cache helpers of
# {ThirdPartyAppHelpers}.
module ThirdPartyAppUploadSlotHelpers
  extend Grape::API::Helpers

  # Rejects a request whose token is unknown or whose upload slots are spent, before
  # any work is done.
  def check_upload_slot!
    return error!('Invalid token', 403) if cached_token.nil? || cached_token[:token] != params[:token]

    error!('Token upload permission expired', 403) if cached_token[:upload].negative?
  end

  # Runs the block holding an upload slot, and hands the slot back unless the block
  # completed. +ensure+ rather than +rescue+: Grape's +error!+ throws, it does not raise.
  #
  # @param lock_record [ActiveRecord::Base] the record whose row lock serialises the
  #   counter updates, so concurrent requests re-read it one after the other
  # @return the block's value
  def with_upload_slot(lock_record)
    taken = lock_record.with_lock { adjust_upload_slot(-1) { |token| token[:upload].negative? } }
    error!('Token upload permission expired', 403) unless taken
    completed = false
    result = yield
    completed = true
    result
  ensure
    lock_record.with_lock { adjust_upload_slot(1) } if completed == false
  end

  # Re-reads the cached token and adds +delta+ to its upload counter, unless the token is
  # gone or the block rejects it. Call under the lock.
  #
  # @return [Hash, nil] the updated token, or nil if it was left unchanged
  def adjust_upload_slot(delta)
    token = cache.read(cache_key)
    return if token.nil? || token[:token] != params[:token] || (block_given? && yield(token))

    token[:upload] += delta
    cache.write(cache_key, token)
    @cached_token = token
  end
end
