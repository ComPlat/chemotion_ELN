# frozen_string_literal: true

# rubocop:disable Metrics/ClassLength

module Usecases
  module Search
    class ConditionsForAdvancedSearch
      class InvalidFilterError < StandardError; end

      IDENTIFIER = /\A[a-z_][a-z0-9_]*\z/i.freeze
      LINKS = %w[AND OR].freeze
      MATCHES = ['=', 'LIKE', 'ILIKE', 'NOT LIKE', 'NOT ILIKE', '>', '<', '>=', '<=', '@>', '<@'].freeze
      # Field tables searched through the element table they belong to (see the search modal field data).
      FIELD_TABLE_OWNERS = {
        'chemicals' => %w[samples],
        'measurements' => %w[samples],
        'molecules' => %w[samples],
        'molecule_names' => %w[samples],
        'device_descriptions' => %w[device_descriptions],
        'sequence_based_macromolecules' => %w[sequence_based_macromolecule_samples],
        'protein_sequence_modifications' => %w[sequence_based_macromolecule_samples],
        'post_translational_modifications' => %w[sequence_based_macromolecule_samples],
        'cellline_materials' => %w[cell_lines],
        'cellline_samples' => %w[cell_lines],
      }.freeze
      # Field tables available for every element table (analyses, generic segments, references).
      SHARED_FIELD_TABLES = %w[containers datasets segments literals literatures].freeze
      FLOAT_FIELDS = %w[
        boiling_point melting_point density molarity_value target_amount_value purity
        temperature duration molecular_mass amount passage optimal_growth_temp
      ].freeze
      # Pseudo column of the "Search all" field, whose 'fields' are searched at once.
      SEARCH_ALL_COLUMN = 'search_all'
      # Fields that are compared as numbers with a unit and can not be matched with free text.
      SEARCH_ALL_EXCLUDED_COLUMNS = (FLOAT_FIELDS + %w[sequence_length solvent search_all]).freeze
      SEARCH_ALL_FIELD_KEYS = %w[column opt opt_type table type].freeze
      NEGATED_MATCHES = { 'NOT ILIKE' => 'ILIKE', 'NOT LIKE' => 'LIKE' }.freeze

      attr_reader :params, :detail_levels

      def initialize(detail_levels: {}, params: {}, user: nil)
        @params = params
        @detail_levels = detail_levels
        @user = user

        @table = ''
        @field_table = ''
        @binds = {}
        @match = ''
        @conditions = {
          joins: [], field: '', condition_table: '', first_condition: '',
          additional_condition: '', words: '', model_name: '', query: '', error: ''
        }
        @table_or_tab_types = {
          generics: false, chemicals: false, analyses: false, measurements: false, literatures: false,
          sequence_based_macromolecules: false, protein_sequence_modifications: false,
          post_translational_modifications: false, device_descriptions: false
        }
      end

      def filter!
        isolate_rows = isolate_search_rows?
        @params.each_with_index do |filter, i|
          next add_search_all_conditions(filter, i) if search_all?(filter)

          @conditions[:error] = "Your search for #{filter['field']['column']} is not allowed"
          next unless table_or_detail_level_is_not_allowed?(filter)

          @conditions[:error] = ''
          condition = isolate_rows ? filter_subquery(filter, i) : filter_conditions(filter, i)
          add_to_query(filter, condition)
        rescue InvalidFilterError
          return invalid_filter!(filter)
        end
        @conditions[:query] = ActiveRecord::Base.sanitize_sql_array([@conditions[:query], @binds]) if @binds.present?
        @conditions
      end

      private

      def filter_conditions(filter, number)
        basic_conditions_by_filter(filter)
        table_or_tab_types
        validate_column_identifier
        special_and_generic_conditions_by_filter(filter, number)
        conditions
      end

      def add_to_query(filter, conditions_for_query)
        return if conditions_for_query.blank?

        link = LINKS.include?(filter['link']) ? filter['link'] : ''
        @conditions[:query] = "#{@conditions[:query]} #{link} (#{conditions_for_query}) "
      end

      def search_all?(filter)
        filter.dig('field', 'column') == SEARCH_ALL_COLUMN
      end

      def isolate_search_rows?
        @params.any? { |row| search_all?(row) } && @params.any? { |row| row['link'] == 'OR' }
      end

      # "Search all" matches an element if any of its fields matches the value, or, for a negated
      # match (NOT LIKE), if none of them does. Fields not allowed by the detail levels are skipped.
      def add_search_all_conditions(filter, number)
        subqueries = search_all_filters(filter).filter_map do |sub_filter|
          next unless table_or_detail_level_is_not_allowed?(sub_filter)

          filter_subquery(sub_filter, number)
        end
        @conditions[:error] = subqueries.empty? ? "Your search for #{SEARCH_ALL_COLUMN} is not allowed" : ''
        return if subqueries.empty?

        add_to_query(filter, search_all_condition(filter, subqueries))
      end

      def search_all_condition(filter, subqueries)
        query = subqueries.join(' OR ')
        query = "NOT (#{query})" if NEGATED_MATCHES.key?(filter['match'])
        # The class scopes the whole row, including when the field matches are negated.
        return query unless filter['table'] == 'elements' && filter['element_id'] != 0

        "elements.element_klass_id = #{bind(filter['element_id'].to_i)} AND (#{query})"
      end

      def search_all_filters(filter)
        match = NEGATED_MATCHES.fetch(filter['match'], filter['match'])
        Array(filter.dig('field', 'fields')).filter_map do |field|
          next unless field.respond_to?(:to_h)

          field = field.to_h.stringify_keys.slice(*SEARCH_ALL_FIELD_KEYS)
          next if field['column'].blank? || SEARCH_ALL_EXCLUDED_COLUMNS.include?(field['column'])

          {
            'link' => '', 'match' => match, 'table' => filter['table'], 'element_id' => 0,
            'search_all' => true,
            'field' => field, 'value' => filter['value'].to_s, 'unit' => '', 'smiles' => '',
            'sub_values' => [], 'available_options' => []
          }
        end
      end

      # Every field is matched in its own subquery, so that the (inner) joins one field needs
      # do not drop the elements that only match another field.
      def filter_subquery(sub_filter, number)
        joins = @conditions[:joins]
        @conditions[:joins] = []
        condition = filter_conditions(sub_filter, number)
        return if condition.blank?

        table = @conditions[:model_name].table_name
        "#{table}.id IN (SELECT #{table}.id FROM #{table} #{@conditions[:joins].join(' ')} WHERE #{condition})"
      ensure
        @conditions[:joins] = joins
      end

      # Discard everything built so far so that no partial or unsafe SQL is used.
      def invalid_filter!(filter)
        @conditions.merge!(
          joins: [], query: 'FALSE',
          error: "Your search for #{filter.dig('field', 'column')} is not allowed"
        )
      end

      # Quote a user supplied value to be used as SQL string literal in a join.
      def quote(value)
        ActiveRecord::Base.connection.quote(value.to_s)
      end

      # Register a user supplied value of a where condition and return its named placeholder.
      # The placeholders are only replaced once, when the whole query is built (see #filter!).
      def bind(value)
        key = :"v#{@binds.size}"
        @binds[key] = value.is_a?(Numeric) ? value : value.to_s
        ":#{key}"
      end

      # Only allow plain SQL identifiers (table and column names) to be interpolated.
      def identifier(name)
        raise InvalidFilterError, "invalid identifier: #{name}" unless name.to_s.match?(IDENTIFIER)

        name.to_s
      end

      # Build an SQL alias from user supplied parts (e.g. generic layer keys).
      def alias_name(*parts)
        parts.join('_').gsub(/[^a-z0-9_]/i, '_')
      end

      # Columns of generic segments/elements, datasets, chemicals and containers are only used as quoted json keys.
      def validate_column_identifier
        return if @table_or_tab_types.values_at(:generics, :chemicals, :analyses).any?

        identifier(@conditions[:field]) if @conditions[:field].present?
      end

      def basic_conditions_by_filter(filter)
        @table = identifier(filter['table'])
        @field_table = identifier(filter['field']['table'])
        @conditions[:model_name] = model_name(@table)
        @match = match_operator(filter)
        @conditions[:condition_table] = "#{@table}."
        @conditions[:first_condition] = ''
        @conditions[:additional_condition] = ''
        @conditions[:field] = filter['field']['column']
        @conditions[:words] = sanitize_words(filter)

        return unless @table == 'elements' && filter['element_id'] != 0

        @conditions[:additional_condition] = "AND element_klass_id = #{filter['element_id'].to_i}"
      end

      def match_operator(filter)
        match = filter['value'] == 'true' ? '=' : filter['match']
        raise InvalidFilterError, "invalid match: #{match}" unless MATCHES.include?(match)

        match
      end

      def model_name(table)
        case table
        when 'elements'
          Labimotion::Element
        when 'cell_lines'
          CelllineSample
        else
          table.singularize.camelize.constantize
        end
      rescue NameError
        raise InvalidFilterError, "invalid table: #{table}"
      end

      # rubocop:disable Metrics/CyclomaticComplexity, Metrics/PerceivedComplexity, Metrics/AbcSize
      def special_and_generic_conditions_by_filter(filter, number)
        if @table_or_tab_types[:generics]
          generic_field_options(filter, number)
        elsif @table_or_tab_types[:chemicals]
          chemicals_tab_options(filter)
        elsif @table_or_tab_types[:analyses]
          analyses_tab_options(filter, number)
        elsif @table_or_tab_types[:measurements]
          measurements_tab_options(filter)
        elsif @table_or_tab_types[:literatures]
          literatures_tab_options(filter)
        elsif @table_or_tab_types[:sequence_based_macromolecule_samples]
          join_for_sequence_based_macromolecule
        elsif @table_or_tab_types[:sequence_based_macromolecules]
          sequence_based_macromolecule_field_options(filter)
        elsif @table_or_tab_types[:protein_sequence_modifications]
          protein_sequence_modification_field_options(filter)
        elsif @table_or_tab_types[:post_translational_modifications]
          post_translational_modification_field_options(filter)
        elsif @table_or_tab_types[:device_descriptions]
          device_description_field_options(filter)
        elsif @table_or_tab_types[:cellline_materials] || @table_or_tab_types[:cellline_samples]
          cell_line_field_options(filter)
        else
          special_non_generic_field_options(filter)
        end
      end
      # rubocop:enable Metrics/CyclomaticComplexity, Metrics/PerceivedComplexity, Metrics/AbcSize

      # rubocop:disable Metrics/CyclomaticComplexity, Metrics/AbcSize, Metrics/PerceivedComplexity
      def table_or_tab_types
        @table_or_tab_types[:generics] = (@field_table.present? && @field_table == 'segments') ||
                                         (@table == 'elements' && %w[name short_label].exclude?(@conditions[:field]))
        @table_or_tab_types[:chemicals] = @field_table.present? && @field_table == 'chemicals'
        @table_or_tab_types[:analyses] = @field_table.present? && %w[containers datasets].include?(@field_table)
        @table_or_tab_types[:measurements] = @field_table.present? && @field_table == 'measurements'
        @table_or_tab_types[:literatures] = @table.present? && @table == 'literatures'
        @table_or_tab_types[:sequence_based_macromolecule_samples] =
          @field_table.present? && @field_table == 'sequence_based_macromolecule_samples'
        @table_or_tab_types[:sequence_based_macromolecules] =
          @field_table.present? && @field_table == 'sequence_based_macromolecules'
        @table_or_tab_types[:protein_sequence_modifications] =
          @field_table.present? && @field_table == 'protein_sequence_modifications'
        @table_or_tab_types[:post_translational_modifications] =
          @field_table.present? && @field_table == 'post_translational_modifications'
        @table_or_tab_types[:device_descriptions] = @field_table.present? && @field_table == 'device_descriptions'
        @table_or_tab_types[:cellline_materials] =
          @field_table.present? && @field_table == 'cellline_materials'
        @table_or_tab_types[:cellline_samples] =
          @field_table.present? && @field_table == 'cellline_samples'
      end
      # rubocop:enable Metrics/CyclomaticComplexity, Metrics/AbcSize, Metrics/PerceivedComplexity

      def conditions
        @conditions[:words] = [@conditions[:words].join("\n")] if @conditions[:words].size > 1 && @match == '='

        if @conditions[:field].blank?
          condition = "#{@conditions[:first_condition]}#{@conditions[:additional_condition]}"
          return @conditions[:words].collect { condition }.join(' OR ') if condition.present?

          return
        end

        @conditions[:words].map do |word|
          "#{@conditions[:first_condition]}#{@conditions[:condition_table]}#{@conditions[:field]} #{@match} " \
            "#{bind(word)} #{@conditions[:additional_condition]}"
        end.join(' OR ')
      end

      def table_or_detail_level_is_not_allowed?(filter)
        filter['field']['table'] = filter['field']['table'] || filter['table']
        filter['field']['column'] = filter['field']['column'] || filter['field']['field']
        adv_field = filter['field'].to_h.merge(@detail_levels).symbolize_keys
        whitelisted_table?(**adv_field) && field_table_of_table?(filter) &&
          filter_with_detail_level?(**adv_field, table: filter['table'], field_table: filter['field']['table'])
      end

      # The field table must be the searched table, or one that is searched through it.
      def field_table_of_table?(filter)
        field_table = filter['field']['table']
        return true if field_table == filter['table'] || SHARED_FIELD_TABLES.include?(field_table)

        FIELD_TABLE_OWNERS.fetch(field_table, []).include?(filter['table'])
      end

      def whitelisted_table?(table:, column:, **_)
        return column == 'name' if table == 'molecule_names'

        tables = %w[
          elements segments chemicals containers measurements molecules literals literatures datasets
          sequence_based_macromolecules protein_sequence_modifications post_translational_modifications
          device_descriptions cellline_materials cellline_samples
        ]
        return true if tables.include?(table)

        API::WL_TABLES.key?(table) && API::WL_TABLES[table].include?(column)
      end

      # Whether the collection's detail levels allow filtering +table+ on +field_table+.+column+.
      def filter_with_detail_level?(table:, field_table:, column:, **levels)
        case table
        when 'samples' then sample_field_allowed?(field_table, column, levels.fetch(:sample_detail_level))
        when 'reactions' then levels.fetch(:reaction_detail_level) > -1
        else true
        end
      end

      # Chemical data needs full sample detail, as the chemicals API requires.
      def sample_field_allowed?(field_table, column, detail_level)
        return detail_level >= Collection::OWNER_LEVEL if field_table == 'chemicals'

        detail_level.positive? || (field_table == 'samples' && column == 'external_label')
      end

      def duration_interval_by_unit(unit)
        case unit
        when 'Minute(s)' then 60
        when 'Second(s)' then 1
        when 'Week(s)' then 604_800
        when 'Day(s)' then 86_400
        else
          3600
        end
      end

      def sanitize_float_fields?(filter)
        FLOAT_FIELDS.include?(filter['field']['column']) && filter['field']['table'] != 'segments'
      end

      def sanitize_words(filter)
        return [filter['value']] if filter['value'] == 'true'
        return [filter['smiles']] if filter['field']['column'] == 'solvent'
        return [filter['value'].to_f] if sanitize_float_fields?(filter)

        no_sanitizing_matches = ['=', '>=', '<=', '>', '<', '@>']
        sanitize = no_sanitizing_matches.exclude?(filter['match'])
        words = filter['value'].split(/(\r)?\n/).map!(&:strip)
        words = words.map { |e| "%#{ActiveRecord::Base.send(:sanitize_sql_like, e)}%" } if sanitize
        words
      end

      def valid_temperature(prop, number)
        regex_number = "'^-{0,1}\\d+(\\.\\d+){0,1}\\Z'"
        "(#{prop} ->> '#{number}' ~ #{regex_number})"
      end

      def temperature_field_specials(prop, number, unit)
        @conditions[:words][0] = @conditions[:words][0].to_f.to_s
        @conditions[:field] = "(#{prop} ->> '#{number}')::FLOAT"
        @conditions[:first_condition] +=
          " (#{prop} ->> '#{unit}')::TEXT != '' AND #{valid_temperature(prop, number)} AND "
      end

      def private_notes_join
        ActiveRecord::Base.sanitize_sql_array(
          ["INNER JOIN private_notes ON private_notes.noteable_type = :noteable_type
            AND private_notes.noteable_id = #{@table}.id
            AND private_notes.created_by = :user_id",
           { noteable_type: @conditions[:model_name].to_s, user_id: @user&.id }],
        )
      end

      # rubocop:disable Metrics/AbcSize, Metrics/CyclomaticComplexity, Metrics/MethodLength, Metrics/PerceivedComplexity

      def special_non_generic_field_options(filter)
        if @field_table == 'molecule_names'
          molecule_name_join =
            'LEFT JOIN molecule_names ON molecule_names.id = samples.molecule_name_id ' \
            'AND molecule_names.deleted_at IS NULL'
          @conditions[:joins] << molecule_name_join if @conditions[:joins].exclude?(molecule_name_join)
          @conditions[:condition_table] = 'molecule_names.'
          return
        end

        case filter['field']['column']
        when 'body'
          key = identifier(filter['field']['opt'])
          prop = "element_#{key}"
          element_join = "CROSS JOIN jsonb_array_elements(body) AS #{prop}"
          if @conditions[:joins].exclude?(element_join)
            @conditions[:joins] << element_join
            @conditions[:joins] << "CROSS JOIN jsonb_array_elements(#{prop} -> 'value' -> #{quote(key)}) AS #{key}"
          end
          if filter['field']['opt'] == 'rows'
            @conditions[:field] = 'rows::TEXT'
            @conditions[:additional_condition] = "AND (#{prop} ->> 'type')::TEXT = 'table'"
          else
            @conditions[:field] = "(regexp_replace(#{key} ->> 'insert', '\r|\n', '', 'g'))::TEXT"
          end
          @conditions[:condition_table] = ''
        when 'content'
          @conditions[:joins] << private_notes_join
          @conditions[:condition_table] = 'private_notes.'
        when 'temperature'
          # is_data_valid = valid_temperature("#{@table}.temperature", 'userText')
          field = filter['field']['column']
          temperature_field_specials("#{@table}.temperature", 'userText', 'valueUnit')
          unit_and_available_options_conditions(filter, "#{@table}.temperature", field, 'userText', 'valueUnit')
          @conditions[:condition_table] = ''
        when 'duration'
          time_divisor = duration_interval_by_unit(filter['unit'])
          is_data_valid = "#{@table}.duration similar to ('\\d+%')"
          time_from_duration_column = "EXTRACT(epoch FROM #{@table}.duration::interval)/#{time_divisor}::INT"

          @conditions[:field] =
            "CASE WHEN #{is_data_valid} THEN #{time_from_duration_column} ELSE 0 END"

          @conditions[:condition_table] = ''
        when 'target_amount_value'
          @conditions[:additional_condition] = "AND #{@table}.target_amount_unit = #{bind(filter['unit'])}"
        when 'readout_titles'
          @conditions[:joins] << 'CROSS JOIN jsonb_array_elements(readout_titles) AS titles'
          @conditions[:field] = "REPLACE(titles::TEXT, '\"', '')"
          @conditions[:condition_table] = ''
        when 'purification', 'dangerous_products'
          @conditions[:field] = "(#{@table}.#{filter['field']['column']})::TEXT"
          @conditions[:condition_table] = ''
        when 'iupac_name'
          @conditions[:field] = "#{@field_table}.#{identifier(filter['field']['column'])}"
          @conditions[:additional_condition] =
            "OR #{@field_table}.sum_formular ILIKE #{bind(@conditions[:words][0])}"
          @conditions[:condition_table] = ''
        when 'xref'
          opt = bind(filter['field']['opt'])
          @conditions[:field] = "xref ->> #{opt}"
          if filter['unit'].present?
            @conditions[:field] = "xref -> #{opt} ->> 'value'"
            @conditions[:additional_condition] =
              "AND (#{@table}.xref -> #{opt} ->> 'unit')::TEXT = #{bind(filter['unit'])}"
          end
        when 'stereo'
          @conditions[:field] = "stereo ->> #{bind(filter['field']['opt'])}"
        when 'solvent'
          cross_join_empty = @conditions[:joins].exclude?('CROSS JOIN jsonb_array_elements(solvent) AS prop_solvent')
          @conditions[:joins] << 'CROSS JOIN jsonb_array_elements(solvent) AS prop_solvent' if cross_join_empty
          @conditions[:field] = "(prop_solvent ->> #{bind(filter['field']['opt'])})::TEXT"
          @conditions[:condition_table] = ''
        when 'boiling_point', 'melting_point'
          range = filter['value'].split.split('-').flatten
          field = "#{@table}.#{filter['field']['column']}"
          @match = '!='
          @conditions[:words][0] = '(,)'
          @conditions[:additional_condition] =
            "AND #{field} <@ '[#{range.first.squish.to_f}, #{range.last.squish.to_f}]'::numrange"
        when 'plain_text_description', 'plain_text_observation'
          @conditions[:field] = "(regexp_replace(#{@table}.#{filter['field']['column']}, '\r|\n', '', 'g'))::TEXT"
          @conditions[:condition_table] = ''
        end
      end
      # rubocop:enable Metrics/AbcSize, Metrics/CyclomaticComplexity, Metrics/MethodLength, Metrics/PerceivedComplexity

      # rubocop:disable Metrics/AbcSize

      def generic_field_options(filter, number)
        key = filter['field']['key']
        prop = alias_name('prop', key, number)
        segment_klass_id = filter['field']['element_id'].to_i
        segments_alias = "segments_#{segment_klass_id}"
        element_table = @table == 'elements' ? 'elements' : segments_alias
        segments_join =
          "INNER JOIN segments AS #{segments_alias} " \
          "ON #{segments_alias}.element_type = #{quote(@conditions[:model_name])}"
        segments_join += " AND #{segments_alias}.element_id = #{@table}.id
                          AND #{segments_alias}.segment_klass_id = #{segment_klass_id}"
        segments_join_condition = element_table == segments_alias && @conditions[:joins].exclude?(segments_join)

        @conditions[:joins] << segments_join if segments_join_condition
        @conditions[:joins] <<
          "CROSS JOIN jsonb_array_elements(#{element_table}.properties -> 'layers' -> #{quote(key)} -> 'fields') " \
          "AS #{prop}"

        if filter['sub_values'].present?
          generic_sub_field_options(filter['sub_values'], prop, filter)
        else
          @conditions[:field] = "(#{prop} ->> 'value')::TEXT"
          @conditions[:additional_condition] = "AND (#{prop} ->> 'field')::TEXT = #{bind(filter['field']['column'])}"
        end

        @conditions[:condition_table] = ''
      end

      def generic_sub_field_options(sub_values, prop, filter)
        @conditions[:field] = ''
        @conditions[:additional_condition] = "(#{prop} ->> 'field')::TEXT = #{bind(filter['field']['column'])}"

        sub_values.first.each_with_index do |(key, value), j|
          next if value == ''

          prop_sub = "#{prop}_sub_#{j}"
          sub_value = "%#{value}%"
          unit = ''
          sub_match = 'ILIKE'
          sub_fields = filter['field']['type'] == 'table' ? 'sub_values' : 'sub_fields'
          if value['value'].present?
            sub_value = value['value'].tr(',', '.')
            search_field = "replace((#{prop_sub} -> #{bind(key)} ->> 'value_system')::TEXT, '°', '')"
            unit = " AND #{search_field} = #{bind(value['value_system'].to_s.delete('°'))}"
            sub_match = '>='
          end

          @conditions[:joins] << "CROSS JOIN jsonb_array_elements(#{prop} -> '#{sub_fields}') AS #{prop_sub}"

          if filter['field']['type'] == 'table'
            @conditions[:additional_condition] +=
              " AND (#{prop_sub} ->> #{bind(key)})::TEXT #{sub_match} #{bind(sub_value)}#{unit}"
          else
            @conditions[:additional_condition] += " AND (#{prop_sub} ->> 'id')::TEXT = #{bind(key)}
                                                AND (#{prop_sub} ->> 'value')::TEXT ILIKE #{bind("%#{value}%")}"
          end
        end
      end

      def chemicals_tab_options(filter)
        prop = "prop_#{@field_table}"
        @conditions[:condition_table] = ''

        if @conditions[:joins].exclude?('INNER JOIN chemicals ON chemicals.sample_id = samples.id')
          @conditions[:joins] << "INNER JOIN #{@field_table} ON #{@field_table}.sample_id = #{@table}.id"
          @conditions[:joins] << "CROSS JOIN jsonb_array_elements(#{@field_table}.chemical_data) AS #{prop}"
        end

        if filter['sub_values'].present?
          filter['sub_values'].first.each_with_index do |(key, value), j|
            first_and = j.zero? ? '' : ' AND'
            @conditions[:field] = ''
            @conditions[:additional_condition] += "#{first_and} (#{prop} ->> #{bind(key)})::TEXT ILIKE #{bind(value)}"
          end
        elsif filter['unit'].present?
          @conditions[:field] = "(#{prop} -> #{bind(filter['field']['column'])} ->> 'value')::FLOAT"
          @conditions[:words][0] = filter['value'].to_f
          unit = %w[mg g].include?(filter['unit']) ? filter['unit'] : 'μg'
          @conditions[:additional_condition] =
            "AND #{prop} -> #{bind(filter['field']['column'])} ->> 'unit' = #{bind(unit)}"
        else
          @conditions[:field] = "(#{prop} ->> #{bind(filter['field']['column'])})::TEXT"
        end
      end
      # rubocop:enable Metrics/AbcSize

      def analyses_tab_options(filter, number)
        prop = 'prop_containers'
        @conditions[:condition_table] = ''
        analyses_joins(prop)

        if @field_table == 'datasets'
          dataset_tab_options(filter, number)
        else
          @conditions[:field] =
            if %w[name description plain_text_content].include?(filter['field']['column'])
              "children.#{filter['field']['column']}"
            else
              "children.extended_metadata -> #{bind(filter['field']['column'])}"
            end

          @conditions[:additional_condition] += dataset_condition(filter)
        end
      end

      def dataset_condition(filter)
        value = bind("%#{filter['value']}%")
        if %w[name description plain_text_content].include?(filter['field']['column'])
          "OR dataset.#{filter['field']['column']} ILIKE #{value}"
        else
          "OR dataset.extended_metadata -> #{bind(filter['field']['column'])} ILIKE #{value}"
        end
      end

      def analyses_joins(prop)
        field_table_inner_join =
          "INNER JOIN containers AS #{prop} ON #{prop}.containable_type = #{quote(@conditions[:model_name])}
          AND #{prop}.containable_id = #{@table}.id"
        return if @conditions[:joins].include?(field_table_inner_join)

        @conditions[:joins] << field_table_inner_join
        @conditions[:joins] << "INNER JOIN containers AS analysis ON analysis.parent_id = #{prop}.id"
        @conditions[:joins] << 'INNER JOIN containers AS children ON children.parent_id = analysis.id'
        @conditions[:joins] << 'LEFT JOIN containers AS dataset ON dataset.parent_id = children.id'
      end

      def dataset_tab_options(filter, number)
        key = filter['field']['key']
        prop = alias_name('prop', key, number)
        datasets_joins(filter, prop, key)

        if filter['field']['column'] == 'datasets_type' && filter['field']['field'].blank?
          @conditions[:field] = ''
        else
          field = filter['field']['column'].remove('datasets_')
          @conditions[:field] = "(#{prop} ->> 'value')::TEXT"
          @conditions[:additional_condition] = "AND (#{prop} ->> 'field')::TEXT = #{bind(field)}"

          if filter['unit'].present? || filter['available_options'].present?
            temperature_field_specials(prop, 'value', 'value_system') if field == 'temperature'
            unit_and_available_options_conditions(filter, prop, field, 'value', 'value_system')
          end
        end
      end

      def remove_degree_from_unit(filter)
        filter['unit'].remove('°').remove(/ \(.*\)/).tr('/', '_')
      end

      def remove_degree_from_property(prop, unit)
        "LOWER(replace((#{prop} ->> '#{unit}')::TEXT, '°', ''))"
      end

      # rubocop:disable Metrics/AbcSize
      def unit_and_available_options_conditions(filter, prop, field, number, unit)
        if filter['unit'].present?
          @conditions[:additional_condition] +=
            " AND #{remove_degree_from_property(prop, unit)} = LOWER(#{bind(remove_degree_from_unit(filter))})"
        end

        return if filter['available_options'].blank?

        conditions = ''
        filter['available_options'].each do |option|
          if field.include?('temperature')
            next if option[:unit].remove('°') == filter['unit'].remove('°')

            @conditions[:additional_condition] +=
              " OR (#{valid_temperature(prop, number)}
              AND (#{prop} ->> '#{number}')::FLOAT #{@match} '#{option[:value].to_f}'
              AND #{remove_degree_from_property(prop, unit)} = LOWER(#{bind(remove_degree_from_unit(option))}))"
          else
            conditions += " AND (#{prop} ->> '#{number}')::TEXT NOT ILIKE #{bind("%#{option[:value]}%")}"
          end
        end

        return if field.include?('temperature')

        @conditions[:additional_condition] += " OR ((#{prop} ->> 'field')::TEXT = #{bind(field)}#{conditions})"
      end
      # rubocop:enable Metrics/AbcSize

      def datasets_joins(filter, prop, key)
        datasets_join =
          "INNER JOIN datasets ON datasets.element_id = dataset.id AND datasets.element_type = 'Container'"

        @conditions[:joins] << datasets_join if @conditions[:joins].exclude?(datasets_join)

        if filter['field']['column'] == 'datasets_type' && filter['field']['field'].blank?
          @conditions[:joins] <<
            "INNER JOIN dataset_klasses ON dataset_klasses.id = datasets.dataset_klass_id
            AND dataset_klasses.ols_term_id = #{quote(filter['value'])}"
        else
          @conditions[:joins] <<
            "CROSS JOIN jsonb_array_elements(datasets.properties -> 'layers' -> #{quote(key)} -> 'fields') AS #{prop}"
        end
      end

      def measurements_tab_options(filter)
        @conditions[:condition_table] = ''
        @conditions[:field] = "#{@field_table}.#{filter['field']['column']}"
        field_table_inner_join = "INNER JOIN #{@field_table} ON #{@field_table}.sample_id = #{@table}.id"
        @conditions[:joins] << field_table_inner_join if @conditions[:joins].exclude?(field_table_inner_join)
      end

      def literatures_tab_options(filter)
        @conditions[:condition_table] = ''
        @conditions[:field] = "#{@field_table}.#{filter['field']['column']}"
        field_table_inner_join = 'INNER JOIN literals ON literals.literature_id = literatures.id'
        @conditions[:joins] << field_table_inner_join if @conditions[:joins].exclude?(field_table_inner_join)
      end

      def join_for_sequence_based_macromolecule
        field_table_inner_join =
          'INNER JOIN sequence_based_macromolecules ON
          sequence_based_macromolecules.id = sequence_based_macromolecule_samples.sequence_based_macromolecule_id'
        @conditions[:joins] << field_table_inner_join if @conditions[:joins].exclude?(field_table_inner_join)
      end

      def sequence_based_macromolecule_field_options(filter)
        @conditions[:condition_table] = ''
        join_for_sequence_based_macromolecule

        if filter['field']['column'] == 'ec_numbers'
          @conditions[:first_condition] =
            "#{@field_table}.ec_numbers @> ARRAY[#{bind(@conditions[:words][0])}]::varchar[]"
          @conditions[:additional_condition] = ''
          @conditions[:words][0] = ''
        end

        @conditions[:field] =
          if filter['field']['column'] == 'sequence_length'
            "LENGTH(#{@field_table}.sequence)"
          elsif filter['field']['column'] == 'ec_numbers'
            ''
          else
            "#{@field_table}.#{filter['field']['column']}"
          end
      end

      def protein_sequence_modification_field_options(filter)
        @conditions[:condition_table] = ''
        @conditions[:field] = "#{@field_table}.#{filter['field']['column']}"
        join_for_sequence_based_macromolecule
        field_table_inner_join =
          'INNER JOIN protein_sequence_modifications ON
          protein_sequence_modifications.id = sequence_based_macromolecules.protein_sequence_modification_id'
        @conditions[:joins] << field_table_inner_join if @conditions[:joins].exclude?(field_table_inner_join)
      end

      def post_translational_modification_field_options(filter)
        @conditions[:condition_table] = ''
        @conditions[:field] = "#{@field_table}.#{filter['field']['column']}"
        join_for_sequence_based_macromolecule
        field_table_inner_join =
          'INNER JOIN post_translational_modifications ON
          post_translational_modifications.id = sequence_based_macromolecules.post_translational_modification_id'
        @conditions[:joins] << field_table_inner_join if @conditions[:joins].exclude?(field_table_inner_join)
      end

      def device_description_field_options(filter)
        @conditions[:condition_table] = ''

        if filter['field']['column'] == 'ontologies'
          field_options_for_ontology_name

        elsif filter['field']['opt_type'].present?
          field_options_for_opt_type_fields(filter)

        elsif filter['field']['opt'].present?
          field_options_for_opt_fields(filter)

        elsif filter['field']['column'] == 'general_tags'
          field_options_for_general_tags(filter)
        else
          @conditions[:condition_table] = "#{@table}."
        end
      end

      def field_options_for_ontology_name
        cross_join = 'CROSS JOIN jsonb_array_elements(ontologies) AS prop_ontologies'
        @conditions[:joins] << cross_join if @conditions[:joins].exclude?(cross_join)
        @conditions[:field] = "(prop_ontologies -> 'data' ->> 'label')::TEXT"
      end

      def field_options_for_opt_type_fields(filter)
        column = identifier(filter['field']['column'])
        prop = alias_name(column, filter['field']['opt_type'])
        cross_join =
          "CROSS JOIN jsonb_array_elements(#{column} -> #{quote(filter['field']['opt_type'])}) AS #{prop}"
        @conditions[:joins] << cross_join if @conditions[:joins].exclude?(cross_join)
        @conditions[:field] = "(#{prop} ->> #{bind(filter['field']['opt'])})::TEXT"
      end

      def field_options_for_opt_fields(filter)
        column = identifier(filter['field']['column'])
        prop = alias_name(column, filter['field']['opt'])
        cross_join = "CROSS JOIN jsonb_array_elements(#{column}) AS #{prop}"
        @conditions[:joins] << cross_join if @conditions[:joins].exclude?(cross_join)
        type = filter['field']['type'] == 'date' ? 'Date' : 'TEXT'
        @conditions[:field] = "(#{prop} ->> #{bind(filter['field']['opt'])})::#{type}"
      end

      def field_options_for_general_tags(filter)
        if filter['search_all']
          @conditions[:joins] << 'CROSS JOIN unnest(device_descriptions.general_tags) AS tags(tag)'
          @conditions[:field] = 'tags.tag'
          return
        end

        @conditions[:first_condition] = "#{bind(filter['value'])} = ANY(general_tags)"
        @conditions[:words][0] = ''
        @conditions[:field] = ''
      end

      def cell_line_field_options(filter)
        @conditions[:condition_table] = "#{@field_table}."
        field_table_inner_join =
          'INNER JOIN cellline_materials ON cellline_materials.id = cellline_samples.cellline_material_id'
        @conditions[:joins] << field_table_inner_join if @conditions[:joins].exclude?(field_table_inner_join)

        return unless %w[organism tissue disease].include?(filter['field']['column'])

        @conditions[:field] = "#{filter['field']['column']}::TEXT"
      end
    end
  end
end
# rubocop:enable Metrics/ClassLength
