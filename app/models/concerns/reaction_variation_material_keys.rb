# frozen_string_literal: true

# Keeps the material keys of a reaction's variations in step with the reaction's own materials.
#
# A variation stores per material group (see {MATERIAL_GROUPS}) a hash keyed by the variations key of a
# material: the sample id, or +"sbmm:<id>"+ for a sequence-based macromolecule sample. The Variations
# tab can only display keys of the reaction's current materials.
#
# {Usecases::Reactions::UpdateMaterials} reconciles the keys whenever it has (re)linked the materials:
# keys are translated through its exact key map (a copy is sent keyed by the materials' preliminary ids),
# keys of the source reaction (+origin+) are mapped by group position for copies, and what neither
# resolves is dropped. {Usecases::Reactions::RepairVariationMaterialKeys} does the same for stored data,
# following +origin+ back to the ancestor whose own materials the keys are. A key is only ever placed on
# a material of the same molecule, and dropped when it is unclear which one.
module ReactionVariationMaterialKeys
  extend ActiveSupport::Concern

  # Variations material group => the reaction association holding that group's samples, in position order.
  MATERIAL_GROUPS = {
    'startingMaterials' => :starting_materials,
    'reactants' => :reactants,
    'products' => :products,
    'solvents' => :solvents,
  }.freeze
  SBMM_KEY_PREFIX = 'sbmm:'

  # @param material_group [String] a material group as UpdateMaterials names it, e.g. +"starting_material"+
  # @return [String, nil] the variations group, or nil for groups without variations (purification solvents)
  def self.variations_group_for(material_group)
    association = material_group == 'reactant_sbmm' ? :reactants : :"#{material_group}s"
    MATERIAL_GROUPS.key(association)
  end

  # @return [String] the variations key of a sequence-based macromolecule sample
  def self.sbmm_key(id)
    "#{SBMM_KEY_PREFIX}#{id}"
  end

  # Variations keys of the reaction's materials, per group, in position order.
  #
  # @return [Hash{String => Array<String>}]
  def variation_material_keys
    MATERIAL_GROUPS.to_h do |group, association|
      # Query the links afresh (+scope+): a loaded association would return stale cached records.
      keys = association(association).scope.pluck(:id).map(&:to_s)
      if group == 'reactants'
        sbmm_ids = association(:reactant_sbmm_samples).scope.pluck(:id)
        keys += sbmm_ids.map { |sbmm_id| ReactionVariationMaterialKeys.sbmm_key(sbmm_id) }
      end
      [group, keys]
    end
  end

  # @return [Hash{String => Array<String>}] see {RemovedMaterials#keys}
  def removed_variation_material_keys(own_keys = variation_material_keys)
    RemovedMaterials.new(self, own_keys).keys
  end

  # @return [Hash{String => Hash{String => String}}] see {RemovedMaterials#replacements}
  def replaced_variation_material_keys(own_keys = variation_material_keys)
    RemovedMaterials.new(self, own_keys).replacements
  end

  # Material keys of the variations that are not among the reaction's own materials.
  #
  # @param own_keys [Hash{String => Array<String>}] the reaction's {#variation_material_keys}, when known
  # @return [Array<String>] the stale keys, without duplicates
  def stale_variation_material_keys(own_keys = variation_material_keys)
    Array(variations).grep(Hash).flat_map do |variation|
      MATERIAL_GROUPS.keys.flat_map do |group|
        variation[group].is_a?(Hash) ? variation[group].keys.map(&:to_s) - own_keys[group] : []
      end
    end.uniq
  end

  # Returns the variations with every material key pointing at one of the reaction's own materials.
  #
  # Per group, the reaction's own keys are kept first. Every other key is then placed, if the own key it
  # stands for has no entry yet:
  # 1. through +key_map+;
  # 2. through the nearest origin reaction whose material it is, in the same group: on the own material
  #    of the same molecule (or macromolecule, for SBMM samples). See {KeyResolver} for how several
  #    materials of one molecule are told apart.
  # The rest is dropped: +:no_match+ when the reaction has no such material (it was removed),
  # +:occupied+ when that material has an entry already, +:ambiguous+ when it is unclear which of
  # several materials of the molecule the key stands for.
  #
  # @param key_map [Hash{String => Hash{String => String}}] group => client key => persisted key
  # @param origin_reactions [Array<Reaction, nil>] the reactions this one was copied from, already
  #   access-checked: the source of a copy, or the ancestors along +origin+, nearest first
  # @param on_drop [#call] called with (group, key, entry, reason) for each dropped key; logs a warning
  #   by default
  # @return [Array<Hash>] the reconciled variations (the receiver is not modified)
  def reconcile_variation_material_keys(key_map: {}, origin_reactions: [], on_drop: method(:log_dropped_variation_key))
    current = variations
    return current if current.blank?

    own_keys = variation_material_keys
    origins = origin_reactions.compact.reject { |origin| origin.id == id }
    resolver = KeyResolver.new(key_map: key_map, origins: origins, own_keys: own_keys)

    current.map do |variation|
      variation.is_a?(Hash) ? reconcile_variation(variation, own_keys, resolver, on_drop) : variation
    end
  end

  private

  def reconcile_variation(variation, own_keys, resolver, on_drop)
    MATERIAL_GROUPS.keys.reduce(variation.dup) do |updated, group|
      next updated unless updated[group].is_a?(Hash)

      updated.merge(group => reconcile_variation_group(updated[group], group, own_keys[group], resolver, on_drop))
    end
  end

  def reconcile_variation_group(entries, group, own_keys, resolver, on_drop)
    entries = entries.transform_keys(&:to_s)
    # Own keys first, so a mapped stale key can never push out the reaction's current entry.
    reconciled = entries.slice(*own_keys)
    resolver.placements(group, entries.keys - own_keys).each do |placement|
      entry = entries[placement.key]
      if placement.target && !reconciled.key?(placement.target)
        reconciled[placement.target] = entry
      else
        on_drop.call(group, placement.key, entry, placement.reason || :occupied)
      end
    end
    reconciled
  end

  def log_dropped_variation_key(group, key, entry, reason)
    Rails.logger.warn(
      "Reaction #{id}: dropped variations #{group} key #{key} [#{reason}] (#{entry.to_json.truncate(200)})",
    )
  end
end
