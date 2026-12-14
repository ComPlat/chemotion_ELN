# frozen_string_literal: true

module Usecases
  module ElementGraph
    module Relations
      # Research plan -> sample / reaction, through short labels typed into the link columns of a
      # research plan table field (+{ 'type' => 'table', 'value' => { 'columns' => [{ 'field' => 'x',
      # 'linkType' => 'sample' }], 'rows' => [{ 'x' => 'S-1' }] } }+).
      #
      # Short labels are resolved exactly (like Samples::FindByShortLabel) and only among samples and
      # reactions the viewing user can read. A label with no or with several readable matches is skipped.
      class ResearchPlanTable < Base
        LINK_TYPES = %w[sample reaction].freeze
        # Body is expected to be an array of fields, rows an array of objects; anything else yields no cells.
        CELLS = <<~SQL.squish
          CROSS JOIN LATERAL jsonb_array_elements(
            CASE WHEN jsonb_typeof(research_plans.body) = 'array' THEN research_plans.body ELSE '[]'::jsonb END
          ) AS field
          CROSS JOIN LATERAL jsonb_array_elements(
            CASE WHEN jsonb_typeof(field -> 'value' -> 'rows') = 'array' THEN field -> 'value' -> 'rows'
            ELSE '[]'::jsonb END
          ) AS row_data
          CROSS JOIN LATERAL jsonb_each_text(
            CASE WHEN jsonb_typeof(row_data) = 'object' THEN row_data ELSE '{}'::jsonb END
          ) AS cell
        SQL

        def call(frontier)
          return [] if access.nil?

          plan_ids = ids_for(frontier, 'research_plan')
          ids_by_type = LINK_TYPES.index_with { |type| ids_for(frontier, type) }
          return [] if plan_ids.empty? && ids_by_type.values.all?(&:empty?)

          bodies = plan_bodies(plan_ids) + plans_by_labels(ids_by_type)
          links = bodies.uniq(&:first).flat_map { |plan_id, body| links_in(plan_id, body) }
          build_edges(links, plan_ids, ids_by_type)
        end

        private

        def plan_bodies(plan_ids)
          return [] if plan_ids.empty?

          ResearchPlan.where(id: plan_ids).pluck(:id, :body)
        end

        # Plans having a table cell equal to the short label of a frontier sample / reaction.
        def plans_by_labels(ids_by_type)
          labels = LINK_TYPES.flat_map { |type| labels_of(type, ids_by_type[type]) }.uniq
          return [] if labels.empty?

          ResearchPlan.joins(CELLS)
                      .where('field ->> ? = ?', 'type', 'table')
                      .where('btrim(cell.value) IN (?)', labels)
                      .distinct.pluck(Arel.sql('research_plans.id, research_plans.body'))
        end

        def labels_of(type, ids)
          return [] if ids.empty?

          element_class(type).where(id: ids).pluck(:short_label).compact
        end

        # @return [Array<Array>] [plan id, link type, short label]
        def links_in(plan_id, body)
          return [] unless body.is_a?(Array)

          body.flat_map { |field| table_links(plan_id, field) }
        end

        def table_links(plan_id, field)
          columns, rows = table_parts(field)
          link_columns(columns).flat_map do |column|
            key = column['field'] || column['colId']
            rows.filter_map { |row| label_of(row, key) }.map { |label| [plan_id, column['linkType'], label] }
          end
        end

        # @return [Array<Array>] columns and rows of a table field, both empty when malformed
        def table_parts(field)
          value = field['value'] if field.is_a?(Hash) && field['type'] == 'table'
          return [[], []] unless value.is_a?(Hash)

          [value['columns'], value['rows']].map { |part| part.is_a?(Array) ? part : [] }
        end

        def link_columns(columns)
          columns.select { |column| column.is_a?(Hash) && LINK_TYPES.include?(column['linkType']) }
        end

        def label_of(row, key)
          return unless row.is_a?(Hash) && key

          value = row[key]
          value.strip.presence if value.is_a?(String)
        end

        def build_edges(links, plan_ids, ids_by_type)
          resolved = LINK_TYPES.index_with { |type| resolve(type, links.select { |l| l[1] == type }.map(&:last)) }
          edges = links.filter_map do |plan_id, type, label|
            target_id = resolved[type][label]
            build_edge(plan_id, type, target_id) if target_id
          end
          edges.uniq(&:key).select { |edge| touches_frontier?(edge, plan_ids, ids_by_type) }
        end

        def touches_frontier?(edge, plan_ids, ids_by_type)
          plan_ids.include?(edge.source_id) || ids_by_type[edge.target_type].include?(edge.target_id)
        end

        def build_edge(plan_id, type, target_id)
          Edge.new(source_type: 'research_plan', source_id: plan_id, target_type: type, target_id: target_id,
                   relation: "research_plan_table_#{type}")
        end

        # @return [Hash{String => Integer}] short label => id, only labels with exactly one readable match
        def resolve(type, labels)
          labels = labels.uniq
          return {} if labels.empty? || access.accessible_collection_ids.empty?

          pairs = element_class(type).joins(:collections)
                                     .where(short_label: labels, collections: { id: access.accessible_collection_ids })
                                     .distinct.pluck(:id, :short_label)
          unique = pairs.group_by(&:last).select { |_label, group| group.size == 1 }
          unique.transform_values { |group| group.first.first }
        end

        def element_class(type)
          type == 'sample' ? Sample : Reaction
        end
      end
    end
  end
end
