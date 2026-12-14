# frozen_string_literal: true

module Usecases
  module ElementGraph
    module Relations
      # Sample <-> reaction links stored in +reactions_samples+.
      class ReactionSample < Base
        RELATIONS = {
          'ReactionsStartingMaterialSample' => 'starting_material',
          'ReactionsReactantSample' => 'reactant',
          'ReactionsSolventSample' => 'solvent',
          'ReactionsPurificationSolventSample' => 'purification_solvent',
          'ReactionsProductSample' => 'product',
        }.freeze

        def call(frontier)
          sample_ids = ids_for(frontier, 'sample')
          reaction_ids = ids_for(frontier, 'reaction')
          return [] if sample_ids.empty? && reaction_ids.empty?

          rows = ReactionsSample.where(sample_id: sample_ids).or(ReactionsSample.where(reaction_id: reaction_ids))
                                .pluck(:reaction_id, :sample_id, :type)
          rows.filter_map { |reaction_id, sample_id, type| build_edge(reaction_id, sample_id, type) }.uniq(&:key)
        end

        private

        def build_edge(reaction_id, sample_id, type)
          relation = RELATIONS[type]
          return if relation.nil? || reaction_id.nil? || sample_id.nil?

          sample = ['sample', sample_id]
          reaction = ['reaction', reaction_id]
          source, target = relation == 'product' ? [reaction, sample] : [sample, reaction]
          Edge.new(source_type: source[0], source_id: source[1], target_type: target[0], target_id: target[1],
                   relation: relation)
        end
      end
    end
  end
end
