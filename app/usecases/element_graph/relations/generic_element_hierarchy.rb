# frozen_string_literal: true

module Usecases
  module ElementGraph
    module Relations
      # Generic element -> generic element: explicit links (+elements_elements+) and split copies
      # (derived from the +ancestry+ column, materialized_path2 like samples).
      class GenericElementHierarchy < Base
        LINK_RELATION = 'generic_child'
        SPLIT_RELATION = 'split'

        def call(frontier)
          ids = ids_for(frontier, 'element')
          return [] if ids.empty?

          edges = link_edges(ids) + split_edges(ids)
          edges.uniq(&:key)
        end

        private

        def link_edges(ids)
          links = Labimotion::ElementsElement
          rows = links.where(parent_id: ids).or(links.where(element_id: ids))
                      .where.not(parent_id: nil).where.not(element_id: nil)
                      .distinct.pluck(:parent_id, :element_id)
          build_edges(rows, LINK_RELATION)
        end

        def split_edges(ids)
          frontier_rows = Labimotion::Element.where(id: ids).pluck(:id, :ancestry)
          build_edges((parent_pairs(frontier_rows) + child_pairs(frontier_rows)).uniq, SPLIT_RELATION)
        end

        # @return [Array<Array(Integer, Integer)>] [parent_id, child_id] of the frontier elements' parents
        def parent_pairs(frontier_rows)
          frontier_rows.filter_map do |id, ancestry|
            parent_id = last_ancestor(ancestry)
            [parent_id, id] if parent_id
          end
        end

        # A child's ancestry is exactly its parent's ancestry followed by "<parent id>/"
        # (see Relations::SampleSplit), so one indexed equality lookup finds all children.
        #
        # @return [Array<Array(Integer, Integer)>] [parent_id, child_id] of the frontier elements' children
        def child_pairs(frontier_rows)
          child_paths = frontier_rows.map { |id, ancestry| "#{ancestry.presence || '/'}#{id}/" }
          Labimotion::Element.where(ancestry: child_paths).pluck(:id, :ancestry).filter_map do |id, ancestry|
            parent_id = last_ancestor(ancestry)
            [parent_id, id] if parent_id
          end
        end

        def last_ancestor(ancestry)
          last = ancestry.to_s.split('/').compact_blank.last
          last && Integer(last)
        end

        def build_edges(pairs, relation)
          pairs.map do |parent_id, child_id|
            Edge.new(source_type: 'element', source_id: parent_id, target_type: 'element', target_id: child_id,
                     relation: relation)
          end
        end
      end
    end
  end
end
