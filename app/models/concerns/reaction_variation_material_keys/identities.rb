# frozen_string_literal: true

module ReactionVariationMaterialKeys
  # What materials consist of, by variations key.
  module Identities
    # Materials without a structure share one placeholder molecule, which doesn't tell them apart.
    PLACEHOLDER_INCHIKEY = 'DUMMY'

    module_function

    # @param keys [Array<String>] variations keys
    # @return [Hash{String => Array(Symbol, Integer)}] key => +[:molecule, id]+, +[:placeholder, id]+ for a
    #   sample without a structure, or +[:sbmm, macromolecule id]+; keys without any of them are left out
    def load(keys)
      sbmm_keys, sample_keys = keys.uniq.partition { |key| key.start_with?(SBMM_KEY_PREFIX) }
      of_samples(sample_keys).merge(of_sbmm_samples(sbmm_keys))
    end

    def of_samples(keys)
      Sample.with_deleted.where(id: keys).joins(:molecule).pluck(:id, :molecule_id, 'molecules.inchikey')
            .to_h do |id, molecule_id, inchikey|
        [id.to_s, [inchikey == PLACEHOLDER_INCHIKEY ? :placeholder : :molecule, molecule_id]]
      end
    end

    def of_sbmm_samples(keys)
      ids = keys.map { |key| key.delete_prefix(SBMM_KEY_PREFIX) }
      rows = SequenceBasedMacromoleculeSample.with_deleted.where(id: ids)
                                             .where.not(sequence_based_macromolecule_id: nil)
                                             .pluck(:id, :sequence_based_macromolecule_id)
      rows.to_h { |id, macromolecule_id| [ReactionVariationMaterialKeys.sbmm_key(id), [:sbmm, macromolecule_id]] }
    end
  end
end
