# frozen_string_literal: true

module Usecases
  module ElementGraph
    module Relations
      # Element -> literature, through +literals+.
      #
      # Cell lines are special: literals hang on the +CelllineMaterial+ (shared by all cell line samples of that
      # material), not on the +CelllineSample+ that is the graph node. Generic elements have no literature support
      # in the app or the labimotion gem; +Labimotion::Element+ is mapped anyway so literals would show up.
      class Reference < Base
        RELATION = 'reference'
        TYPES = {
          'sample' => 'Sample',
          'reaction' => 'Reaction',
          'research_plan' => 'ResearchPlan',
          'wellplate' => 'Wellplate',
          'screen' => 'Screen',
          'device_description' => 'DeviceDescription',
          'vessel' => 'Vessel',
          'sequence_based_macromolecule_sample' => 'SequenceBasedMacromoleculeSample',
          'element' => 'Labimotion::Element',
        }.freeze
        MATERIAL = 'CelllineMaterial'

        def call(frontier)
          literature_ids = ids_for(frontier, 'literature')
          elements = element_ids(frontier)
          return [] if literature_ids.empty? && elements.empty?

          build_edges(literal_rows(literature_ids, elements)).uniq(&:key)
        end

        private

        # @return [Hash{String => Array<Integer>}] literals.element_type => element ids
        def element_ids(frontier)
          elements = TYPES.to_h { |type, klass| [klass, ids_for(frontier, type)] }.reject { |_k, ids| ids.empty? }
          cell_line_ids = ids_for(frontier, 'cell_line')
          return elements if cell_line_ids.empty?

          material_ids = CelllineSample.where(id: cell_line_ids).distinct.pluck(:cellline_material_id).compact
          material_ids.empty? ? elements : elements.merge(MATERIAL => material_ids)
        end

        def literal_rows(literature_ids, elements)
          scope = Literal.joins(:literature).where(literature_id: literature_ids)
          elements.each do |klass, ids|
            scope = scope.or(Literal.joins(:literature).where(element_type: klass, element_id: ids))
          end
          scope.distinct.pluck(:element_type, :element_id, :literature_id)
        end

        def build_edges(rows)
          types = TYPES.invert
          material_rows, element_rows = rows.partition { |type, _id, _lit| type == MATERIAL }
          edges = element_rows.filter_map do |klass, id, literature_id|
            type = types[klass]
            edge(type, id, literature_id) if type && id
          end
          edges + material_edges(material_rows)
        end

        def material_edges(material_rows)
          return [] if material_rows.empty?

          material_ids = material_rows.filter_map { |_type, id, _literature_id| id }.uniq
          cell_lines = CelllineSample.where(cellline_material_id: material_ids).pluck(:cellline_material_id, :id)
                                     .group_by(&:first)
          material_rows.flat_map do |_type, material_id, literature_id|
            Array(cell_lines[material_id]).map { |_m, cell_line_id| edge('cell_line', cell_line_id, literature_id) }
          end
        end

        def edge(type, id, literature_id)
          Edge.new(source_type: type, source_id: id, target_type: 'literature', target_id: literature_id,
                   relation: RELATION)
        end
      end
    end
  end
end
