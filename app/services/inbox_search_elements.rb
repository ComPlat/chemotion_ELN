# frozen_string_literal: true

class InboxSearchElements
  def self.call(**args)
    new(**args).call
  end

  # @param anchored [Boolean] match samples on the whole stem (optionally followed by a
  #   single letter suffix such as `-A`) instead of a substring. Used by inbox
  #   auto-transfer, where a single hit is assigned without user confirmation.
  #   The stem with its `_<alphanumerics>` part is tried first, so `JB-R23_1.pdf`
  #   finds `JB-R23_1` rather than its parent `JB-R23`.
  def initialize(search_string:, current_user:, element:, anchored: false)
    @stem = search_string.chomp(File.extname(search_string))
    @search_string = strip_underscore_part(@stem)
    @current_user = current_user
    @element = element
    @anchored = anchored
  end

  def call
    records.select { |r| ElementPolicy.new(@current_user, r).update? }
  end

  private

  # Strip a trailing `_<alphanumerics>` part, such as a counter or a method tag:
  # the stems of `SVS-1265_2.jpg` and `SVS-1265_UV.jpg` both become `SVS-1265`.
  # Only the last `_` part is removed; a bare trailing `_` is kept.
  def strip_underscore_part(stem)
    stem.sub(/_[A-Za-z0-9]+\z/, '')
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
    return in_editable_collections(substring_sample_matches) unless @anchored

    full_stem_matches = in_editable_collections(anchored_sample_matches(@stem))
    return full_stem_matches if @stem == @search_string || full_stem_matches.exists?

    in_editable_collections(anchored_sample_matches(@search_string))
  end

  def in_editable_collections(scope)
    collection_ids = Collection.own_collections_for(@current_user).ids
    collection_ids += Collection.shared_with_minimum_permission_level(
      @current_user, CollectionShare.permission_level(:edit_elements)
    ).ids

    scope
      .joins(:collections_samples)
      .where(collections_samples: { collection_id: collection_ids })
      .includes(:reactions_samples)
      .distinct
  end

  def substring_sample_matches
    return Sample.none if @search_string.blank?

    Sample.by_name(@search_string)
          .or(Sample.by_external_label(@search_string))
          .or(Sample.by_short_label(@search_string))
  end

  def anchored_sample_matches(stem)
    return Sample.none if stem.blank?

    pattern = "^#{Regexp.escape(stem)}(-?[a-z])?$"
    Sample.where(
      'samples.name ~* :pattern OR samples.external_label ~* :pattern OR samples.short_label ~* :pattern',
      pattern: pattern,
    )
  end

  def reactions
    return Reaction.none if @search_string.blank?

    Reaction
      .by_name(@search_string)
      .or(Reaction.by_short_label(@search_string))
  end
end
