# frozen_string_literal: true

module Usecases
  module ElementGraph
    module Relations
      # Sample -> wellplate, through the wells that hold the sample.
      class WellplateSample < Base
        RELATION = 'well'

        def call(frontier)
          sample_ids = ids_for(frontier, 'sample')
          wellplate_ids = ids_for(frontier, 'wellplate')
          return [] if sample_ids.empty? && wellplate_ids.empty?

          rows = Well.where(sample_id: sample_ids).or(Well.where(wellplate_id: wellplate_ids))
                     .where.not(sample_id: nil).distinct.pluck(:wellplate_id, :sample_id)
          rows.map do |wellplate_id, sample_id|
            Edge.new(source_type: 'sample', source_id: sample_id, target_type: 'wellplate',
                     target_id: wellplate_id, relation: RELATION)
          end
        end
      end
    end
  end
end
