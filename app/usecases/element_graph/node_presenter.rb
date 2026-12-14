# frozen_string_literal: true

module Usecases
  module ElementGraph
    # Turns (type, ids) into the node hashes of the element graph response. One query per type for the
    # attributes (plus one for the generic element klasses); detail levels come from Access.
    class NodePresenter
      LITERATURE_TITLE_LIMIT = 80

      # type => attribute columns to load (id is always loaded). Other element types: id plus name if present.
      COLUMNS = {
        'sample' => %i[id name short_label sample_svg_file],
        'reaction' => %i[id name short_label reaction_svg_file],
        'wellplate' => %i[id name short_label],
        'research_plan' => %i[id name],
        'screen' => %i[id name],
        'element' => %i[id name short_label element_klass_id],
        'literature' => %i[id title doi url],
      }.freeze

      # Types whose label prefers short_label over name.
      SHORT_LABEL_TYPES = %w[sample reaction wellplate element].freeze

      SVG_DIRECTORIES = {
        'sample' => ['/images/samples', :sample_svg_file],
        'reaction' => ['/images/reactions', :reaction_svg_file],
      }.freeze

      # @param access [Usecases::ElementGraph::Access]
      def initialize(access)
        @access = access
      end

      # @param type [String] node type
      # @param ids [Array<Integer>]
      # @param depth_by_key [Hash{String => Integer}] node id ("type:id") => BFS depth
      # @return [Array<Hash>] node hashes, in the order of +ids+; elements the user cannot read are left out
      def present(type, ids, depth_by_key)
        ids = Array(ids).uniq
        return [] if ids.empty?

        rows = load_rows(type, ids)
        return present_literature(ids, rows, depth_by_key) if type == 'literature'

        levels = @access.detail_levels(type, ids)
        klass_attrs = type == 'element' ? klass_attributes(rows) : {}
        ids.filter_map do |id|
          next unless levels.key?(id) && rows.key?(id)

          base_node(type, id, depth_by_key)
            .merge(klass_attrs.fetch(rows[id][:element_klass_id], {}))
            .merge(visible_attributes(type, rows[id], levels[id]))
        end
      end

      private

      def load_rows(type, ids)
        columns = COLUMNS[type]
        klass = type == 'literature' ? Literature : Access::ELEMENT_CLASS.fetch(type)
        columns ||= klass.column_names.include?('name') ? %i[id name] : %i[id]
        klass.where(id: ids).pluck(*columns).to_h do |values|
          row = columns.zip(Array(values)).to_h
          [row[:id], row]
        end
      end

      def klass_attributes(rows)
        klass_ids = rows.values.filter_map { |row| row[:element_klass_id] }.uniq
        klasses = Labimotion::ElementKlass.where(id: klass_ids).pluck(:id, :name, :label, :icon_name)
        klasses.to_h do |id, name, label, icon|
          [id, { klass_name: name, klass_label: label, icon_name: icon }]
        end
      end

      def visible_attributes(type, row, level)
        level >= Collection::OWNER_LEVEL ? full_attributes(type, row) : restricted_attributes(type)
      end

      def base_node(type, id, depth_by_key)
        key = "#{type}:#{id}"
        { id: key, type: type, element_id: id, depth: depth_by_key[key] }
      end

      def full_attributes(type, row)
        {
          label: label_for(type, row),
          name: row[:name],
          short_label: row[:short_label],
          svg_path: svg_path_for(type, row),
          restricted: false,
        }
      end

      def restricted_attributes(type)
        {
          label: "#{type.humanize} (restricted)",
          name: nil,
          short_label: nil,
          svg_path: nil,
          restricted: true,
        }
      end

      def label_for(type, row)
        return row[:short_label].presence || row[:name] if SHORT_LABEL_TYPES.include?(type)

        row[:name]
      end

      def svg_path_for(type, row)
        directory, column = SVG_DIRECTORIES[type]
        return nil if directory.nil? || row[column].blank?

        "#{directory}/#{row[column]}"
      end

      def present_literature(ids, rows, depth_by_key)
        ids.filter_map { |id| rows[id] }.map do |row|
          base_node('literature', row[:id], depth_by_key).merge(
            label: row[:title].to_s.truncate(LITERATURE_TITLE_LIMIT, omission: '…'),
            doi: row[:doi],
            url: row[:url],
            restricted: false,
          )
        end
      end
    end
  end
end
