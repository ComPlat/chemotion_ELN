# frozen_string_literal: true

# rubocop:disable Metrics/ModuleLength, Metrics/MethodLength, Metrics/CyclomaticComplexity, Metrics/PerceivedComplexity
module ReportHelpers
  extend Grape::API::Helpers

  params :element_selection do
    requires :checkedIds, type: Array[Integer]
    requires :uncheckedIds, type: Array[Integer]
    requires :checkedAll, type: Boolean
  end

  # Cf. the index params of {Chemotion::SampleAPI}; dates are unix seconds.
  params :list_filters do
    optional :userLabel, type: Integer
    optional :fromDate, type: Integer
    optional :toDate, type: Integer
    optional :filterCreatedAt, type: Boolean
    optional :productOnly, type: Boolean
  end

  params :export_params do
    requires :columns, type: Hash do
      optional :sample, type: Array[String]
      optional :reaction, type: Array[String]
      optional :wellplate, type: Array[String]
      optional :sample_analyses, type: Array[String]
    end
    requires :exportType, type: Integer
    requires :uiState, type: Hash do
      requires(:sample, type: Hash) { use :element_selection }
      requires(:reaction, type: Hash) { use :element_selection }
      requires(:wellplate, type: Hash) { use :element_selection }
      requires :currentCollection, type: Integer
      use :list_filters
    end
    # requires :columns, type: Array
  end

  # desc: connect to actual DB
  # def db_connect
  #   ActiveRecord::Base.establish_connection
  # end

  # def db_query(sql)
  #   db_connect.connection.query(sql)
  # end

  # desc: returns a ActiveRecord::Result
  def db_exec_query(sql)
    ActiveRecord::Base.connection.exec_query(sql)
  end

  # desc: return a PG::Result
  # def db_execute(sql)
  #   db_connect.connection.execute(sql)
  # end

  # desc: return  ActiveRecord::Result of smiles from reaction samples
  def db_exec_query_reaction_smiles(c_id, ids, all = false, u_ids = user_ids)
    sql = reaction_smiles_sql(c_id, ids, all, u_ids)
    db_exec_query(sql)
  end

  # desc: return JSON parsed result of AR::Result of smiles from react samples
  def reaction_smiles_hash(c_id, ids, all = false, u_ids = user_ids)
    result = db_exec_query_reaction_smiles(
      c_id, ids, all, u_ids
    ).first&.fetch('result', nil)
    JSON.parse(result) if result
  end

  def reaction_smiles_sql(c_id, ids, checkedAll = false, u_ids = user_ids)
    r_ids = [ids].flatten.join(',')
    u_ids = [u_ids].flatten.join(',')
    if checkedAll && c_id
      all_ids = Collection.find_by(id: c_id)&.reactions&.pluck(:id) || []
      order = 'r_id asc'
      selection = (all_ids - ids).join(',')
    else
      order = "position(','||r_id::text||',' in '(,#{r_ids},)')"
      selection = r_ids
    end
    return '' if selection.empty?

    <<~SQL
      select json_object_agg(r_id, smiles_json) as result from (
      select r_id, json_object_agg(stype, smiles_arr) as smiles_json from (
        select r_id, array_agg( smiles) as smiles_arr, s_type as stype
        from (
          select s_id
          , case
            when s.is_top_secret then '*'
            when ((is_shared is false) or (is_shared is true and dl_s > 0)) then m.cano_smiles
            else '*' end as smiles
          , case
            when rsm.type = 'ReactionsStartingMaterialSample' then 0
            when rsm.type = 'ReactionsReactantSample' then 1
            when rsm.type = 'ReactionsSolventSample' then 2
            when rsm.type = 'ReactionsProductSample' then 3 end as s_type
          , rsm.reaction_id as r_id
          -- , dl_s , collection_id, collection_share_id
          from (
            select s.id as s_id, s.molecule_id
            , s.is_top_secret -- as ts
            -- , min(collections.id) as collection_id, min(collection_shares.id) as collection_share_id
            , bool_and(collections.shared) as is_shared
            , max(collection_shares.permission_level) as pl
            , max(collection_shares.sample_detail_level) as dl_s
            from samples s
            inner join collections_samples c_s on s.id = c_s.sample_id and c_s.deleted_at is null
            left join collections on (
              collections.id = c_s.collection_id and collections.user_id in (#{u_ids})
            )
            left join collection_shares on (
              collections.id = collection_shares.collection_id and collection_shares.shared_with_id in (#{u_ids})
            )
            where s.deleted_at isnull and c_s.deleted_at isnull
              and (collections.id is not null or collection_shares.id is not null)
            group by s_id
          ) as s
        -- reactions_samples
        left join reactions_samples rsm on (
          rsm.sample_id = s_id and rsm.deleted_at isnull
        )
        -- molecules
        inner join molecules m on s.molecule_id = m.id
        where rsm.reaction_id in (#{selection})

        union all

        select s_id
        , ('Enzyme' || row_number() over (
          partition by rrss.reaction_id
          order by coalesce(rrss.position, 999999), rrss.id
        )) as smiles
        , 1 as s_type
        , rrss.reaction_id as r_id
        from (
          select sbms.id as s_id
          , bool_and(collections.shared) as is_shared
          , max(collection_shares.permission_level) as pl
          , max(collection_shares.sequencebasedmacromoleculesample_detail_level) as dl_s
          from sequence_based_macromolecule_samples sbms
          inner join collections_sequence_based_macromolecule_samples c_sbms on (
            sbms.id = c_sbms.sequence_based_macromolecule_sample_id and c_sbms.deleted_at is null
          )
          left join collections on (
            collections.id = c_sbms.collection_id and collections.user_id in (#{u_ids})
          )
          left join collection_shares on (
            collections.id = collection_shares.collection_id and collection_shares.shared_with_id in (#{u_ids})
          )
          where sbms.deleted_at isnull and c_sbms.deleted_at isnull
            and (collections.id is not null or collection_shares.id is not null)
          group by s_id
        ) as s_sbmm
        inner join reactions_reactant_sbmm_samples rrss on (
          rrss.sequence_based_macromolecule_sample_id = s_sbmm.s_id and rrss.deleted_at isnull
        )
        inner join sequence_based_macromolecule_samples sbms on sbms.id = s_sbmm.s_id
        where rrss.reaction_id in (#{selection})
        ) group_1
        -- roles without an s_type (e.g. purification solvents) are not part of the smiles
        where s_type is not null
        group by r_id, s_type
      ) group_0 group by r_id order by #{order}
      ) group_
    SQL
  end

  # desc: SM>>P
  def r_smiles_0(v)
    (v['0'] || []).join('.') + '>>' + (v['3'] || []).join('.')
  end

  # Split reactants into regular entries and EnzymeN labels.
  # Enzyme labels are extracted even if they are wrapped with separators.
  def split_reactants(reactants)
    common_reactants = []
    enzyme_labels = []

    Array(reactants).each do |item|
      token = item.to_s
      normalized = token.gsub(/\s+/, '')
      extracted_enzymes = token.scan(/Enzyme\d+/i).map { |label| "Enzyme#{label[/\d+/]}" }
      remaining = normalized.gsub(/Enzyme\d+/i, '')

      if extracted_enzymes.any? && remaining.match?(/\A[.,;:|><]*\z/)
        enzyme_labels.concat(extracted_enzymes)
      else
        common_reactants << token
      end
    end

    [common_reactants, enzyme_labels]
  end

  # Keep enzyme labels in numeric order (Enzyme1, Enzyme2, ...).
  def sorted_enzymes(enzymes)
    enzymes.sort_by { |item| item.to_s.delete_prefix('Enzyme').to_i }
  end

  # Return a single reactant array where enzymes are normalized and appended.
  def formatted_reactants(reactants)
    common_reactants, enzymes = split_reactants(reactants)
    common_reactants + sorted_enzymes(enzymes)
  end

  # desc: SM.R>>P
  def r_smiles_1(v)
    ((v['0'] || []) + formatted_reactants(v['1'])).join('.') \
    + '>>' + (v['3'] || []).join('.')
  end

  # desc: SM.R.S>>P
  def r_smiles_2(v)
    ((v['0'] || []) + formatted_reactants(v['1']) + (v['2'] || [])).join('.') \
    + '>>' + (v['3'] || []).join('.')
  end

  # desc: SM>R>P
  def r_smiles_3(v)
    (v['0'] || []).join('.') + '>' \
    + formatted_reactants(v['1']).join('.') + '>' \
    + (v['3'] || []).join('.')
  end

  # desc: SM>R.S>P
  def r_smiles_4(v)
    (v['0'] || []).join('.') + '>' \
    + (formatted_reactants(v['1']) + (v['2'] || [])).join('.') + '>' \
    + (v['3'] || []).join('.')
  end

  # desc: SM>R>S>P
  def r_smiles_5(v)
    (v['0'] || []).join('.') + '>' + formatted_reactants(v['1']).join('.') \
    + '>' + (v['2'] || []).join('.') + '>' + (v['3'] || []).join('.')
  end

  # desc: SM , R , S ,P
  def r_smiles_6(v)
    (v['0'] || []).join('.') + ' , ' + formatted_reactants(v['1']).join('.') + ' , ' \
    + (v['2'] || []).join('.') + ' , ' + (v['3'] || []).join('.')
  end

  # desc: sql to view sample info (#columns)
  # for given sample list (#s_ids) and a user (or u + groups) (#u_ids).
  # use to generate sql view given user id(s) wellplate ids and selected columns
  # to be used in excel report.
  # each sample row has info:
  # - about being owned-by, shared-to, or sync-to user
  # - max permission_level sample
  #   from collections sync_colls assigned to user
  # - selected columns from samples, molecules table
  #

  def generate_sheet(table, result, columns_params, export, type)
    case type
    when :analyses
      sheet_name = :"#{table}_analyses"
      export.generate_analyses_sheet_with_samples(sheet_name, result, columns_params)
    when :chemicals
      sheet_name = "#{table}_chemicals"
      format_result = Export::ExportChemicals.format_chemical_results(result)
      export.generate_sheet_with_samples(sheet_name, format_result, columns_params)
    when :components
      sheet_name = :"#{table}_components"
      export.generate_components_sheet_with_samples(sheet_name, result, columns_params)
      if columns_params.include?('composition_table')
        sheet_name = "#{table}_composition_table"
        export.generate_composition_table_components_sheet_with_samples(sheet_name, result)
      end
    else
      export.generate_sheet_with_samples(table, result)
    end
  end

  def build_sql_query(table, current_user, sql_params, type)
    tables = %i[sample reaction wellplate]
    filter_parameter = if tables.include?(table) && type.nil?
                         table
                       else
                         :"#{table}_#{type}"
                       end
    type ||= :sample
    filter_selections = filter_column_selection(filter_parameter)
    column_query = build_column_query(filter_selections, current_user.id)
    send("build_sql_#{table}_#{type}", column_query, sql_params[:c_id], sql_params[:ids],
         checked_all: sql_params[:checked_all], scope_sql: sql_params[:scope_sql])
  end

  LIST_FILTER_MODELS = { sample: 'Sample', reaction: 'Reaction', wellplate: 'Wellplate' }.freeze

  # @return [Boolean] whether the list of +table+ is narrowed by a filter; productOnly narrows samples only
  def list_filtered?(table, ui_state)
    return true if table.to_sym == :sample && ui_state[:productOnly].present?

    ui_state[:userLabel].present? || ui_state[:fromDate].present? || ui_state[:toDate].present?
  end

  # Elements the list of +table+ shows, with the scopes of the listing endpoints ({Chemotion::SampleAPI}).
  # @return [ActiveRecord::Relation] for samples, and for a filtered reaction or wellplate list
  # @return [nil] for an unfiltered reaction or wellplate list, which the collection join already covers
  def list_scope(table, ui_state, c_id)
    table = table.to_sym
    return unless table == :sample || list_filtered?(table, ui_state)

    scope = LIST_FILTER_MODELS.fetch(table).constantize.by_collection_id(c_id)
    if table == :sample
      scope = ui_state[:productOnly] ? scope.product_only : scope.sample_or_startmat_or_products
    end
    scope = scope.by_user_label(ui_state[:userLabel]) if ui_state[:userLabel]
    apply_list_time_filter(scope, ui_state)
  end

  def apply_list_time_filter(scope, ui_state)
    from = ui_state[:fromDate]
    to = ui_state[:toDate]
    by_created_at = ui_state[:filterCreatedAt] || false

    scope = scope.created_time_from(Time.zone.at(from)) if from && by_created_at
    scope = scope.created_time_to(Time.zone.at(to) + 1.day) if to && by_created_at
    scope = scope.updated_time_from(Time.zone.at(from)) if from && !by_created_at
    scope = scope.updated_time_to(Time.zone.at(to) + 1.day) if to && !by_created_at
    scope
  end

  # Resolves each table's selection once, so every sheet of one export shares it.
  # @return [Hash{Symbol=>Hash}] +:ids+, +:checked_all+ and +:scope_sql+ per table; empty if nothing is selected
  def export_selections(ui_state, c_id)
    LIST_FILTER_MODELS.keys.each_with_object({}) do |table, selections|
      selection = export_selection(table, ui_state, c_id)
      selections[table] = selection if selection
    end
  end

  # @return [Hash] the table's ids and select-all flag, plus the list scope as SQL under select-all
  # @return [nil] if nothing of the table is selected, or select-all matches no element
  def export_selection(table, ui_state, c_id)
    state = ui_state[table]
    return if state.nil? || (!state[:checkedAll] && state[:checkedIds].blank?)
    return { ids: state[:checkedIds], checked_all: false } unless state[:checkedAll]

    ids = state[:uncheckedIds] || []
    scope = list_scope(table, ui_state, c_id)
    return { ids: ids, checked_all: true } unless scope
    return unless scope.where.not(id: ids).exists?

    { ids: ids, checked_all: true, scope_sql: scope.select(:id).to_sql }
  end

  # @return [String] a where-clause prefix restricting +column+ to the list scope, '' without one
  def list_scope_condition(column, scope_sql)
    scope_sql.present? ? "#{column} in (#{scope_sql}) and " : ''
  end

  def generate_sheets_for_tables(tables, table_params, export, columns_params = nil, type = nil)
    tables.each do |table|
      next unless (selection = table_params[:selections][table])

      sql_query = build_sql_query(table, current_user, selection.merge(c_id: table_params[:c_id]), type)
      next unless sql_query

      result = db_exec_query(sql_query)
      generate_sheet(table, result, columns_params, export, type)
    end
  end

  def sample_details_subquery(u_ids, selection)
    # Extract sample details subquery
    <<~SQL.squish
      select
        s.id as s_id
        , s.is_top_secret as ts
        , min(collections.id) as co_id
        , min(collection_shares.id) as shared_id
        , bool_and(collections.shared) as is_shared
        , max(collection_shares.permission_level) as pl
        , max(collection_shares.sample_detail_level) dl_s
      from samples s
      inner join collections_samples c_s on
        (s.id = c_s.sample_id and c_s.deleted_at is null)
      left join collections on (collections.id = c_s.collection_id and collections.user_id in (#{u_ids}))
      left join collection_shares on
        (collections.id = collection_shares.collection_id and collection_shares.shared_with_id in (#{u_ids}))
      where #{selection} s.deleted_at isnull and c_s.deleted_at isnull
        and (collections.id is not null or collection_shares.id is not null)
      group by s_id
    SQL
  end

  def build_sql_sample_sample(columns, c_id, ids, checked_all: false, scope_sql: nil)
    s_ids = [ids].flatten.join(',')
    u_ids = [user_ids].flatten.join(',')
    return if columns.empty? || u_ids.empty?
    return if !checked_all && s_ids.empty?

    if checked_all
      return unless c_id

      collection_join = " inner join collections_samples c_s on s_id = c_s.sample_id and c_s.deleted_at is null and c_s.collection_id = #{c_id} "
      order = 's_id asc'
      selection = list_scope_condition('s.id', scope_sql) + ((s_ids.empty? && '') || "s.id not in (#{s_ids}) and")
    else
      order = "position(','||s_id::text||',' in '(,#{s_ids},)')"
      selection = "s.id in (#{s_ids}) and"
    end

    rest_of_selections = if columns.is_a?(Array)
                           columns.join(', ')
                         else
                           columns
                         end
    s_subquery = sample_details_subquery(u_ids, selection)

    <<~SQL.squish
      select
      s_id, ts, co_id, shared_id, is_shared, pl, dl_s
      , res.residue_type, s.molfile_version, s.decoupled, s.molecular_mass as "molecular mass (decoupled)", s.sum_formula as "sum formula (decoupled)"
      , s.stereo->>'abs' as "stereo_abs", s.stereo->>'rel' as "stereo_rel"
      , cl.id as "sample uuid"
      , #{rest_of_selections}
      from (#{s_subquery}) as s_dl
      inner join samples s on s_dl.s_id = s.id #{collection_join}
      left join molecules m on s.molecule_id = m.id
      left join molecule_names mn on s.molecule_name_id = mn.id
      left join residues res on res.sample_id = s.id
      left join code_logs cl on cl.source = 'sample' and cl.source_id = s.id
      order by #{order}
    SQL
  end

  def chemical_query(chemical_columns, c_id, ids, checked_all)
    s_ids = [ids].flatten.join(',')
    return '' if !checked_all && s_ids.empty?

    if checked_all
      return '' unless c_id

      collection_condition = "INNER JOIN collections_samples cs ON c.sample_id = cs.sample_id AND cs.deleted_at IS NULL AND cs.collection_id = #{c_id}"
      order = 'c.sample_id ASC'
      selection = if s_ids.empty?
                    ''
                  else
                    "AND c.sample_id NOT IN (#{s_ids})"
                  end
    else
      collection_condition = ''
      order = "position(','||c.sample_id::text||',' in '(,#{s_ids},)')"
      selection = "AND c.sample_id IN (#{s_ids})"
    end

    <<~SQL.squish
      SELECT c.sample_id AS chemical_sample_id, #{chemical_columns}
      FROM chemicals c
      #{collection_condition}
      WHERE c.deleted_at IS NULL #{selection}
      ORDER BY #{order}
    SQL
  end

  def build_sql_sample_chemicals(columns, c_id, ids, checked_all: false, scope_sql: nil)
    sample_query = build_sql_sample_sample(columns[0], c_id, ids, checked_all: checked_all, scope_sql: scope_sql)
    return nil if sample_query.blank?

    chemical_query_sql = chemical_query(columns[1].join(','), c_id, ids, checked_all)
    return sample_query if chemical_query_sql.blank?

    <<~SQL.squish
      SELECT sample_results.*, chemical_results.*
      FROM (#{sample_query}) AS sample_results
      LEFT JOIN (#{chemical_query_sql}) AS chemical_results
      ON sample_results.s_id = chemical_results.chemical_sample_id
    SQL
  end

  def build_sql_sample_components(columns, c_id, ids, checked_all: false, scope_sql: nil)
    return if columns.blank? || columns[0].blank? || columns[1].blank?

    u_ids = [user_ids].flatten.join(',')
    return if u_ids.empty?

    # Use sample columns directly
    sample_sql = build_sample_columns(columns[0])

    # Use component columns directly
    component_columns = columns[1].join(', ')

    # Check if we need molecule properties
    needs_molecule_join = component_columns.include?('m.')

    collection_condition, where_condition, order_clause = components_row_selection(c_id, ids, checked_all, scope_sql)
    return unless order_clause

    <<~SQL.squish
      SELECT
        #{sample_sql},
        s.is_top_secret AS ts,
        (SELECT bool_and(co.shared)
           FROM collections_samples cs_o
           JOIN collections co ON co.id = cs_o.collection_id AND co.user_id IN (#{u_ids})
           WHERE cs_o.sample_id = s.id AND cs_o.deleted_at IS NULL) AS is_shared,
        (SELECT max(csh.sample_detail_level)
           FROM collections_samples cs_s
           JOIN collection_shares csh ON csh.collection_id = cs_s.collection_id
             AND csh.shared_with_id IN (#{u_ids})
           WHERE cs_s.sample_id = s.id AND cs_s.deleted_at IS NULL) AS dl_s,
        cl.id as "sample uuid",
        COALESCE(components.components, '[]') AS components
      FROM samples s
      #{collection_condition}
      LEFT JOIN molecules m on s.molecule_id = m.id
      LEFT JOIN molecule_names mn on s.molecule_name_id = mn.id
      LEFT JOIN residues res on res.sample_id = s.id
      LEFT JOIN code_logs cl on cl.source = 'sample' and cl.source_id = s.id
      LEFT JOIN LATERAL (
        SELECT json_agg(row_to_json(component_row)) AS components
        FROM (
          SELECT
            #{component_columns}
          FROM components comp
          #{if needs_molecule_join
              "LEFT JOIN molecules m ON m.id = (comp.component_properties->>'molecule_id')::integer"
            end}
          WHERE comp.sample_id = s.id AND comp.deleted_at IS NULL
          ORDER BY comp.position
        ) AS component_row
      ) AS components ON TRUE
      WHERE s.deleted_at IS NULL #{where_condition}
      ORDER BY #{order_clause}
    SQL
  end

  # @return [Array(String, String, String)] join, where and order clauses of the components sheet
  # @return [nil] if nothing is selected
  def components_row_selection(c_id, ids, checked_all, scope_sql)
    id_list = [ids].flatten.join(',')
    unless checked_all
      return if id_list.empty?

      return ['', "AND s.id IN (#{id_list})", "position(','||s.id::text||',' in '(,#{id_list},)')"]
    end
    return unless c_id

    join = 'INNER JOIN collections_samples cs ON s.id = cs.sample_id AND cs.deleted_at IS NULL ' \
           "AND cs.collection_id = #{c_id}"
    where = id_list.empty? ? '' : "AND s.id NOT IN (#{id_list})"
    where = "#{where} AND s.id IN (#{scope_sql})" if scope_sql
    [join, where, 's.id ASC']
  end

  def build_sample_columns(columns)
    columns.unshift('s.id as "id"') unless columns.any? { |col| col.include?('id as') }
    columns.join(', ')
  end

  def build_sql_sample_analyses(columns, c_id, ids, checked_all: false, scope_sql: nil)
    s_ids = [ids].flatten.join(',')
    u_ids = [user_ids].flatten.join(',')
    return if columns.empty? || u_ids.empty?
    return if !checked_all && s_ids.empty?

    t = 's' # table samples
    cont_type = 'Sample' # containable_type
    if checked_all
      return unless c_id

      collection_join = " inner join collections_samples c_s on s_id = c_s.sample_id and c_s.deleted_at is null and c_s.collection_id = #{c_id} "
      order = 's_id asc'
      selection = list_scope_condition('s.id', scope_sql) + ((s_ids.empty? && '') || "s.id not in (#{s_ids}) and")
    else
      order = "position(','||s_id::text||',' in '(,#{s_ids},)')"
      selection = "s.id in (#{s_ids}) and"
    end
    s_subquery = sample_details_subquery(u_ids, selection)

    <<~SQL.squish
      select
      s_id, ts, co_id, shared_id, is_shared, pl, dl_s
      , #{columns}
      , cl.id as "sample uuid"
      , (select array_to_json(array_agg(row_to_json(analysis)))
        from (
        select  anac."name", anac.description
        , anac.extended_metadata->'kind' as "kind"
        , anac.extended_metadata->'content' as "content"
        , anac.extended_metadata->'status' as "status"
        , clg.id as uuid
        , (select array_to_json(array_agg(row_to_json(dataset)))
          from (
          select  datc."name" as "dataset name"
          , datc.description as "dataset description"
          , datc.extended_metadata->'instrument' as "instrument"
          , (
              select array_to_json(array_agg(row_to_json(attachment)))
              from (
                select att.filename, att.checksum
                from attachments att
                where att.attachable_id = datc.id and att.attachable_type = 'Container'
              ) attachment
            ) as attachments
          from  containers datc
          inner join container_hierarchies chd on datc.id = chd.descendant_id and anac.id = chd.ancestor_id and chd.generations = 1
          ) dataset
        ) as datasets
        from containers cont
        inner join container_hierarchies ch on cont.id = ch.ancestor_id and ch.generations = 2
        inner join containers anac on anac.id = ch.descendant_id
        left join code_logs clg on clg."source" = 'container' and clg.source_id = anac.id
        where cont.containable_type = '#{cont_type}' and cont.containable_id = #{t}.id
        ) analysis
      ) as analyses
      from (#{s_subquery}) as s_dl
      inner join samples s on s_dl.s_id = s.id #{collection_join}
      left join code_logs cl on cl.source = 'sample' and cl.source_id = s.id
      order by #{order};
    SQL
  end

  # desc: sql to view sample info (#columns) and asso well(plate)s info
  # for given wellplate or list (#wp_ids) and a user (or u + groups) (#u_ids).
  # use to generate sql view given user id(s) wellplate ids and selected columns
  # to be used in excel report.
  # each sample row has info:
  # - about being owned-by, shared-to, or sync-to user
  # - max permission_level sample and wellplate detail level
  #   from collections sync_colls assigned to user
  # - selected columns from samples, molecules, wells, and wellplates table
  #
  # 's_dl': table of s.id, collection dl info(, and wellp info for ordering)
  # co_id => own or shared coll if not null
  # shared_id => collection_shared if not null
  # is_shared == false => sample in at least 1 own collection
  # is_shared == true => sample in at least 1 shared collection, no own coll
  # 'collections.id is not null or collection_shares.id is not null' : validate associations with user
  def build_sql_wellplate_sample(columns, c_id, ids, checked_all: false, scope_sql: nil)
    wp_ids = [ids].flatten.join(',')
    u_ids = [user_ids].flatten.join(',')
    return if columns.empty? || u_ids.empty?
    return if !checked_all && wp_ids.empty?

    if checked_all
      return unless c_id

      collection_join = " inner join collections_samples c_s on s_id = c_s.sample_id and c_s.deleted_at is null and c_s.collection_id = #{c_id} "
      order = 'wp_id asc'
      selection = list_scope_condition('w.wellplate_id', scope_sql) +
                  ((wp_ids.empty? && '') || "w.wellplate_id not in (#{wp_ids}) and")
    else
      order = "position(','||wp_id::text||',' in '(,#{wp_ids},)')"
      selection = "w.wellplate_id in (#{wp_ids}) and"
    end

    <<~SQL
      select
      s_id, ts, co_id, shared_id, is_shared, pl, dl_s
      , dl_wp
      , res.residue_type, s.molfile_version, s.decoupled, s.molecular_mass as "molecular mass (decoupled)", s.sum_formula as "sum formula (decoupled)"
      , s.stereo->>'abs' as "stereo_abs", s.stereo->>'rel' as "stereo_rel"
      , cl.id as "sample uuid"
      , #{columns}
      from (
        select
          s.id as s_id
          , s.is_top_secret as ts
          , min(collections.id) as co_id
          , min(collection_shares.id) as shared_id
          , bool_and(collections.shared) as is_shared
          , max(collection_shares.permission_level) as pl
          , max(collection_shares.sample_detail_level) dl_s
          , max(collection_shares.wellplate_detail_level) dl_wp
          , (array_agg(w.wellplate_id)) [1] as wp_id
          , (array_agg(w.position_x)) [1] as "wx"
          , (array_agg(w.position_y)) [1] as "wy"
        from samples s
        inner join wells w on s.id = w.sample_id
        inner join collections_samples c_s on s.id = c_s.sample_id and c_s.deleted_at is null
        left join collections on (collections.id = c_s.collection_id and collections.user_id in (#{u_ids}))
        left join collection_shares on (
          collections.id = collection_shares.collection_id and collection_shares.shared_with_id in (#{u_ids})
        )
        where #{selection} s.deleted_at isnull and c_s.deleted_at isnull
          and (collections.id is not null or collection_shares.id is not null)
        group by s_id
      ) as s_dl
      inner join samples s on s_dl.s_id = s.id #{collection_join}
      inner join wells w on s.id = w.sample_id
      inner join wellplates wp on w.wellplate_id = wp.id
      left join molecules m on s.molecule_id = m.id
      left join molecule_names mn on s.molecule_name_id = mn.id
      left join residues res on res.sample_id = s.id
      left join code_logs cl on cl.source = 'sample' and cl.source_id = s.id
      order by #{order}, "wy" asc,"wx" asc;
    SQL
  end

  def build_sql_reaction_sample(columns, c_id, ids, checked_all: false, scope_sql: nil)
    r_ids = [ids].flatten.join(',')
    u_ids = [user_ids].flatten.join(',')
    return if columns.empty? || u_ids.empty?
    return if !checked_all && r_ids.empty?

    if checked_all
      return unless c_id

      order = 'r_s.reaction_id asc'
      selection = (r_ids.empty? && '') || "r_s.reaction_id not in (#{r_ids}) and"
      reaction_filter = (r_ids.empty? && '') || "and reaction_id not in (#{r_ids})"
      reaction_filter += " and reaction_id in (#{scope_sql})" if scope_sql
      collection_join = <<~SQL.squish
        left join collections_samples c_s on (
          s.source_type = 'sample' and s.id = c_s.sample_id and c_s.deleted_at is null and c_s.collection_id = #{c_id}
        )
        left join collections_sequence_based_macromolecule_samples c_sbms on (
          s.source_type = 'sbmm' and s.id = c_sbms.sequence_based_macromolecule_sample_id
          and c_sbms.deleted_at is null and c_sbms.collection_id = #{c_id}
        )
      SQL
      collection_filter = 'where c_s.id is not null or c_sbms.id is not null'
    else
      order = "position(','||r_s.reaction_id::text||',' in '(,#{r_ids},)')"
      selection = "r_s.reaction_id in (#{r_ids}) and"
      reaction_filter = "and reaction_id in (#{r_ids})"
      collection_join = ''
      collection_filter = ''
    end

    <<~SQL
      select
      s_dl.s_id, s_dl.ts, s_dl.co_id, s_dl.shared_id, s_dl.is_shared, s_dl.pl, s_dl.dl_s, s_dl.dl_r
      , s.source_type
      , res.residue_type, s.molfile_version, s.decoupled, s.molecular_mass as "molecular mass (decoupled)", s.sum_formula as "sum formula (decoupled)"
      , s.stereo->>'abs' as "stereo_abs", s.stereo->>'rel' as "stereo_rel"
      , cl.id as "sample uuid"
      , #{columns}
      , case
        when r_s.type = 'ReactionsStartingMaterialSample' then '1 starting mat'
        when r_s.type = 'ReactionsReactantSample' then '2 reactant'
        when r_s.type = 'ReactionsReactantSbmmSample' then '2 reactant'
        when r_s.type = 'ReactionsSolventSample' then '3 solvent'
        when r_s.type = 'ReactionsProductSample' then '4 product' end as "type"
      from (
        select
          s.id as s_id
          , 'sample'::text as source_type
          , s.is_top_secret as ts
          , min(collections.id) as co_id
          , min(collection_shares.id) as shared_id
          , bool_and(collections.shared) as is_shared
          , max(collection_shares.permission_level) as pl
          , max(collection_shares.sample_detail_level) dl_s
          , max(collection_shares.reaction_detail_level) dl_r
        from samples s
        inner join reactions_samples r_s on s.id = r_s.sample_id and r_s.deleted_at is null
        inner join collections_samples c_s on s.id = c_s.sample_id and c_s.deleted_at is null
        left join collections on (collections.id = c_s.collection_id and collections.user_id in (#{u_ids}))
        left join collection_shares on (
          collections.id = collection_shares.collection_id and collection_shares.shared_with_id in (#{u_ids})
        )
        where #{selection} s.deleted_at isnull and c_s.deleted_at isnull
          and (collections.id is not null or collection_shares.id is not null)
        group by s_id
        union all
        select
          sbms.id as s_id
          , 'sbmm'::text as source_type
          , false as ts
          , min(collections.id) as co_id
          , min(collection_shares.id) as shared_id
          , bool_and(collections.shared) as is_shared
          , max(collection_shares.permission_level) as pl
          , max(collection_shares.sequencebasedmacromoleculesample_detail_level) as dl_s
          , max(collection_shares.reaction_detail_level) as dl_r
        from sequence_based_macromolecule_samples sbms
        inner join reactions_reactant_sbmm_samples r_s on (
          sbms.id = r_s.sequence_based_macromolecule_sample_id and r_s.deleted_at is null
        )
        inner join collections_sequence_based_macromolecule_samples c_sbms on (
          sbms.id = c_sbms.sequence_based_macromolecule_sample_id and c_sbms.deleted_at is null
        )

        left join collections on (
          collections.id = c_sbms.collection_id and collections.user_id in (#{u_ids})
        )
        left join collection_shares on (
          collections.id = collection_shares.collection_id and collection_shares.shared_with_id in (#{u_ids})
        )
        where #{selection} sbms.deleted_at isnull and c_sbms.deleted_at isnull
          and (collections.id is not null or collection_shares.id is not null)
        group by s_id
      ) as s_dl
      inner join (
        select
          s.id::bigint as id
          , 'sample'::text as source_type
          , s.is_top_secret
          , s.external_label
          , s.name
          , s.target_amount_value
          , s.target_amount_unit
          , s.real_amount_value
          , s.real_amount_unit
          , s.description
          , s.molfile
          , s.purity
          , s.solvent
          , s.location
          , s.short_label
          , s.imported_readout
          , s.sample_svg_file
          , s.identifier
          , s.density
          , s.melting_point
          , s.boiling_point
          , s.created_at
          , s.updated_at
          , s.molecule_id
          , s.molecule_name_id
          , s.molarity_value
          , s.molarity_unit
          , s.dry_solvent
          , s.xref
          , s.decoupled
          , s.molecular_mass
          , s.sum_formula
          , s.molfile_version
          , s.stereo
          , s.sample_type
          , s.sample_details
          , s.height
          , s.width
          , s.length
          , s.diameter
          , s.storage_condition
          , s.material
          , s.cspi
          , s.shape
          , s.sieve_fraction
          , s.layer_thickness
          , s.liquid_medium
          , s.stabilizer
        from samples s
        union all
        select
          sbms.id as id
          , 'sbmm'::text as source_type
          , false as is_top_secret
          , sbms.external_label
          , sbms.name
          , null::float as target_amount_value
          , null::varchar as target_amount_unit
          , null::float as real_amount_value
          , null::varchar as real_amount_unit
          , null::text as description
          , null::bytea as molfile
          , sbms.purity
          , null::jsonb as solvent
          , null::varchar as location
          , sbms.short_label
          , null::varchar as imported_readout
          , null::varchar as sample_svg_file
          , null::varchar as identifier
          , null::float as density
          , null::numrange as melting_point
          , null::numrange as boiling_point
          , sbms.created_at
          , sbms.updated_at
          , null::integer as molecule_id
          , null::integer as molecule_name_id
          , sbms.molarity_value
          , sbms.molarity_unit
          , false as dry_solvent
          , '{}'::jsonb as xref
          , false as decoupled
          , null::float as molecular_mass
          , null::varchar as sum_formula
          , null::varchar as molfile_version
          , null::jsonb as stereo
          , 'SequenceBasedMacromolecule'::varchar as sample_type
          , '{}'::jsonb as sample_details
          , null::float as height
          , null::float as width
          , null::float as length
          , null::float as diameter
          , null::varchar as storage_condition
          , null::varchar as material
          , null::varchar as cspi
          , null::varchar as shape
          , null::varchar as sieve_fraction
          , null::varchar as layer_thickness
          , null::varchar as liquid_medium
          , null::varchar as stabilizer
        from sequence_based_macromolecule_samples sbms
      ) as s on s_dl.s_id = s.id and s_dl.source_type = s.source_type
      inner join (
        select
          r_s.sample_id::bigint as s_id
          , 'sample'::text as source_type
          , r_s.reaction_id
          , r_s.reference
          , r_s.equivalent
          , r_s.conversion_rate
          , r_s.position
          , r_s.type
        from reactions_samples r_s
        where r_s.deleted_at isnull #{reaction_filter}
        union all
        select
          r_s.sequence_based_macromolecule_sample_id as s_id
          , 'sbmm'::text as source_type
          , r_s.reaction_id
          , r_s.reference
          , r_s.equivalent
          , null::float as conversion_rate
          , r_s.position
          , 'ReactionsReactantSbmmSample'::varchar as type
        from reactions_reactant_sbmm_samples r_s
        left join sequence_based_macromolecule_samples sbms on (
          sbms.id = r_s.sequence_based_macromolecule_sample_id
        )
        where r_s.deleted_at isnull #{reaction_filter}
      ) as r_s on s.id = r_s.s_id and s.source_type = r_s.source_type
      inner join reactions r on r_s.reaction_id = r.id
      #{collection_join}
      left join molecules m on s.molecule_id = m.id
      left join molecule_names mn on s.molecule_name_id = mn.id
      left join residues res on s.source_type = 'sample' and res.sample_id = s.id
      left join code_logs cl on (
        (s.source_type = 'sample' and cl.source = 'sample' and cl.source_id = s.id)
        or (
          s.source_type = 'sbmm'
          and cl.source = 'sequence_based_macromolecule_sample'
          and cl.source_id = s.id
        )
      )
      #{collection_filter}
      order by #{order}, "type" asc, r_s.position asc;
    SQL
  end

  # desc: returns hash of allowed tables and associated columns
  # to be queried for export.
  # { table_name:
  #     column_name: ['abbr.column_name', 'alt column_name', min_detail_level]
  #   ...
  EXP_MAP_ATTR =
    # commented out lines are blacklisted attributes
    {
      sample: {
        external_label: ['s."external_label"', '"sample external label"', 0],
        name: ['s."name"', '"sample name"', 0],
        cas: ['s.xref', '"cas"', 0],
        target_amount_value: ['s.target_amount_value', '"target amount"', 0],
        target_amount_unit: ['s.target_amount_unit', '"target unit"', 0],
        real_amount_value: ['s.real_amount_value', '"real amount"', 0],
        real_amount_unit: ['s.real_amount_unit', '"real unit"', 0],
        description: ['s.description', '"description"', 0],
        molfile: ["encode(s.molfile, 'escape')", 'molfile', 1],
        purity: ['s.purity', '"purity"', 0],
        solvent: ['s.solvent', '"solvent"', 0],
        # impurities: ['s.impurities', nil, 0],
        location: ['s.location', '"location"', 0],
        is_top_secret: ['s.is_top_secret', '"secret"', 10],
        # ancestry: ['s.ancestry', nil, 10],
        short_label: ['s.short_label', '"short label"', 0],
        imported_readout: ['s.imported_readout', '"sample readout"', 10],
        sample_svg_file: ['s.sample_svg_file', 'image', 1],
        molecule_svg_file: ['m.molecule_svg_file', 'm_image', 1],
        identifier: ['s.identifier', nil, 1],
        density: ['s.density', '"density"', 0],
        melting_point: ['s.melting_point', '"melting pt"', 0],
        boiling_point: ['s.boiling_point', '"boiling pt"', 0],
        created_at: ['s.created_at', '"created at"', 0],
        updated_at: ['s.updated_at', '"updated_at"', 0],
        # deleted_at: ['wp.deleted_at', nil, 10],
        molecule_name: ['mn."name"', '"molecule name"', 1],
        molarity_value: ['s."molarity_value"', '"molarity_value"', 0],
        molarity_unit: ['s."molarity_unit"', '"molarity_unit"', 0],
        dry_solvent: ['s."dry_solvent"', '"dry_solvent"', 0],
        flash_point: ['s."flash_point"', '"flash point"', 0],
        refractive_index: ['s."refractive_index"', '"refractive index"', 0],
        inventory_label: ['s."inventory_label"', '"inventory label"', 0],
        solubility: ['s."solubility"', '"solubility"', 0],
        color: ["s.xref->>'color'", '"color"', 0],
        form: ['s."form"', '"form"', 0],
        height: [
          "COALESCE(trim_scale(s.height::numeric)::text, s.sample_details->>'height', s.xref->>'height')",
          '"height"', 0
        ],
        height_unit: ["s.sample_details->>'height_unit'", '"height unit"', 0],
        width: [
          "COALESCE(trim_scale(s.width::numeric)::text, s.sample_details->>'width', s.xref->>'width')",
          '"width"', 0
        ],
        width_unit: ["s.sample_details->>'width_unit'", '"width unit"', 0],
        length: [
          "COALESCE(trim_scale(s.length::numeric)::text, s.sample_details->>'length', s.xref->>'length')",
          '"length"', 0
        ],
        length_unit: ["s.sample_details->>'length_unit'", '"length unit"', 0],
        diameter: [
          "COALESCE(trim_scale(s.diameter::numeric)::text, s.sample_details->>'diameter', s.xref->>'diameter')",
          '"diameter"', 0
        ],
        diameter_unit: ["s.sample_details->>'diameter_unit'", '"diameter unit"', 0],
        storage_condition: [
          "COALESCE(s.storage_condition, s.sample_details->>'storage_condition', s.xref->>'storage_condition')",
          '"storage condition"', 0
        ],
        state: ["s.xref->>'physical_state'", '"state"', 0],
        material: ["COALESCE(s.material, s.sample_details->>'material', s.xref->>'material')", '"material"', 0],
        cspi: ["COALESCE(s.cspi, s.sample_details->>'cspi', s.xref->>'cspi')", '"cspi"', 0],
        cspi_unit: ["s.sample_details->>'cspi_unit'", '"cspi unit"', 0],
        particle_size: [
          "s.xref->>'particle_size'",
          '"particle size"', 0
        ],
        particle_size_unit: ["s.sample_details->>'particle_size_unit'", '"particle size unit"', 0],
        shape: ["COALESCE(s.shape, s.sample_details->>'shape', s.xref->>'shape')", '"shape"', 0],
        sieve_fraction: [
          "COALESCE(s.sieve_fraction, s.sample_details->>'sieve_fraction', s.xref->>'sieve_fraction')",
          '"sieve fraction"', 0
        ],
        sieve_fraction_unit: ["s.sample_details->>'sieve_fraction_unit'", '"sieve fraction unit"', 0],
        layer_thickness: [
          "COALESCE(s.layer_thickness, s.sample_details->>'layer_thickness', s.xref->>'layer_thickness')",
          '"layer thickness"', 0
        ],
        layer_thickness_unit: ["s.sample_details->>'layer_thickness_unit'", '"layer thickness unit"', 0],
        liquid_medium: [
          "COALESCE(s.liquid_medium, s.sample_details->>'liquid_medium', s.xref->>'liquid_medium')",
          '"liquid medium"', 0
        ],
        stabilizer: [
          "COALESCE(s.stabilizer, s.sample_details->>'stabilizer', s.xref->>'stabilizer')",
          '"stabilizer"', 0
        ],
        residue_type: ['res.residue_type', '"residue_type"', 1],
        polymer_type: ["res.custom_info->>'polymer_type'", '"polymer_type"', 1],
      },
      sample_id: {
        external_label: ['s.external_label', '"sample external label"', 0],
        name: ['s."name"', '"sample name"', 0],
        short_label: ['s.short_label', '"short label"', 0],
        sample_type: ['s."sample_type"', '"sample type"', 0],
        # molecule_name: ['mn."name"', '"molecule name"', 1]
      },
      molecule: {
        cano_smiles: ['m.cano_smiles', '"canonical smiles"', 10],
        sum_formular: ['m.sum_formular', '"sum formula"', 10],
        inchistring: ['m.inchistring', 'inchistring', 10],
        molecular_weight: ['m.molecular_weight', '"MW"', 0],
        inchikey: ['m.inchikey', '"InChI"', 10],
      },
      wellplate: {
        name: ['wp."name"', '"wellplate name"', 10],
        size: ['wp.size', nil, 10],
        description: ['wp.description', '"wp description"', 10],
        created_at: ['wp.created_at', '"wp created at"', 10],
        updated_at: ['wp.updated_at', '"wp updated at"', 10],
        # deleted_at: ['wp.deleted_at', nil],
        # well:
        # id: ['w.id', nil, 10],
        # sample_id: ['w.sample_id', nil, 10],
        # wellplate_id: ['w.wellplate_id', nil, 10],
        position_x: ['w.position_x', '"well x"', 10],
        position_y: ['w.position_y', '"well y"', 10],
        # created_at: ['w.created_at', nil, 10],
        # updated_at: ['w.updated_at', nil, 10],
        readouts: ['w.readouts', '"well readouts"', 10],
        additive: ['w.additive', nil, 10],
        # deleted_at: ['w.deleted_at', nil, 10],
      },
      reaction: {
        # id: ['r.id', nil, 10],
        name: ['r."name"', '"r name"', 10],
        # created_at: ['r.created', nil, 10],
        # updated_at: ['r.updated', nil, 10],
        # description: ['r.description', nil, 10],
        # timestamp_start: ['r.timestamp', nil, 10],
        # timestamp_stop: ['r.timestamp', nil, 10],
        # observation: ['r.observation', nil, 10],
        # purification: ['r.purification', nil, 10],
        # dangerous_products: ['r.dangerous', nil, 10],
        # tlc_solvents: ['r.tlc_solvents', nil, 10],
        # tlc_description: ['r.tlc_description', nil, 10],
        # rf_value: ['r.rf_value', nil, 10],
        # temperature: ['r.temperature', nil, 10],
        # status: ['r.status', nil, 10],
        # reaction_svg_file: ['r.reaction', nil, 10],
        # solvent: ['r.solvent', nil, 10],
        # deleted_at: ['r.deleted', nil, 10],
        short_label: ['r.short_label', '"r short label"', 10],
        # created_by: ['r.created', ni, 10l]
        # reactions_sample:
        equivalent: ['r_s.equivalent', '"r eq"', 10],
        reference: ['r_s.reference', '"r ref"', 10],
        conversion_rate: ['r_s.conversion_rate', '"r conversion rate"', 10],
      },
      analysis: {
        name: ['anac."name"', '"name"', 10],
        description: ['anac.description', '"description"', 10],
        kind: ['anac.extended_metadata->\'kind\'', '"kind"', 10],
        content: ['anac.extended_metadata->\'content\'', '"content"', 10],
        status: ['anac.extended_metadata->\'status\'', '"status"', 10],
      },
      dataset: {
        name: ['datc."name"', '"dataset name"', 10],
        description: ['datc.description', '"dataset description"', 10],
        instrument: ['datc.extended_metadata->\'instrument\'', '"instrument"', 10],
      },
      attachment: {
        filename: ['att.filename', '"filename"', 10],
        checksum: ['att.checksum', '"checksum"', 10],
      },
    }.freeze

  def custom_column_query(table, col, selection, user_id, attrs)
    column_map = {
      # Use samples table alias `s.id` for functions that operate on sample IDs.
      # This works across all export queries, including components exports
      # where `s_id` is not selected.
      'user_labels' => "labels_by_user_sample(#{user_id}, s.id) as user_labels",
      'literature' => "literatures_by_element('Sample', s.id) as literatures",
      'cas' => "s.xref->>'cas' as cas",
      'inventory_label' => "s.xref->>'inventory_label' as \"inventory label\"",
      'refractive_index' => "s.xref->>'refractive_index' as refractive_index",
      'flash_point' => "s.xref->>'flash_point' as flash_point",
      'solubility' => "s.xref->>'solubility' as solubility",
      'form' => "s.xref->>'form' as form",
    }

    if column_map[col]
      selection << column_map[col]
    elsif (s = attrs[table][col.to_sym])
      selection << "#{s[1] && s[0]} as #{s[1] || s[0]}"
    end
  end

  def build_column_query(sel, user_id = 0, attrs = EXP_MAP_ATTR)
    selection = []
    # 'name' is required so the export can filter for HierarchicalMaterial components
    composition_table_properties = %w[name source molar_mass molecule_id weight_ratio_exp template_category].freeze
    attrs.each_key do |table|
      sel.symbolize_keys.fetch(table, []).each do |col|
        custom_column_query(table, col, selection, user_id, attrs)
      end
    end

    selection = Export::ExportChemicals.build_chemical_column_query(selection, sel) if sel[:chemicals].present?

    if sel[:components].present?
      # A new array: sel[:components] is the request's own list, which also sets the components sheet's columns.
      if sel[:components].include?('composition_table')
        sel = sel.merge(components: sel[:components] | composition_table_properties)
      end
      return Export::ExportComponents.build_component_column_query(selection, sel)
    end

    sel[:chemicals].present? ? selection : selection.join(',')
  end

  def filter_column_selection(table, columns = params[:columns])
    case table.to_sym
    when :sample
      columns.slice(:sample, :molecule)
    when :reaction
      columns.slice(:sample, :molecule, :reaction)
    when :wellplate
      columns.slice(:sample, :molecule, :wellplate)
    when :sample_analyses
      # FIXME: slice analyses + process properly
      columns.slice(:analyses).merge(sample_id: params[:columns][:sample])
    # TODO: reaction analyses data
    # when :reaction_analyses
    #  columns.slice(:analysis).merge(reaction_id: params[:columns][:reaction])
    when :sample_chemicals
      columns.slice(:chemicals, :sample, :molecule)
    when :sample_components
      columns.slice(:components, :sample, :molecule)
    else
      {}
    end
  end

  def force_molfile_selection
    sample_params = params[:columns][:sample]
    return unless sample_params.nil? || sample_params.exclude?(:molfile)

    params[:columns][:sample] = (sample_params || []) + [:molfile]
  end

  DEFAULT_COLUMNS_WELLPLATE = {
    sample: %i[
      sample_svg_file
      molecule_svg_file
      external_label
      name
      target_amount_value
      target_amount_unit
      real_amount_value
      real_amount_unit
      purity
      solvent
      short_label
      molecule_name
    ],
    molecule: %i[
      cano_smiles
      sum_formular
      inchistring
      molecular_weight
    ],
    wellplate: %i[
      name
      position_x
      position_y
      readouts
    ],
  }.freeze

  DEFAULT_COLUMNS_REACTION = {
    reaction: %i[
      name
      short_label
      equivalent
      reference
      type
      conversion_rate
    ],
    sample: %i[
      sample_svg_file
      molecule_svg_file
      external_label
      name
      short_label
      target_amount_value
      target_amount_unit
      real_amount_value
      real_amount_unit
      purity
      solvent
      molecule_name
    ],
    molecule: %i[
      cano_smiles
      sum_formular
      inchistring
      molecular_weight
    ],
  }.freeze

  def default_columns_reaction
    DEFAULT_COLUMNS_REACTION
  end

  def default_columns_wellplate
    DEFAULT_COLUMNS_WELLPLATE
  end
end
# rubocop:enable Metrics/ModuleLength, Metrics/MethodLength, Metrics/CyclomaticComplexity, Metrics/PerceivedComplexity
