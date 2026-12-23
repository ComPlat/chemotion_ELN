# frozen_string_literal: true

# Repairs stored variations whose material keys aren't among the reaction's own materials, which the
# Variations tab can't display (see {ReactionVariationMaterialKeys}):
# - copies still keyed by the source reaction's samples are remapped (via +origin+).
#   Copies of copies made before the copy re-keyed variations hold the keys of an earlier ancestor, so
#   +origin+ is followed until the ancestors reached own every stale key (stopping at a cycle or a
#   missing reaction); keys are mapped from the nearest ancestor owning them, materials it no longer has
#   included, onto the own material of the same molecule;
# - keys of a material that was removed and added again are moved to the new one;
# - keys of materials removed while the Variations tab was not mounted are dropped.
#
# Run through +rake reactions:repair_variation_keys+ (dry run by default). Every remapped reaction and
# every dropped key is reported through the given logger.
#
# Side effects when applied:
# - the column is written with +update_column+, so callbacks don't run and +updated_at+ is kept;
# - the logidze trigger still records a version (without author) per repaired reaction. Reverting that
#   version from the History tab restores the old keys; they are dropped again by the next save that
#   changes the reaction's materials, and the Variations tab hides them meanwhile;
# - soft-deleted reactions are skipped (their samples are usually soft-deleted too, so every key would
#   look orphaned).
module Usecases
  module Reactions
    class RepairVariationMaterialKeys
      Result = Struct.new(:checked, :repaired, :failed, keyword_init: true)

      # @param apply [Boolean] write the repaired variations; +false+ only reports
      # @param logger [#info, #warn]
      def initialize(apply: false, logger: Rails.logger)
        @apply = apply
        @logger = logger
      end

      # @return [Result] counts; +repaired+ counts reactions that changed (or would change)
      def execute!
        result = Result.new(checked: 0, repaired: [], failed: [])
        scope.find_each do |reaction|
          result.checked += 1
          repair(reaction, result)
        rescue StandardError => e
          result.failed << reaction.id
          @logger.warn("Reaction #{reaction.id}: variations not repaired (#{e.class}: #{e.message})")
        end
        result
      end

      private

      def scope
        Reaction.where("variations IS NOT NULL AND variations NOT IN ('[]'::jsonb, '{}'::jsonb)")
      end

      def repair(reaction, result)
        own_keys = reaction.variation_material_keys
        stale_keys = reaction.stale_variation_material_keys(own_keys)
        return if stale_keys.empty?

        replaced_keys = reaction.replaced_variation_material_keys(own_keys)
        origins = origin_chain(reaction, stale_keys - replaced_keys.values.flat_map(&:keys))
        log_replaced(reaction, stale_keys, replaced_keys)
        reconciled = reaction.reconcile_variation_material_keys(
          key_map: replaced_keys, origin_reactions: origins,
          on_drop: ->(group, key, entry, reason) { log_drop(reaction, group, key, entry, reason) }
        )
        return if reconciled == reaction.variations

        result.repaired << reaction.id
        log_repair(reaction, origins)
        store(reaction, reconciled) if @apply
      end

      def store(reaction, variations)
        reaction.variations = variations
        reaction.send(:transform_variations) # keep the stored format: a hash keyed by variation uuid
        reaction.update_column(:variations, reaction[:variations]) # rubocop:disable Rails/SkipsModelValidations
      end

      # The reaction's ancestors along +origin+, nearest first, up to the first one after which every
      # stale key is a current or removed material of an ancestor reached. Soft-deleted ancestors are
      # included.
      #
      # @param stale_keys [Array<String>]
      # @return [Array<Reaction>]
      def origin_chain(reaction, stale_keys)
        chain = []
        uncovered = stale_keys.to_set
        seen = Set[reaction.id]
        next_id = origin_id(reaction)
        while next_id && uncovered.any? && seen.add?(next_id)
          ancestor = Reaction.with_deleted.find_by(id: next_id)
          break unless ancestor

          chain << ancestor
          live_keys = ancestor.variation_material_keys
          removed_keys = ancestor.removed_variation_material_keys(live_keys)
          uncovered.subtract((live_keys.values + removed_keys.values).flatten)
          next_id = origin_id(ancestor)
        end
        chain
      end

      # +origin+ is free-form JSON: the id may be stored as a string.
      def origin_id(reaction)
        origin = reaction.origin
        Integer(origin['id'], exception: false) if origin.is_a?(Hash) && origin['id']
      end

      def log_repair(reaction, origins)
        @logger.info(
          "Reaction #{reaction.id}: #{@apply ? 'repaired' : 'would repair'} variations material keys " \
          "(origin chain: #{origins.map(&:id).join(' -> ').presence || 'none'})",
        )
      end

      def log_replaced(reaction, stale_keys, replaced_keys)
        replaced_keys.each do |group, keys|
          keys.slice(*stale_keys).each do |removed_key, own_key|
            @logger.warn("Reaction #{reaction.id}: #{group} key #{removed_key} [replaced], its material was added " \
                         "again as #{own_key}")
          end
        end
      end

      # Only an ambiguous key is logged as a +warn+ to review: its material may still be there. The others
      # were removed, or are outdated entries of a material that has a current one.
      def log_drop(reaction, group, key, entry, reason)
        message = "Reaction #{reaction.id}: #{@apply ? 'drops' : 'would drop'} #{group} key #{key} " \
                  "[#{reason}] (#{entry.to_json.truncate(200)})"
        reason == :ambiguous ? @logger.warn(message) : @logger.info(message)
      end
    end
  end
end
