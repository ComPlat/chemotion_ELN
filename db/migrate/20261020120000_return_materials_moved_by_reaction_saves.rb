# frozen_string_literal: true

require_relative '../../lib/reactions_sample_history'

# Saving a reaction could move a material link of another reaction to the saved one: a copy of a
# reaction saved by an older client took the original's purification solvents, and a pending sample
# could take a link of the reaction it was added from. The original reaction then lost the material
# and the saved reaction used the original's sample, so its edits changed the original's sample.
#
# AddUniqueIndexToReactionsSamples (20261013120000) returns moved links that left a second link in
# the saved reaction. This migration returns the other moved links found in the logidze history,
# once or several times moved (a copy of a copy):
#
# 1. The link goes back to the reaction it was created in, with the values it had there. A link
#    soft-deleted with its copy is revived when its sample is still live.
# 2. Each reaction that took it and still exists keeps the material: a new sample split from the
#    original (a new sample for products), in that reaction's collections, linked with the values it
#    had there. Its variations are re-keyed to the new sample.
# 3. The original sample gets back the columns the takers' saves changed (amounts, label, name,
#    solvent), as they were when the link last left the original reaction. Columns someone else
#    changed since are kept.
#
# Every link is repaired on its own: a link that can't be repaired is skipped and reported with its
# id. A link is skipped when its original reaction is deleted or got that material again after the
# move, when its sample is deleted, or when its history changes the sample.
# rubocop:disable Metrics/ClassLength, Metrics/AbcSize, Metrics/CyclomaticComplexity, Metrics/PerceivedComplexity -- one-off data repair kept in one migration
class ReturnMaterialsMovedByReactionSaves < ActiveRecord::Migration[6.1]
  History = ReactionsSampleHistory

  # columns of a link that a reaction save writes, and that are restored from its history
  LINK_COLUMNS = %w[
    type reference equivalent position waste coefficient show_label gas_type gas_phase_data
    conversion_rate weight_percentage weight_percentage_reference
  ].freeze
  # link columns added after the history backfill: older snapshots lack them, so restore the defaults
  LATER_LINK_COLUMNS = { 'weight_percentage' => nil, 'weight_percentage_reference' => false }.freeze
  # flags a reaction holds on one material only
  SINGLE_FLAGS = %w[reference weight_percentage_reference].freeze
  # sample columns a reaction save wrote to an existing sample (UpdateMaterials#update_existing_sample)
  SAMPLE_COLUMNS = %w[
    target_amount_value target_amount_unit real_amount_value real_amount_unit metrics
    name short_label external_label solvent dry_solvent
  ].freeze
  # columns of one amount, kept or restored together: a value is only meaningful with its unit (the
  # metrics only hold display prefixes of values stored in base units)
  AMOUNT_GROUPS = [%w[target_amount_value target_amount_unit], %w[real_amount_value real_amount_unit]].freeze
  # link types with an equivalent (Sample#update_equivalent_for_reactions)
  EQUIVALENT_TYPES = %w[ReactionsStartingMaterialSample ReactionsReactantSample ReactionsProductSample].freeze
  # what a split takes from the sample of the time it left a reaction (it keeps its own label)
  SPLIT_COLUMNS = (SAMPLE_COLUMNS - %w[short_label]).freeze
  # without request metadata, versions written this close to a reaction save belong to that save
  SAVE_WINDOW_MS = 5_000
  # ids listed per reported outcome
  MAX_LISTED_IDS = 200
  REPORTS = {
    returned: 'returned to their original reaction',
    revived: 'revived (soft-deleted with their copy) and returned to their original reaction',
    origin_has_it: 'skipped: the original reaction got a material of that molecule in that role after the move',
    origin_gone: 'skipped: the original reaction is deleted',
    sample_gone: 'skipped: the sample is deleted',
    sample_elsewhere: 'skipped: soft-deleted with its copy, and its sample has another live link now',
    sample_changed: 'skipped: the history changes the sample',
    no_history: 'skipped: the history names no first reaction',
    failed: 'failed and left unchanged',
  }.freeze
  NOTES = {
    kept_columns: 'kept a column someone other than a taker changed after the move',
    analyses_after_move: 'have analyses added after the move (left on the original sample)',
    other_data_after_move: 'have residues, components or segments changed after the move (left as they are)',
    origin_variations: 'have no entry in the variations of their original reaction (dropped after the move)',
    taker_memberships: "are still in a taker's collection that is not one of their reaction's (not changed)",
  }.freeze

  # When the link +rs+ first moved into its current reaction (ms), from its history; NULL when it never did.
  FIRST_ENTRY_MS_SQL = <<~SQL.squish.freeze
    (SELECT min((v.value ->> 'ts')::bigint)
     FROM jsonb_array_elements(rs.log_data -> 'h') WITH ORDINALITY AS v(value, n)
     WHERE v.n > 1 AND (v.value -> 'c' ->> 'reaction_id')::integer = rs.reaction_id)
  SQL

  # When the link +rs+ last changed reaction (ms), from its history; NULL when it never did.
  LAST_MOVE_MS_SQL = <<~SQL.squish.freeze
    (SELECT max((v.value ->> 'ts')::bigint)
     FROM jsonb_array_elements(rs.log_data -> 'h') WITH ORDINALITY AS v(value, n)
     WHERE v.n > 1 AND v.value -> 'c' ? 'reaction_id')
  SQL

  def up
    # the clock that stamps created_at of the links this run creates (see #readded?)
    @started_at = Time.current
    # when the material of a link this run wrote entered its reaction (see #readded?)
    @entered = {}
    @outcomes = Hash.new { |hash, key| hash[key] = [] }
    @notes = Hash.new { |hash, key| hash[key] = [] }
    links = moved_links
    @claims = claims_by_material(links)
    repair_in_rounds(links)
    report(@outcomes, @notes)
  end

  # The returned links and the new samples are not changed back.
  def down; end

  private

  # Repairs the links in rounds. A link that a link not decided yet would block (see #blocker) waits
  # for a later round, with nothing written, so each decision sees what the other links really left in
  # place, whatever their order. When a round makes no progress, links block each other: one link of
  # such a cycle is decided on what is live only, and the rounds go on. Links that only wait behind the
  # cycle are not forced, so they see what it left.
  def repair_in_rounds(links)
    # moved links not decided yet: their repair can still put a material into a reaction
    @pending = links.to_set { |link| link['id'].to_i }
    # the link each waiting link waits for
    @waits_on = {}
    @forced = nil
    queue = links
    loop do
      waiting = queue.reject { |link| attempt(link) }
      break if waiting.empty?

      waiting = force_one(waiting) if waiting.size == queue.size
      queue = waiting
    end
  end

  # Decides one link of a cycle of waiting links on what is live only.
  #
  # @return [Array<Hash>] the links still waiting
  def force_one(waiting)
    forced = cycle_link(waiting)
    @forced = forced['id'].to_i
    attempt(forced)
    waiting - [forced]
  ensure
    @forced = nil
  end

  # A link on a cycle of waiting links: following the links they wait for from the first one ends on a
  # cycle, as every waiting link waits for another waiting link.
  def cycle_link(waiting)
    by_id = waiting.index_by { |link| link['id'].to_i }
    seen = Set.new
    id = waiting.first['id'].to_i
    id = @waits_on[id] while seen.add?(id) && by_id.key?(@waits_on[id])
    by_id[id]
  end

  # Repairs one link in its own savepoint and records the outcome.
  #
  # @return [Boolean] false when the link waits for a later round
  def attempt(link)
    link_notes = Hash.new { |hash, key| hash[key] = [] }
    @link_entered = {}
    outcome = ActiveRecord::Base.transaction(requires_new: true) { repair(link, link_notes) }
    return false if outcome == :waiting

    @outcomes[outcome] << link['id']
    link_notes.each { |key, ids| @notes[key].concat(ids) }
    @entered.merge!(@link_entered)
    true
  rescue StandardError => e
    @outcomes[:failed] << "#{link['id']} (#{e.class}: #{e.message.to_s.lines.first&.strip&.slice(0, 120)})"
    true
  ensure
    @pending.delete(link['id'].to_i) unless outcome == :waiting
  end

  # Where the repair of each moved link can put a material: its original reaction (dated by the link's
  # creation) and each reaction the link passed through on the way (dated by its move there). Links that
  # cannot be returned (sample deleted or replaced, no history) claim nothing.
  #
  # @return [Hash{Array => Array<Array(Integer, Integer)>}] [reaction id, link type, molecule id] =>
  #   [[link id, entered (ms)], ...]
  def claims_by_material(links)
    links.each_with_object(Hash.new { |hash, key| hash[key] = [] }) do |link, claims|
      next if link['molecule_id'].nil? || !link['sample_live']

      history = History.versions(link['log_data'])
      stretches = History.reaction_stretches(history)
      next if stretches.size < 2 || history.drop(1).any? { |version| version['c'].key?('sample_id') }

      material_claims(link, history, stretches).each do |reaction_id, type, entered|
        next if type.nil? || entered.nil?

        claims[[reaction_id, type, link['molecule_id'].to_i]] << [link['id'].to_i, entered]
      end
    end
  end

  def material_claims(link, history, stretches)
    origin_id = stretches.first[:reaction_id]
    claims = [[origin_id, origin_snapshot(history, stretches)['type'], link['created_ms']]]
    stretches.each_with_index.drop(1).each do |stretch, index|
      next if stretch[:reaction_id] == origin_id || index == stretches.size - 1

      claims << [stretch[:reaction_id], stretch_values(history, stretches, index)['type'],
                 history[stretch[:first]]['ts']]
    end
    claims
  end

  # Links whose history names another reaction first, live or soft-deleted, by their last move, newest
  # first: a material that entered a reaction after an older link left it is then repaired before that
  # older link, so {#readded?} sees where it ended up. Links with neither a move in their history nor a
  # creation time come last.
  def moved_links
    select_all(<<~SQL.squish).to_a
      SELECT rs.id, rs.reaction_id, rs.sample_id, rs.type, rs.log_data, s.molecule_id,
             (extract(epoch FROM rs.created_at) * 1000)::bigint AS created_ms,
             (rs.deleted_at IS NULL AND r.id IS NOT NULL AND r.deleted_at IS NULL) AS live,
             (s.id IS NOT NULL AND s.deleted_at IS NULL) AS sample_live
      FROM reactions_samples rs
      LEFT JOIN reactions r ON r.id = rs.reaction_id
      LEFT JOIN samples s ON s.id = rs.sample_id
      WHERE rs.log_data IS NOT NULL
        AND (rs.log_data #>> '{h,0,c,reaction_id}') IS NOT NULL
        AND (rs.log_data #>> '{h,0,c,reaction_id}')::integer IS DISTINCT FROM rs.reaction_id
      ORDER BY coalesce(#{LAST_MOVE_MS_SQL}, (extract(epoch FROM rs.created_at) * 1000)::bigint) DESC NULLS LAST,
               rs.id DESC
    SQL
  end

  # Returns one moved link and gives its takers their own samples.
  #
  # @param link [Hash] a row of {#moved_links}
  # @param notes [Hash{Symbol => Array}] collects findings to report (sample ids), kept only on success
  # @return [Symbol] the outcome, a key of {REPORTS}, or :waiting when a link not decided yet would
  #   block it (nothing is written then)
  def repair(link, notes)
    history = History.versions(link['log_data'])
    stretches = History.reaction_stretches(history)
    skip = skip_reason(link, history, stretches)
    return skip if skip

    takers = taker_plan(link, history, stretches)
    return :waiting if takers == :waiting

    sample = Sample.find(link['sample_id'])
    sample_history = sample_versions(sample.id)
    origin_id = stretches.first[:reaction_id]
    new_sample_ids = give_takers_samples(link, sample, history, stretches, sample_history, takers)
    snapshot = origin_snapshot(history, stretches)
    restored = restore_link(link['id'], origin_id, snapshot)
    # the material was the original's from the link's creation; its detours do not count
    @link_entered[link['id']] = link['created_ms']
    add_to_reaction_collections(sample.id, origin_id)
    refresh_tags([sample.id, *new_sample_ids])
    refresh_collection_labels(sample.id)
    restore_sample(sample, history, stretches, sample_history, notes)
    # after the sample's amounts are back: the link's equivalent was last computed in the taker (or
    # against an older reference amount of the original); with a single flag kept, every link's
    # equivalent follows its sample again
    recompute_after_flags(origin_id, link['id'], snapshot, restored)
    recompute_equivalents(origin_id, link['id'])
    recompute_gas(sample.id)
    note_leftovers(link, sample, history, stretches, notes)
    link['live'] ? :returned : :revived
  end

  def skip_reason(link, history, stretches)
    return :no_history if stretches.size < 2 || link['type'].nil?
    return :sample_changed if history.drop(1).any? { |version| version['c'].key?('sample_id') }
    return :sample_gone unless link['sample_live']

    origin_id = stretches.first[:reaction_id]
    return :origin_gone unless live_reaction?(origin_id)

    left = origin_departure(history, stretches)
    origin_type = origin_snapshot(history, stretches)['type']
    # no departure: the reaction was changed without a logged version after the last stretch
    return :no_history if origin_type.nil? || left.nil?
    return :sample_elsewhere if !link['live'] && other_live_link?(link)

    blocked = blocker(origin_id, origin_type, link, left['ts'])
    return :origin_has_it if blocked == :live

    :waiting if blocked == :pending
  end

  # The version that moved the link out of its original reaction for the last time, nil when none is
  # logged.
  def origin_departure(history, stretches)
    index = stretches.rindex { |stretch| stretch[:reaction_id] == stretches.first[:reaction_id] }
    stretches[index + 1] && history[stretches[index + 1][:first]]
  end

  # The link as it was at the end of its last stretch in the original reaction (a chain can pass
  # through the original again).
  def origin_snapshot(history, stretches)
    origin_id = stretches.first[:reaction_id]
    stretch_values(history, stretches, stretches.rindex { |stretch| stretch[:reaction_id] == origin_id })
  end

  # The link's values at the end of a stretch, without what the request that moved it out wrote just
  # before the move: saving the sample there first recomputed the link's equivalent from the taker's
  # amounts ({Sample#update_equivalent_for_reactions}).
  def stretch_values(history, stretches, index)
    versions = history[0..stretches[index][:last]]
    leaving = stretches[index + 1] && history[stretches[index + 1][:first]]
    # the stretch's first version (its move into the reaction) stays, even within the time window
    keep = stretches[index][:first] + 1
    versions = versions[0...-1] while leaving && versions.size > keep && same_request?(versions.last, leaving)
    with_later_defaults(History.snapshot(versions))
  end

  # Whether two versions were written by one request (by uuid, else within {SAVE_WINDOW_MS}).
  def same_request?(version, other)
    uuid = History.request_uuid(other)
    return History.request_uuid(version) == uuid if uuid

    (other['ts'] - version['ts']).abs <= SAVE_WINDOW_MS
  end

  # The reactions the link passed through (not its original reaction, not its holder) that get a sample
  # of their own: live ones that did not get that material again after it left (their last stretch).
  #
  # @return [Array<Integer>] the stretch indexes of the reactions that get a sample
  # @return [Symbol] :waiting when a link not decided yet would block one of them
  def taker_plan(link, history, stretches)
    origin_id = stretches.first[:reaction_id]
    holder_id = link['live'] ? link['reaction_id'] : nil
    plan = []
    stretches.each_with_index.drop(1).reverse_each.uniq { |stretch, _| stretch[:reaction_id] }.each do |stretch, index|
      reaction_id = stretch[:reaction_id]
      next if [origin_id, holder_id].include?(reaction_id) || index == stretches.size - 1
      next unless live_reaction?(reaction_id)

      type = stretch_values(history, stretches, index)['type']
      next if type.nil?

      blocked = blocker(reaction_id, type, link, history[stretches[index + 1][:first]]['ts'])
      return :waiting if blocked == :pending

      plan << index unless blocked
    end
    plan
  end

  # The current holder (when its link is live) and the planned reactions the link passed through get a
  # sample of their own.
  #
  # @param takers [Array<Integer>] stretch indexes from {#taker_plan}
  # @return [Array<Integer>] the ids of the new samples
  def give_takers_samples(link, sample, history, stretches, sample_history, takers) # rubocop:disable Metrics/ParameterLists
    new_ids = []
    if link['live']
      # its first entry into the holder: a material it held before moving on and back is not new there
      first_in_holder = stretches.find { |stretch| stretch[:reaction_id] == stretches.last[:reaction_id] }
      entered = history[first_in_holder[:first]]['ts']
      new_ids << give_sample(link['reaction_id'], sample, current_link_values(link['id']), nil, link['id'], entered)
    end
    takers.each do |index|
      stretch = stretches[index]
      left_at = history[stretches[index + 1][:first]]
      new_ids << give_sample(stretch[:reaction_id], sample, stretch_values(history, stretches, index),
                             sample_before(sample_history, left_at), link['id'], history[stretch[:first]]['ts'])
    end
    new_ids
  end

  # Links the reaction to a new sample split from +sample+.
  #
  # @param values [Hash] the link values in that reaction
  # @param columns [Hash, nil] sample columns of the time the material left that reaction; nil keeps the
  #   sample's current columns
  # @param moved_id [Integer] the moved link, ignored when checking the reaction's single flags
  # @param entered_ms [Integer] when the material entered that reaction (the move of the moved link)
  # @return [Integer] the id of the new sample
  def give_sample(reaction_id, sample, values, columns, moved_id, entered_ms) # rubocop:disable Metrics/ParameterLists
    reaction = Reaction.find(reaction_id)
    new_sample = new_sample_for(reaction, sample, values['type'])
    taken = columns&.slice(*SPLIT_COLUMNS)
    new_sample.update_columns(taken) if taken.present? # rubocop:disable Rails/SkipsModelValidations
    guarded = guard_single_flags(reaction_id, values.slice(*LINK_COLUMNS), moved_id)
    new_link = create_link(reaction_id, new_sample.id, guarded)
    @link_entered[new_link.id] = entered_ms
    recompute_after_flags(reaction_id, new_link.id, values, guarded)
    # the values are from when the material left (or the holder's current ones): the reference may differ now
    recompute_equivalents(reaction_id, new_link.id)
    recompute_gas(new_sample.id)
    rekey_variations(reaction, values['type'], sample.id, new_sample.id)
    new_sample.id
  end

  def new_sample_for(reaction, sample, type)
    user = new_sample_owner(reaction, sample)
    raise ActiveRecord::RecordNotFound, "no live user to own a sample of reaction #{reaction.id}" unless user

    new_sample = sample.create_subsample(user, reaction.collections.pluck(:id), true, 'reaction')
    # a product is a new sample, not a split (as the reaction editor creates it)
    new_sample.update!(parent: nil, short_label: nil) if type == 'ReactionsProductSample'
    new_sample
  end

  # The owner of a new sample: the reaction's creator, else the sample's, else the owner of one of the
  # reaction's collections. A sample's creator must be a live user.
  #
  # @return [User, nil] nil when none of them is a live user
  def new_sample_owner(reaction, sample)
    User.find_by(id: reaction.created_by) || User.find_by(id: sample.created_by) ||
      User.find_by(id: reaction.collections.where.not(user_id: nil).select(:user_id))
  end

  def current_link_values(link_id)
    select_all("SELECT #{LINK_COLUMNS.join(', ')} FROM reactions_samples WHERE id = #{connection.quote(link_id)}")
      .first
  end

  # Creates the link through its model, so the link callbacks (element tag, collections) run.
  def create_link(reaction_id, sample_id, values)
    attributes = values.to_h do |column, value|
      [column, History::JSONB_COLUMNS.include?(column) ? History.parse_json(value) : value]
    end
    attributes.delete('type').constantize.create!(attributes.merge('reaction_id' => reaction_id,
                                                                   'sample_id' => sample_id))
  end

  def restore_link(id, origin_id, snapshot)
    values = guard_single_flags(origin_id, snapshot.slice(*LINK_COLUMNS), id)
    assignments = values.map { |column, value| "#{connection.quote_column_name(column)} = #{quote_value(value)}" }
    assignments << "reaction_id = #{connection.quote(origin_id)}" << 'deleted_at = NULL' << 'updated_at = now()'
    execute("UPDATE reactions_samples SET #{assignments.join(', ')} WHERE id = #{connection.quote(id)}")
    values
  end

  # Puts the sample into every live collection of the reaction, reviving a soft-deleted membership (the
  # raw update of a returned link skips the link's own collection callback).
  def add_to_reaction_collections(sample_id, reaction_id)
    execute(<<~SQL.squish)
      INSERT INTO collections_samples (collection_id, sample_id)
      SELECT cr.collection_id, #{connection.quote(sample_id)} FROM collections_reactions cr
      JOIN collections c ON c.id = cr.collection_id AND c.deleted_at IS NULL
      WHERE cr.reaction_id = #{connection.quote(reaction_id)} AND cr.deleted_at IS NULL
      ON CONFLICT (sample_id, collection_id) DO UPDATE SET deleted_at = NULL
    SQL
  end

  # Fills the link columns an old snapshot lacks with their defaults.
  def with_later_defaults(snapshot)
    LATER_LINK_COLUMNS.merge(snapshot)
  end

  # Points the samples' element tags at the reaction of their live link (raw updates skip the callbacks).
  def refresh_tags(sample_ids)
    ReactionsSample.where(sample_id: sample_ids).find_each { |link| link.update_tag if link.respond_to?(:update_tag) }
  end

  # A reaction holds +reference+ and +weight_percentage_reference+ on one material only: a flag another
  # live link of the reaction holds (other than the moved link) is set to false.
  def guard_single_flags(reaction_id, values, moved_id)
    SINGLE_FLAGS.each_with_object(values.dup) do |flag, guarded|
      next unless flag?(guarded[flag])

      taken = select_value(<<~SQL.squish).present?
        SELECT 1 FROM reactions_samples
        WHERE reaction_id = #{connection.quote(reaction_id)} AND #{flag} AND deleted_at IS NULL
          AND id <> #{connection.quote(moved_id)}
      SQL
      guarded[flag] = false if taken
    end
  end

  # Renames the old sample's key to the new sample in the reaction's stored variations (keyed by
  # variation uuid, or an array in older data), keeping their shape. Nothing else changes.
  def rekey_variations(reaction, type, sample_id, new_sample_id)
    group = variations_group(type)
    raw = reaction[:variations]
    return if group.nil? || raw.blank?

    rename = ->(variation) { rekey_variation(variation, group, sample_id.to_s, new_sample_id.to_s) }
    rekeyed = raw.is_a?(Hash) ? raw.transform_values(&rename) : Array(raw).map(&rename)
    reaction.update_column(:variations, rekeyed) unless rekeyed == raw # rubocop:disable Rails/SkipsModelValidations
  end

  def rekey_variation(variation, group, old_key, new_key)
    materials = variation.is_a?(Hash) ? variation[group] : nil
    return variation unless materials.is_a?(Hash) && materials.key?(old_key)

    variation.merge(group => materials.transform_keys { |key| key == old_key ? new_key : key })
  end

  def variations_group(type)
    material_group = type.delete_prefix('Reactions').delete_suffix('Sample').underscore
    ReactionVariationMaterialKeys.variations_group_for(material_group)
  end

  # Sets the sample's columns back to their values when the link last left the original reaction, where
  # every later change of the column came from a save of a reaction that took it. An amount's value and
  # unit are kept together when either of them is ({AMOUNT_GROUPS}).
  #
  # @return [Array<String>] the changed columns kept because someone else changed them
  def restore_sample(sample, history, stretches, sample_history, notes)
    origin_id = stretches.first[:reaction_id]
    last_in_origin = stretches.rindex { |stretch| stretch[:reaction_id] == origin_id }
    taker_stretches = stretches.drop(last_in_origin + 1)
    earlier, later = split_at_move(sample_history, history[taker_stretches.first[:first]])
    return [] if earlier.empty?

    before = History.snapshot(earlier)
    changed = SAMPLE_COLUMNS.select { |column| before.key?(column) && later.any? { |v| v['c'].key?(column) } }
    takers = taker_saves(history, taker_stretches) if changed.any?
    kept, restored = changed.partition { |column| !later.select { |v| v['c'].key?(column) }.all?(&takers) }
    AMOUNT_GROUPS.each do |group|
      next if (group & kept).empty?

      kept |= group & restored
      restored -= group
    end
    notes[:kept_columns] << sample.id if kept.any?
    write_sample(sample.id, restored.index_with { |column| before[column] }, notes)
    kept
  end

  # Recomputes equivalents (and yields) from the samples' current amounts, as a sample save does. Links
  # to a deleted sample keep theirs, and none changes when the reference's sample is deleted.
  #
  # @param link_id [Integer, nil] only this link; nil for every link of the reaction
  def recompute_equivalents(reaction_id, link_id = nil)
    reference = ReactionsSample.find_by(reaction_id: reaction_id, reference: true)
    return if reference && reference.sample.nil?

    links = ReactionsSample.where(reaction_id: reaction_id, type: EQUIVALENT_TYPES, sample_id: Sample.select(:id))
    links = links.where(id: link_id) if link_id
    links.find_each(&:update_equivalent)
  end

  # Recomputes the turnover numbers of the gas products of the sample's reaction from its amount, when
  # it is the catalyst there, as a sample save does (the raw writes skip it).
  def recompute_gas(sample_id)
    Sample.find(sample_id).send(:update_gas_material)
  end

  # After a link that held a single flag is written: when it keeps a flag, the reaction's equivalents
  # follow its sample again (the save that moved it recomputed them from the taker's amounts); when the
  # guard dropped the flag, the link's own equivalent was computed as the reference's.
  #
  # @param values [Hash] the link values before {#guard_single_flags}
  # @param guarded [Hash] the values written
  def recompute_after_flags(reaction_id, link_id, values, guarded)
    held = SINGLE_FLAGS.select { |flag| flag?(values[flag]) }
    return if held.empty?

    recompute_equivalents(reaction_id, held.any? { |flag| flag?(guarded[flag]) } ? nil : link_id)
  end

  def flag?(value)
    ActiveModel::Type::Boolean.new.cast(value) == true
  end

  # Refreshes the collection labels in the sample's element tag (raw collection inserts skip its callbacks).
  def refresh_collection_labels(sample_id)
    Sample.find(sample_id).update_tag!(collection_tag: true)
  end

  def write_sample(sample_id, values, notes)
    current = select_all("SELECT #{SAMPLE_COLUMNS.join(', ')} FROM samples WHERE id = #{connection.quote(sample_id)}")
              .first
    changed = values.reject { |column, value| same_value?(column, value, current[column]) }
    return if changed.empty?

    assignments = changed.map { |column, value| "#{connection.quote_column_name(column)} = #{quote_value(value)}" }
    assignments << 'updated_at = now()'
    execute("UPDATE samples SET #{assignments.join(', ')} WHERE id = #{connection.quote(sample_id)}")
    notes[:restored_samples] << sample_id
  end

  def sample_versions(sample_id)
    History.versions(select_value("SELECT log_data FROM samples WHERE id = #{connection.quote(sample_id)}"))
  end

  # The sample's columns before the save that wrote the given link version.
  #
  # @return [Hash] empty when the sample's history starts later
  def sample_before(sample_history, move)
    before, = split_at_move(sample_history, move)
    before.empty? ? {} : History.snapshot(before)
  end

  # Splits the sample's history at the save that wrote the given link version: every version from the
  # first one not before it on counts as later, so none is left out of both.
  #
  # @return [Array(Array<Hash>, Array<Hash>)] +[before, later]+ — the versions before the save and since
  def split_at_move(sample_history, move)
    index = sample_history.index { |version| !before_move?(version, move) } || sample_history.size
    [sample_history.take(index), sample_history.drop(index)]
  end

  def before_move?(version, move)
    uuid = History.request_uuid(move)
    return false if uuid && History.request_uuid(version) == uuid

    version['ts'] < (uuid ? move['ts'] : move['ts'] - SAVE_WINDOW_MS)
  end

  # Builds the test of whether a sample version was written by a save of a reaction that took the
  # link: same request as a save that moved the link to a taker or as a save of a taker reaction since
  # the link left the original (see {#reaction_save?}), or (without request metadata) written within
  # {SAVE_WINDOW_MS} of one.
  #
  # Other versions of the link or of a taker reaction are no evidence: saving the sample anywhere
  # recomputes the equivalents of its reaction's links and saves the reaction, whose scheme shows the
  # yields ({Sample#update_equivalent_for_reactions}, {Sample#update_svg_for_reactions}), so a sample
  # editor save writes such versions in its own request.
  #
  # @param taker_stretches [Array<Hash>] the stretches after the link last left the original reaction
  # @return [Proc] called with a sample version
  def taker_saves(history, taker_stretches)
    since_ts = history[taker_stretches.first[:first]]['ts']
    versions = taker_stretches.map { |stretch| history[stretch[:first]] }
    taker_stretches.map { |stretch| stretch[:reaction_id] }.uniq.each do |id|
      versions += History.versions(select_value("SELECT log_data FROM reactions WHERE id = #{connection.quote(id)}"))
                         .select { |version| version['ts'] >= since_ts - SAVE_WINDOW_MS && reaction_save?(version) }
    end
    uuids = versions.filter_map { |version| History.request_uuid(version) }.to_set
    times = versions.pluck('ts')
    lambda do |version|
      uuid = History.request_uuid(version)
      next uuids.include?(uuid) if uuid

      times.any? { |ts| (version['ts'] - ts).abs <= SAVE_WINDOW_MS }
    end
  end

  # Whether a reaction version was written by a save of the reaction itself: its creation, or the touch
  # (+updated_at+ alone) the reaction API makes on every update. A reaction saved because one of its
  # samples was saved writes only the columns that changed.
  def reaction_save?(version)
    version['c'].key?('id') || (version['c'].keys - %w[updated_at]).empty?
  end

  # Reports what a returned sample still carries from its takers, and a returned material missing from
  # its original reaction's variations: none of this is changed.
  def note_leftovers(link, sample, history, stretches, notes)
    moved_at = "to_timestamp(#{connection.quote(origin_departure(history, stretches)['ts'])} / 1000.0)"
    origin_id = stretches.first[:reaction_id]
    id = connection.quote(sample.id)
    notes[:analyses_after_move] << sample.id if select_value(<<~SQL.squish).present?
      SELECT 1 FROM containers c
      JOIN container_hierarchies h ON h.descendant_id = c.id
      JOIN containers root ON root.id = h.ancestor_id AND root.containable_type = 'Sample'
        AND root.containable_id = #{id} AND root.container_type = 'root'
      WHERE c.container_type = 'analysis' AND c.created_at > #{moved_at}
    SQL
    notes[:other_data_after_move] << sample.id if select_value(<<~SQL.squish).present?
      SELECT 1 FROM residues WHERE sample_id = #{id} AND updated_at > #{moved_at}
      UNION ALL SELECT 1 FROM components WHERE sample_id = #{id} AND updated_at > #{moved_at}
      UNION ALL SELECT 1 FROM segments WHERE element_type = 'Sample' AND element_id = #{id} AND updated_at > #{moved_at}
    SQL
    notes[:taker_memberships] << sample.id if select_value(<<~SQL.squish).present?
      SELECT 1 FROM collections_samples cs
      JOIN collections_reactions taker ON taker.collection_id = cs.collection_id AND taker.deleted_at IS NULL
        AND taker.reaction_id = #{connection.quote(link['reaction_id'])}
      WHERE cs.sample_id = #{id} AND cs.deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM collections_reactions own WHERE own.collection_id = cs.collection_id
                          AND own.deleted_at IS NULL AND own.reaction_id = #{connection.quote(origin_id)})
    SQL
    origin_type = origin_snapshot(history, stretches)['type']
    notes[:origin_variations] << sample.id if variation_entry_missing?(origin_id, origin_type, sample.id)
  end

  # Whether the reaction has variations for the material's group, but none of them names the sample.
  def variation_entry_missing?(reaction_id, type, sample_id)
    group = variations_group(type)
    raw = Reaction.find(reaction_id)[:variations]
    return false if group.nil? || raw.blank?

    variations = raw.is_a?(Hash) ? raw.values : Array(raw)
    variations.none? do |variation|
      variation.is_a?(Hash) && variation[group].is_a?(Hash) && variation[group].key?(sample_id.to_s)
    end
  end

  def live_reaction?(id)
    select_value("SELECT 1 FROM reactions WHERE id = #{connection.quote(id)} AND deleted_at IS NULL").present?
  end

  # Whether the reaction holds a material of the link's molecule in that role that it got after
  # +since_ts+ (ms). Each live link there is dated by when its material first entered the reaction: the
  # first move of the link into it, else its creation; a link back in its first reaction (moved away and
  # returned) by its creation; a link this run wrote by the entry of the material it carries (a returned
  # link by its creation, a new sample by the first move into its reaction of the link it replaces). A
  # material the reaction had when the link left thus never counts, wherever its link went in between.
  def readded?(reaction_id, type, link, since_ts)
    return false if link['molecule_id'].nil? || type.nil?

    candidates = select_all(<<~SQL.squish).to_a
      SELECT rs.id, (extract(epoch FROM rs.created_at) * 1000)::bigint AS created_ms,
             rs.created_at >= #{connection.quote(@started_at)} AS this_run,
             (rs.log_data #>> '{h,0,c,reaction_id}')::integer IS NOT DISTINCT FROM rs.reaction_id AS at_first,
             #{FIRST_ENTRY_MS_SQL} AS moved_ms
      FROM reactions_samples rs JOIN samples s ON s.id = rs.sample_id AND s.deleted_at IS NULL
      WHERE rs.reaction_id = #{connection.quote(reaction_id)}
        AND rs.type = #{connection.quote(type)}
        AND rs.deleted_at IS NULL AND rs.id <> #{connection.quote(link['id'])}
        AND s.molecule_id = #{connection.quote(link['molecule_id'])}
    SQL
    candidates.any? do |row|
      entered = entered_ms(row)
      entered.present? && entered > since_ts
    end
  end

  # Whether the reaction got a material of the link's molecule in that role after +since_ts+ (ms):
  # :live when it holds one ({#readded?}); :pending when a link not decided yet would put one there (the
  # link then waits, unless it is the link forced out of a cycle); nil otherwise.
  def blocker(reaction_id, type, link, since_ts)
    return :live if readded?(reaction_id, type, link, since_ts)

    own = link['id'].to_i
    return if @forced == own || link['molecule_id'].nil?

    claims = @claims[[reaction_id, type, link['molecule_id'].to_i]]
    claim = claims.find { |id, entered| id != own && @pending.include?(id) && entered > since_ts }
    return unless claim

    @waits_on[own] = claim.first
    :pending
  end

  # When the material of a live link entered its reaction (ms), nil when unknown.
  def entered_ms(row)
    id = row['id'].to_i
    return @entered[id] if @entered.key?(id)
    return @link_entered[id] if @link_entered.key?(id)
    # written this run by code that did not record it (none expected): not a material it got earlier
    return if row['this_run']
    return row['created_ms'] if row['at_first']

    row['moved_ms'] || row['created_ms']
  end

  def other_live_link?(link)
    select_value(<<~SQL.squish).present?
      SELECT 1 FROM reactions_samples
      WHERE sample_id = #{connection.quote(link['sample_id'])} AND id <> #{connection.quote(link['id'])}
        AND deleted_at IS NULL
    SQL
  end

  def same_value?(column, left, right)
    type = Sample.type_for_attribute(column)
    return History.parse_json(left) == History.parse_json(right) if %i[jsonb json].include?(type.type)

    type.cast(left) == type.cast(right)
  end

  def quote_value(value)
    connection.quote(value.is_a?(Hash) || value.is_a?(Array) ? value.to_json : value)
  end

  def report(outcomes, notes)
    REPORTS.each do |key, text|
      ids = outcomes[key]
      say "#{ids.size} moved reaction-sample link(s) #{text}#{listed(ids)}" if ids.any? || key == :returned
    end
    say "restored the columns of #{notes[:restored_samples].uniq.size} original sample(s) from before the move"
    NOTES.each do |key, text|
      ids = notes[key].uniq
      say "#{ids.size} returned sample(s) #{text}#{listed(ids)}" if ids.any?
    end
  end

  def listed(ids)
    return '' if ids.empty?

    more = ids.size > MAX_LISTED_IDS ? ", … #{ids.size - MAX_LISTED_IDS} more" : ''
    " (ids: #{ids.first(MAX_LISTED_IDS).join(', ')}#{more})"
  end
end
# rubocop:enable Metrics/ClassLength, Metrics/AbcSize, Metrics/CyclomaticComplexity, Metrics/PerceivedComplexity
