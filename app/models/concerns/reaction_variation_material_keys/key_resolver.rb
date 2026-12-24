# frozen_string_literal: true

module ReactionVariationMaterialKeys
  # Finds the own material each stale variations key of a reaction stands for (see
  # {ReactionVariationMaterialKeys#reconcile_variation_material_keys}).
  #
  # The origin reactions' materials and the identities (molecule, macromolecule) of their and the
  # reaction's materials are loaded once, when a key first needs them.
  class KeyResolver
    # A key with the own key it stands for, or with the reason why none was found.
    Placement = Struct.new(:key, :target, :reason)

    # @param key_map [Hash{String => Hash{String => String}}] group => client key => persisted key
    # @param origins [Array<Reaction>] origin reactions, nearest first
    # @param own_keys [Hash{String => Array<String>}] the reaction's variations keys, per group
    def initialize(key_map:, origins:, own_keys:)
      @key_map = key_map
      @origins = origins
      @own_keys = own_keys
    end

    # Resolves the stale keys of one variation's group: through +key_map+, then origin by origin, so a
    # nearer origin's keys come before those of an older one. Several placements can have the same
    # target; the first one counts.
    #
    # @param keys [Array<String>]
    # @return [Array<Placement>] one per key, in order of preference
    def placements(group, keys)
      mapped, rest = keys.partition { |key| @own_keys[group].include?(@key_map.dig(group, key)) }
      placed = mapped.map { |key| Placement.new(key, @key_map.dig(group, key)) }
      return placed if rest.empty?

      origin_materials.each do |materials|
        owned, rest = rest.partition { |key| (materials[:live][group] + materials[:removed][group]).include?(key) }
        placed.concat(origin_placements(group, owned, materials))
      end
      placed + rest.map { |key| Placement.new(key, nil, :no_match) }
    end

    private

    def origin_placements(group, keys, materials)
      keys.group_by { |key| identity(key) }.flat_map do |identity, rivals|
        same_own = own_keys_of(identity, group)
        reason = same_own.empty? ? :no_match : :ambiguous
        pairs = same_own.empty? ? {} : pairs_for(group, rivals, materials, same_own)
        rivals.map { |key| Placement.new(key, pairs[key], (reason unless pairs.key?(key))) }
      end
    end

    def own_keys_of(identity, group)
      identity ? @own_keys[group].select { |key| identity(key) == identity } : []
    end

    # @param rivals [Array<String>] stale keys of one identity
    # @param same_own [Array<String>] the reaction's own keys of that identity
    # @return [Hash{String => String}] origin key => own key
    def pairs_for(group, rivals, materials, same_own)
      return removed_pairs(rivals, same_own) if (rivals & materials[:removed][group]).any?

      origin_keys = materials[:live][group]
      return placeholder_pairs(origin_keys, @own_keys[group]) if placeholder?(rivals.first)

      live_pairs(origin_keys, @own_keys[group], same_own)
    end

    # Pairs an origin's materials of one identity with the reaction's:
    # - as many in both: in order, wherever they are in the group;
    # - more in the reaction (materials were added): only up to the first position where the groups
    #   differ, as the positions behind it may have shifted;
    # - more in the origin: none, as any of them can be the one the reaction doesn't have.
    def live_pairs(origin_keys, own_keys, same_own)
      same_origin = origin_keys.select { |key| identity(key) == identity(same_own.first) }
      return same_origin.zip(same_own).to_h if same_origin.size == same_own.size

      same_origin.size < same_own.size ? aligned_pairs(origin_keys, own_keys) : {}
    end

    def aligned_pairs(origin_keys, own_keys)
      origin_keys.zip(own_keys).take_while { |origin_key, own_key| identity(origin_key) == identity(own_key) }.to_h
    end

    # Materials without a structure are paired only by position in groups that are the same throughout.
    def placeholder_pairs(origin_keys, own_keys)
      pairs = aligned_pairs(origin_keys, own_keys)
      pairs.size == origin_keys.size && pairs.size == own_keys.size ? pairs : {}
    end

    # The position of a material removed from an origin says nothing any more, so its key is placed only
    # when neither the key nor the own material has a rival of the same identity.
    def removed_pairs(rivals, same_own)
      return {} if placeholder?(rivals.first) || rivals.size > 1 || same_own.size > 1

      { rivals.first => same_own.first }
    end

    def placeholder?(key)
      identity(key)&.first == :placeholder
    end

    def origin_materials
      @origin_materials ||= @origins.map do |origin|
        live = origin.variation_material_keys
        { live: live, removed: origin.removed_variation_material_keys(live) }
      end
    end

    # @return [Array(Symbol, Integer), nil] see {Identities.load}
    def identity(key)
      @identities ||= Identities.load(
        [@own_keys, *origin_materials.flat_map(&:values)].flat_map { |keys| keys.values.flatten },
      )
      @identities[key]
    end
  end
end
