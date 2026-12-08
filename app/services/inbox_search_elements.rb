# frozen_string_literal: true

class InboxSearchElements
  def self.call(**args)
    new(**args).call
  end

  # @param anchored [Boolean] match samples on the whole stem (optionally followed by a
  #   single letter suffix such as `-A`) instead of a substring. Used by inbox
  #   auto-transfer, where a single hit is assigned without user confirmation.
  def initialize(search_string:, current_user:, element:, anchored: false)
    @search_string = normalize(search_string)
    @current_user = current_user
    @element = element
    @anchored = anchored
  end

  def call
    records.select { |r| ElementPolicy.new(@current_user, r).update? }
  end

  private

  # Strip the extension and a trailing `_<alphanumerics>` part in front of it,
  # such as a counter or a method tag: `SVS-1265_2.jpg` and `SVS-1265_UV.jpg`
  # both become `SVS-1265`. Only the last `_` part is removed.
  def normalize(str)
    str.chomp(File.extname(str)).sub(/_[A-Za-z0-9]*\z/, '')
  end

  def records
    case @element
    when :sample   then samples
    when :reaction then reactions
    else
      raise ArgumentError, "Unsupported element: #{@element.inspect}"
    end
  end

  def samples
    collection_ids = Collection.own_collections_for(@current_user).ids
    collection_ids += Collection.shared_with_minimum_permission_level(
      @current_user, CollectionShare.permission_level(:edit_elements)
    ).ids

    sample_matches
      .joins(:collections_samples)
      .where(collections_samples: { collection_id: collection_ids })
      .includes(:reactions)
      .distinct
  end

  def sample_matches
    return anchored_sample_matches if @anchored

    Sample.by_name(@search_string)
          .or(Sample.by_external_label(@search_string))
          .or(Sample.by_short_label(@search_string))
  end

  def anchored_sample_matches
    pattern = "^#{Regexp.escape(@search_string)}(-?[a-z])?$"
    Sample.where(
      'samples.name ~* :pattern OR samples.external_label ~* :pattern OR samples.short_label ~* :pattern',
      pattern: pattern,
    )
  end

  def reactions
    Reaction
      .by_name(@search_string)
      .or(Reaction.by_short_label(@search_string))
  end
end
