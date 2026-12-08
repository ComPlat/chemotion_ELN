# == Schema Information
#
# Table name: ols_terms
#
#  id               :integer          not null, primary key
#  ancestry         :string           default("/"), not null
#  desc             :string
#  is_enabled       :boolean          default(TRUE)
#  label            :string
#  metadata         :jsonb
#  owl_name         :string
#  synonym          :string
#  synonyms         :jsonb
#  created_at       :datetime         not null
#  updated_at       :datetime         not null
#  ancestry_term_id :string
#  term_id          :string
#
# Indexes
#
#  index_ols_terms_on_ancestry              (ancestry)
#  index_ols_terms_on_owl_name_and_term_id  (owl_name,term_id) UNIQUE
#

class OlsTerm < ApplicationRecord
  has_ancestry

  # Raised by {.import_owl} for a file it cannot import.
  class InvalidOwlError < StandardError; end

  NODE_RECENTLY_SELECTED = {
    title: '-- Recently selected --', selectable: false, children: [], value: 'recently selected'
  }.freeze

  # Short synonyms of the CHMO terms offered as quick picks in OlsComponent.js, set on
  # import so that a term picked from the tree gets the same value as the quick pick.
  # Recent CHMO releases list some of these abbreviations as related synonyms only.
  CHMO_SYNONYMS = {
    'CHMO:0000595' => '13C NMR',
    'CHMO:0001009' => 'HPLC',
    'CHMO:0000630' => 'IR',
    'CHMO:0000156' => 'XRD',
  }.freeze

  # The CHMO branch the term pickers offer: every CHMO term outside it is disabled on import,
  # except {CHMO_PICKER_EXTRA_TERMS}. CHMO also declares CHEBI, UBERON and COB classes
  # without a parent (molecular entity, anatomical entity, characteristic, ...), which would
  # otherwise show up as top-level analysis kinds.
  CHMO_PICKER_BRANCH = 'BFO:0000015'.freeze # process

  # BFO upper-level terms disabled on their own on import, so the term pickers start at their
  # subclasses: entity, occurrent, and the BFO subclasses of process (history, process profile).
  UPPER_LEVEL_TERMS = %w[BFO:0000001 BFO:0000003 BFO:0000182 BFO:0000144].freeze

  # CHMO terms kept enabled on their own, outside {CHMO_PICKER_BRANCH}: the top-level entries
  # of earlier default files (assay output, continuant fiat boundary, electrochemical cell,
  # electrode) with the children those files listed. Each enabled term is listed under its
  # nearest enabled ancestor, so they keep that place. A snapshot: later subclasses of these
  # terms stay disabled until an admin enables them.
  CHMO_PICKER_EXTRA_TERMS = %w[
    CHMO:0000793 CHMO:0002934
    BFO:0000140 CHMO:0002349 CHMO:0002350
    CHMO:0002351 CHMO:0002929 CHMO:0002930
    CHMO:0002344 CHMO:0002931 CHMO:0002932
  ].freeze

  class << self
    # rubocop:disable Lint/PercentStringArray
    # NB: quoted "desc" to avoid conflict reserved word in SQL
    COLUMNS = %w[
      owl_name
      term_id
      ancestry_term_id
      label
      synonym
      synonyms
      "desc"
      metadata
      created_at
      updated_at
    ].freeze
    # rubocop:enable Lint/PercentStringArray

    SQL_BULK_INSERT = <<~SQL
      INSERT  INTO ols_terms (#{COLUMNS.join(',')}) VALUES
    SQL

    SQL_BULK_SWITCH = <<~SQL
      UPDATE ols_terms SET is_enabled = ? WHERE id in (?)
    SQL

    BULK_INSERT_STRING_SIZE = SQL_BULK_INSERT.size

    INSERT_VALUE_QUESTION_MARKS =  "(#{Array.new(COLUMNS.size){'?'}.join(',')})"

    SQL_BULK_DELETE = <<~SQL
      DELETE FROM ols_terms WHERE owl_name = ?
    SQL

    SQL_BULK_INSERT_SANITIZE = "#{SQL_BULK_INSERT} #{INSERT_VALUE_QUESTION_MARKS}"

    SQL_REBUILD_ANCESTRY = <<~SQL.squish
      WITH RECURSIVE terms AS (
        SELECT id, term_id, ancestry_term_id FROM ols_terms WHERE owl_name = :owl_name
      ), tree AS (
        SELECT t.id, t.term_id, '/'::text AS path
        FROM terms t
        WHERE NOT EXISTS (SELECT 1 FROM terms p WHERE p.term_id = t.ancestry_term_id)
        UNION ALL
        SELECT c.id, c.term_id, tree.path || tree.id || '/'
        FROM terms c JOIN tree ON c.ancestry_term_id = tree.term_id
      )
      UPDATE ols_terms o SET ancestry = coalesce(tree.path, '/')
      FROM terms LEFT JOIN tree ON tree.id = terms.id
      WHERE o.id = terms.id AND o.ancestry IS DISTINCT FROM coalesce(tree.path, '/')
    SQL

    def delete_owl_by_name(owl_name)
      delete_sql =  sanitize_sql([ SQL_BULK_DELETE, owl_name])
      ApplicationRecord.connection.exec_query(delete_sql)
    end

    # Replaces the terms of +owl_name+ with the classes of an OWL file and applies the
    # post-import defaults:
    # - the BFO:0000002 (continuant) branch is disabled;
    # - the upper-level terms ({UPPER_LEVEL_TERMS}) are disabled on their own, so the term
    #   pickers start at their subclasses (e.g. process);
    # - CHMO keeps only its process branch and a few earlier top-level terms enabled
    #   ({CHMO_PICKER_BRANCH}, {CHMO_PICKER_EXTRA_TERMS});
    # - the CHMO quick-pick terms get their short synonyms ({CHMO_SYNONYMS}).
    #
    # The file is parsed before anything is deleted, and the replacement runs in one
    # transaction: a file that cannot be read, or a failed insert, leaves the current terms
    # in place.
    #
    # @param owl_name [String] ontology name, e.g. +chmo+
    # @param file_path [String] path to the OWL (RDF/XML) file
    # @raise [InvalidOwlError] if the file is not RDF/XML or has no OWL classes
    # @return [void]
    def import_owl(owl_name, file_path)
      nodes, version_info = parse_owl(file_path)
      transaction do
        delete_owl_by_name(owl_name)
        create_from_owl(owl_name, nodes, version_info)
        apply_import_defaults(owl_name)
      end
    end

    # @param file_path [String] path to an OWL (RDF/XML) file
    # @raise [InvalidOwlError] if the file is not well-formed XML or has no +owl:Class+
    # @return [Array(Array<Hash>, Hash)] the unique +owl:Class+ elements and the
    #   +owl:Ontology+ element, parsed with +Hash.from_xml+
    def parse_owl(file_path)
      xml = File.open(file_path) { |file| Nokogiri::XML(file, &:strict) }
      rdf = Hash.from_xml(xml.to_xml).as_json['RDF'] if xml.root
      raise InvalidOwlError, 'not an OWL file in RDF/XML format' unless rdf.is_a?(Hash)
      raise InvalidOwlError, 'the OWL file has no classes' if rdf['Class'].blank?

      [unique_term_nodes(Array.wrap(rdf['Class'])), rdf['Ontology']]
    rescue Nokogiri::XML::SyntaxError => e
      raise InvalidOwlError, "not an OWL file in RDF/XML format (#{e.message})"
    end

    # Inserts the terms of parsed +owl:Class+ elements and builds their ancestry.
    def create_from_owl(owl_name, nodes, version_info)
      replacements = obsolete_replacements(nodes)
      nodes.each_slice(100) do |slice|
        create_from_owl_nodes(slice, owl_name, version_info: version_info, replacements: replacements)
      end
      rebuilt_ancestry_by_owl_name(owl_name)
    end

    def apply_import_defaults(owl_name)
      disable_branch_by(owl_name: owl_name, term_id: 'BFO:0000002')
      disable_by_ids(where(owl_name: owl_name, term_id: UPPER_LEVEL_TERMS).pluck(:id))
      return unless owl_name == 'chmo'

      restrict_to_branch(owl_name, CHMO_PICKER_BRANCH, keep: CHMO_PICKER_EXTRA_TERMS)
      CHMO_SYNONYMS.each { |term_id, synonym| find_by(owl_name: owl_name, term_id: term_id)&.update!(synonym: synonym) }
    end

    # Disables every term of +owl_name+ outside the subtree of +term_id+, and enables the
    # terms listed in +keep+ that lie outside it, each on its own. Terms inside the subtree
    # keep their state. Does nothing (and logs a warning) if the ontology has no +term_id+,
    # so an unexpected release is not emptied.
    #
    # @param owl_name [String] ontology name, e.g. +chmo+
    # @param term_id [String] root of the branch to keep, e.g. +BFO:0000015+
    # @param keep [Array<String>] term ids outside the branch to enable
    # @return [void]
    def restrict_to_branch(owl_name, term_id, keep: [])
      root = find_by(owl_name: owl_name, term_id: term_id)
      unless root
        Rails.logger.warn("OLS import: #{owl_name} has no #{term_id}, all its roots stay enabled")
        return
      end

      terms = where(owl_name: owl_name)
      branch_ids = [root.id] + root.descendant_ids
      keep_ids = terms.where(term_id: keep).where.not(id: branch_ids).pluck(:id)
      disable_by_ids(terms.where.not(id: branch_ids + keep_ids).pluck(:id))
      enable_by_ids(keep_ids)
    end

    # bulk insert from a slice of owl nodes
    #
    # @param replacements [Hash{String => String}] obsolete term id => replacing term id,
    #   applied to parent links (see {#obsolete_replacements})
    def create_from_owl_nodes(nodes, owl_name, version_info: {}, replacements: {})
      values = []
      created_at = Time.now

      # compile sanitized values
      nodes.each do |node|
        next if (term_id = node_term_id(node)).nil? || node['deprecated'] == 'true' || node['label'].blank?

        subClassTermId = replaced_term_id(extract_subclass_term_id_from_node(node), replacements)

        if (synonyms = node['hasExactSynonym'].presence)
          if synonyms.is_a?(String)
            synonym = synonyms
            synonyms = [synonyms]
          else # synonyms.is_a?(Array)
            synonym = synonyms.min_by(&:length)
          end
        end
        label = node['label'].is_a?(String)? node['label'] : node['label'][0]
        # to correspond in order to SQL_BULK_INSERT listed columns
        value = [
          owl_name,
          term_id,
          subClassTermId,
          node['label'].is_a?(String)? node['label'] : node['label'].join(' - '), #[0],
          synonym,
          synonyms.nil? ? nil : synonyms.to_json,
          node['IAO_0000115'].is_a?(Array)? node['IAO_0000115'].join(' - ') : node['IAO_0000115'],
          { "klass": node, "version": version_info }.to_json,
          created_at,
          created_at
        ]
        next unless value.compact.present?
        values <<  sanitize_sql([SQL_BULK_INSERT_SANITIZE] + value)[BULK_INSERT_STRING_SIZE..-1]
      end
      ApplicationRecord.connection.exec_query("#{SQL_BULK_INSERT} #{values.join(',')}") if values.present?
    end

    # Sets every term's +ancestry+ to its full materialized_path2 path ("/root/…/parent/")
    # from the +ancestry_term_id+ links, whatever the order the terms were imported in.
    #
    # A term whose parent is not in the ontology is a root. Each term has a single parent,
    # so the recursion from the roots cannot loop; terms on a cycle are never reached and
    # become roots as well.
    #
    # @param owl_name [String] ontology name, e.g. +chmo+
    # @return [Integer] number of terms whose ancestry changed
    def rebuilt_ancestry_by_owl_name(owl_name)
      connection.exec_update(sanitize_sql([SQL_REBUILD_ANCESTRY, { owl_name: owl_name }]))
    end

    def disable_branch_by(owl_name:, term_id:)
      node = find_by(owl_name: owl_name, term_id: term_id)
      return unless node

      node_ids = [node.id] + node.descendants.pluck(:id)
      disable_by_ids(node_ids)
    end

    def disable_by_ids(ids)
      switch_by_ids(ids, false)
    end

    def enable_by_ids(ids)
      switch_by_ids(ids, true)
    end

    def switch_by_ids(ids, bool = false)
      ids = [ids].flatten
      sanitized_sql = sanitize_sql([SQL_BULK_SWITCH, bool, ids])
      ApplicationRecord.connection.exec_query(sanitized_sql)
    end

    private

    # The term id of an OWL class: the id encoded in its OBO class IRI
    # (+http://purl.obolibrary.org/obo/BFO_0000002+ gives +BFO:0000002+), the same mapping
    # {#extract_subclass_term_id_from_node} applies to parent links; for other IRIs, its
    # +oboInOwl:id+. The IRI wins because it is the class identifier: classes imported from
    # other ontologies (BFO, OBI, IAO, ...) often carry no +oboInOwl:id+, and an annotation
    # can be wrong. A class with neither, in a hash-namespace ontology such as BAO
    # (+http://www.bioassayontology.org/bao#BAO_0000015+), takes the id in the IRI fragment.
    #
    # @param node [Hash] an +owl:Class+ element parsed with +Hash.from_xml+
    # @return [String, nil] +nil+ for a class without any of them
    def node_term_id(node)
      iri = node['rdf:about'].to_s
      return iri.split('/').last.tr('_', ':') if iri.match?(%r{/obo/[A-Za-z]+_\w+\z})

      node['id'].presence || iri[/#([A-Za-z]+_\w+)\z/, 1]&.tr('_', ':')
    end

    # Maps each deprecated class that names its successor ("term replaced by",
    # +IAO:0100001+) to that successor. Deprecated classes are not imported, so without
    # this their subclasses would become roots.
    #
    # @param nodes [Array<Hash>] +owl:Class+ elements parsed with +Hash.from_xml+
    # @return [Hash{String => String}] obsolete term id => replacing term id
    def obsolete_replacements(nodes)
      nodes.each_with_object({}) do |node, map|
        next unless node['deprecated'] == 'true' && (term_id = node_term_id(node))

        successor = node['IAO_0100001']
        successor = successor['rdf:resource'] if successor.is_a?(Hash)
        map[term_id] = term_id_from_iri(successor) if successor.is_a?(String)
      end
    end

    # Follows +replacements+ from +term_id+ to a term that is not replaced; stops on a loop.
    def replaced_term_id(term_id, replacements)
      seen = Set.new
      term_id = replacements[term_id] while replacements.key?(term_id) && seen.add?(term_id)
      term_id
    end

    # Keeps one class per term id, so an OWL file that declares an id twice still imports:
    # the first labelled, non-deprecated declaration, else the first one.
    def unique_term_nodes(nodes)
      nodes.group_by { |node| node_term_id(node) }.flat_map do |term_id, same|
        next same if term_id.nil?

        Rails.logger.warn("OLS import: #{term_id} declared #{same.size} times, keeping the first") if same.size > 1
        same.find { |node| importable_node?(node) } || same.first
      end
    end

    # A labelled, non-deprecated class.
    def importable_node?(node)
      node['label'].present? && node['deprecated'] != 'true'
    end

    # The term id of the first named parent class (+rdfs:subClassOf rdf:resource+);
    # anonymous parents such as restrictions are skipped.
    def extract_subclass_term_id_from_node(node)
      parents = Array.wrap(node['subClassOf']).grep(Hash)
      parent_iri = parents.find { |parent| parent['rdf:resource'].present? }&.fetch('rdf:resource')
      parent_iri ||= equivalent_class_parent_iri(node)

      term_id_from_iri(parent_iri)
    end

    # RXNO:0000024 encodes its parent in an equivalent-class intersection.
    def equivalent_class_parent_iri(node)
      entries = [node]
      %w[equivalentClass Class intersectionOf Description].each do |element|
        entries = entries.grep(Hash).flat_map { |entry| Array.wrap(entry[element]) }
      end
      description = entries.grep(Hash).find do |entry|
        iri = entry['rdf:about']
        iri.is_a?(String) && iri.present?
      end
      description&.fetch('rdf:about')
    end

    # +http://purl.obolibrary.org/obo/CHMO_0000595+ and
    # +http://www.bioassayontology.org/bao#BAO_0000015+ give +CHMO:0000595+ and +BAO:0000015+.
    def term_id_from_iri(iri)
      return nil if iri.blank?

      iri.to_s.split(%r{[/#]}).last&.tr('_', ':')
    end
  end
end
