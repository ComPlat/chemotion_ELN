# frozen_string_literal: true

module Usecases
  module ElementGraph
    module Relations
      # Research plan -> sample / reaction, through link fields in the research plan body
      # (+{ 'type' => 'sample', 'value' => { 'sample_id' => 1 } }+).
      class ResearchPlanLink < Base
        SAMPLE_ID = "(element -> 'value' ->> 'sample_id')"
        REACTION_ID = "(element -> 'value' ->> 'reaction_id')"
        # Body is expected to be a JSON array of fields; anything else yields no rows instead of an error.
        ELEMENTS = <<~SQL.squish
          CROSS JOIN LATERAL jsonb_array_elements(
            CASE WHEN jsonb_typeof(research_plans.body) = 'array' THEN research_plans.body ELSE '[]'::jsonb END
          ) AS element
        SQL
        INTEGER = '^[0-9]{1,9}$'

        def call(frontier)
          plan_ids = ids_for(frontier, 'research_plan')
          sample_ids = ids_for(frontier, 'sample')
          reaction_ids = ids_for(frontier, 'reaction')
          return [] if plan_ids.empty? && sample_ids.empty? && reaction_ids.empty?

          rows = ResearchPlan.joins(ELEMENTS).where(
            "research_plans.id IN (:plans) OR #{sample_int} IN (:samples) OR #{reaction_int} IN (:reactions)",
            plans: plan_ids, samples: sample_ids, reactions: reaction_ids,
          ).distinct.pluck(Arel.sql("research_plans.id, #{sample_int}, #{reaction_int}"))
          rows.flat_map { |plan_id, sample_id, reaction_id| build_edges(plan_id, sample_id, reaction_id) }.uniq(&:key)
        end

        private

        def sample_int
          "(CASE WHEN #{SAMPLE_ID} ~ '#{INTEGER}' THEN #{SAMPLE_ID}::INT END)"
        end

        def reaction_int
          "(CASE WHEN #{REACTION_ID} ~ '#{INTEGER}' THEN #{REACTION_ID}::INT END)"
        end

        def build_edges(plan_id, sample_id, reaction_id)
          [['sample', sample_id, 'research_plan_sample'], ['reaction', reaction_id, 'research_plan_reaction']]
            .select { |_type, id, _relation| id }
            .map do |type, id, relation|
              Edge.new(source_type: 'research_plan', source_id: plan_id, target_type: type, target_id: id,
                       relation: relation)
            end
        end
      end
    end
  end
end
