# frozen_string_literal: true

module Usecases
  module ElementGraph
    module Relations
      # Generic element -> sample and generic element -> wellplate (labimotion link tables).
      class GenericElementLink < Base
        def call(frontier)
          element_ids = ids_for(frontier, 'element')
          sample_ids = ids_for(frontier, 'sample')
          wellplate_ids = ids_for(frontier, 'wellplate')
          return [] if element_ids.empty? && sample_ids.empty? && wellplate_ids.empty?

          edges = sample_edges(element_ids, sample_ids) + wellplate_edges(element_ids, wellplate_ids)
          edges.uniq(&:key)
        end

        private

        def sample_edges(element_ids, sample_ids)
          return [] if element_ids.empty? && sample_ids.empty?

          rows = Labimotion::ElementsSample.where(element_id: element_ids)
                                           .or(Labimotion::ElementsSample.where(sample_id: sample_ids))
                                           .where.not(element_id: nil).where.not(sample_id: nil)
                                           .distinct.pluck(:element_id, :sample_id)
          build_edges(rows, 'sample', 'generic_sample')
        end

        def wellplate_edges(element_ids, wellplate_ids)
          return [] if element_ids.empty? && wellplate_ids.empty?

          rows = Labimotion::ElementsWellplate.where(element_id: element_ids)
                                              .or(Labimotion::ElementsWellplate.where(wellplate_id: wellplate_ids))
                                              .distinct.pluck(:element_id, :wellplate_id)
          build_edges(rows, 'wellplate', 'generic_wellplate')
        end

        def build_edges(rows, target_type, relation)
          rows.map do |element_id, target_id|
            Edge.new(source_type: 'element', source_id: element_id, target_type: target_type,
                     target_id: target_id, relation: relation)
          end
        end
      end
    end
  end
end
