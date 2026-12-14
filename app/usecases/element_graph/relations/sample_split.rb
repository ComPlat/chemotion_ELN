# frozen_string_literal: true

module Usecases
  module ElementGraph
    module Relations
      # Parent sample -> split (child) sample, derived from the +ancestry+ column.
      class SampleSplit < Base
        RELATION = 'split'

        def call(frontier)
          ids = ids_for(frontier, 'sample')
          return [] if ids.empty?

          frontier_rows = Sample.where(id: ids).pluck(:id, :ancestry)
          pairs = parent_pairs(frontier_rows) + child_pairs(frontier_rows)
          pairs.uniq.map do |parent_id, child_id|
            Edge.new(source_type: 'sample', source_id: parent_id, target_type: 'sample', target_id: child_id,
                     relation: RELATION)
          end
        end

        private

        # @return [Array<Array(Integer, Integer)>] [parent_id, child_id] of the frontier samples' parents
        def parent_pairs(frontier_rows)
          frontier_rows.filter_map do |id, ancestry|
            parent_id = last_ancestor(ancestry)
            [parent_id, id] if parent_id
          end
        end

        # A child's ancestry (materialized_path2) is exactly its parent's ancestry followed by "<parent id>/",
        # so the children of all frontier samples are found with one indexed equality lookup.
        #
        # @return [Array<Array(Integer, Integer)>] [parent_id, child_id] of the frontier samples' children
        def child_pairs(frontier_rows)
          child_paths = frontier_rows.map { |id, ancestry| "#{ancestry.presence || '/'}#{id}/" }
          Sample.where(ancestry: child_paths).pluck(:id, :ancestry).filter_map do |id, ancestry|
            parent_id = last_ancestor(ancestry)
            [parent_id, id] if parent_id
          end
        end

        def last_ancestor(ancestry)
          last = ancestry.to_s.split('/').compact_blank.last
          last && Integer(last)
        end
      end
    end
  end
end
