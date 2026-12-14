# frozen_string_literal: true

module Usecases
  module ElementGraph
    module Relations
      # Links between research plans, screens and wellplates stored in join tables.
      class PlanScreenWellplate < Base
        # model, source column, target column, relation
        LINKS = [
          [ResearchPlansWellplate, 'research_plan', 'wellplate', 'research_plan_wellplate'],
          [ScreensWellplate, 'screen', 'wellplate', 'screen_wellplate'],
          [ResearchPlansScreen, 'research_plan', 'screen', 'research_plan_screen'],
        ].freeze

        def call(frontier)
          LINKS.flat_map { |model, source, target, relation| lookup(frontier, model, source, target, relation) }
               .uniq(&:key)
        end

        private

        def lookup(frontier, model, source, target, relation)
          source_ids = ids_for(frontier, source)
          target_ids = ids_for(frontier, target)
          return [] if source_ids.empty? && target_ids.empty?

          model.where("#{source}_id" => source_ids).or(model.where("#{target}_id" => target_ids))
               .distinct.pluck("#{source}_id", "#{target}_id").map do |source_id, target_id|
            Edge.new(source_type: source, source_id: source_id, target_type: target, target_id: target_id,
                     relation: relation)
          end
        end
      end
    end
  end
end
