# frozen_string_literal: true

module ReactionVariationMaterialKeys
  # Finds the own material a stale variations key of a reaction stands for (see
  # {ReactionVariationMaterialKeys#reconcile_variation_material_keys}).
  #
  # The origin reactions' materials and the identities (molecule, macromolecule) of their and the
  # reaction's materials are loaded once, when a key first needs them.
  class KeyResolver
    # @param key_map [Hash{String => Hash{String => String}}] group => client key => persisted key
    # @param origins [Array<Reaction>] origin reactions, in order of preference
    # @param own_keys [Hash{String => Array<String>}] the reaction's variations keys, per group
    def initialize(key_map:, origins:, own_keys:)
      @key_map = key_map
      @origins = origins
      @own_keys = own_keys
    end

    # Own keys the key may stand for, in order of preference: its +key_map+ translation, then per
    # origin the own material at the position the key's material holds in that origin, when both are
    # the same molecule or macromolecule.
    #
    # @return [Array<String>]
    def candidates(group, key)
      [@key_map.dig(group, key), *position_maps.map { |map| map.dig(group, key) }].compact
    end

    # The identity of an own key, or of a key of an origin's material. Keys of other materials have
    # none, so they are never matched by identity.
    #
    # @return [Array(Symbol, Integer), nil] +[:molecule, id]+ or +[:sbmm, macromolecule id]+
    def identity(key)
      load
      @identities[key]
    end

    private

    def position_maps
      load
      @position_maps
    end

    def load
      return if @identities

      if @origins.empty?
        @identities = {}
        @position_maps = []
        return
      end

      origin_keys = @origins.map(&:variation_material_keys)
      @identities = identities((origin_keys.flat_map { |keys| keys.values.flatten } + @own_keys.values.flatten).uniq)
      @position_maps = origin_keys.map do |keys|
        MATERIAL_GROUPS.keys.index_with { |group| same_identity_pairs(keys[group], @own_keys[group]) }
      end
    end

    # Pairs by position; materials without a molecule or macromolecule are never paired, so values
    # can't reach an unrelated material.
    def same_identity_pairs(origin_keys, own_keys)
      origin_keys.zip(own_keys).select do |origin_key, own_key|
        own_key && @identities[origin_key] && @identities[origin_key] == @identities[own_key]
      end.to_h
    end

    def identities(keys)
      sbmm_keys, sample_keys = keys.partition { |key| key.start_with?(SBMM_KEY_PREFIX) }
      sample_identities(sample_keys).merge(sbmm_identities(sbmm_keys))
    end

    def sample_identities(keys)
      Sample.with_deleted.where(id: keys).where.not(molecule_id: nil).pluck(:id, :molecule_id)
            .to_h { |sample_id, molecule_id| [sample_id.to_s, [:molecule, molecule_id]] }
    end

    def sbmm_identities(keys)
      ids = keys.map { |key| key.delete_prefix(SBMM_KEY_PREFIX) }
      rows = SequenceBasedMacromoleculeSample.with_deleted.where(id: ids)
                                             .where.not(sequence_based_macromolecule_id: nil)
                                             .pluck(:id, :sequence_based_macromolecule_id)
      rows.to_h { |id, macromolecule_id| [ReactionVariationMaterialKeys.sbmm_key(id), [:sbmm, macromolecule_id]] }
    end
  end
end
