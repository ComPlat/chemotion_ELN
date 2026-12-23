# frozen_string_literal: true

module ReactionVariationMaterialKeys
  # The materials a reaction no longer has, from its soft-deleted links.
  class RemovedMaterials
    # A save links the new materials shortly before it removes the ones they replace.
    REPLACEMENT_WINDOW = 1.minute

    Link = Struct.new(:key, :linked_at, :removed_at)

    # @param reaction [Reaction]
    # @param own_keys [Hash{String => Array<String>}] the reaction's variations keys, per group
    def initialize(reaction, own_keys)
      @reaction = reaction
      @own_keys = own_keys
    end

    # Variations keys of the removed materials. A deleted reaction has no materials left, so all of them
    # are listed.
    #
    # @return [Hash{String => Array<String>}]
    def keys
      MATERIAL_GROUPS.keys.index_with { |group| links(group).map(&:key).uniq - @own_keys[group] }
    end

    # Removed materials that were added again: the group holds exactly one material of the same molecule
    # (or macromolecule), linked with or after the removal. A material that was there beside the removed
    # one is not its replacement.
    #
    # @return [Hash{String => Hash{String => String}}] group => removed key => own key
    def replacements
      MATERIAL_GROUPS.keys.index_with { |group| group_replacements(group) }
    end

    private

    def group_replacements(group)
      own, removed = links(group).partition { |link| @own_keys[group].include?(link.key) }
      return {} if removed.empty?

      own_by_identity = by_identity(own)
      by_identity(removed).each_with_object({}) do |(identity, links), replaced|
        candidates = own_by_identity.fetch(identity, [])
        next unless candidates.one?

        links.each { |link| replaced[link.key] = candidates.first.key if replaces?(candidates.first, link) }
      end
    end

    # Links whose material has no structure or macromolecule are left out: nothing tells them apart.
    def by_identity(links)
      identities = Identities.load(links.map(&:key)).reject { |_, identity| identity.first == :placeholder }
      links.select { |link| identities.key?(link.key) }.group_by { |link| identities[link.key] }
    end

    def replaces?(link, removed)
      return false unless link.linked_at && removed.removed_at

      link.linked_at >= removed.removed_at - REPLACEMENT_WINDOW
    end

    def links(group)
      link_class = Reaction.reflect_on_association(MATERIAL_GROUPS[group]).through_reflection.klass
      links = links_of(link_class, :sample_id, &:to_s)
      return links unless group == 'reactants'

      links + links_of(ReactionsReactantSbmmSample, :sequence_based_macromolecule_sample_id) do |id|
        ReactionVariationMaterialKeys.sbmm_key(id)
      end
    end

    def links_of(link_class, material_column)
      link_class.with_deleted.where(reaction_id: @reaction.id).order(:id)
                .pluck(material_column, :created_at, :deleted_at)
                .map { |id, linked_at, removed_at| Link.new(yield(id), linked_at, removed_at) }
    end
  end
end
