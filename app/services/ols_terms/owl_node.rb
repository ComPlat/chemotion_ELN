# frozen_string_literal: true

module OlsTerms
  # Reads term ids and parent links from +owl:Class+ elements parsed with +Hash.from_xml+,
  # as {OlsTerm.import_owl} imports them.
  module OwlNode
    OBO_CLASS_IRI = %r{/obo/[A-Za-z]+_\w+\z}.freeze
    HASH_CLASS_IRI = /#([A-Za-z]+_\w+)\z/.freeze

    module_function

    # The term id of an OWL class: the id encoded in its class IRI, else its +oboInOwl:id+.
    #
    # The IRI wins because it is the class identifier, and parent links are resolved from
    # IRIs too ({.parent_term_id}): classes imported from other ontologies (BFO, OBI, IAO, ...)
    # often carry no +oboInOwl:id+, and an annotation can be wrong. Both OBO IRIs
    # (+http://purl.obolibrary.org/obo/BFO_0000002+ gives +BFO:0000002+) and hash-namespace
    # IRIs (+http://www.bioassayontology.org/bao#BAO_0000015+ gives +BAO:0000015+) count.
    #
    # @param node [Hash] an +owl:Class+ element
    # @return [String, nil] +nil+ for a class with neither
    def term_id(node)
      iri = node['rdf:about'].to_s
      return iri.split('/').last.tr('_', ':') if iri.match?(OBO_CLASS_IRI)

      iri[HASH_CLASS_IRI, 1]&.tr('_', ':') || node['id'].presence
    end

    # A labelled, non-deprecated class.
    #
    # @param node [Hash] an +owl:Class+ element
    # @return [Boolean]
    def importable?(node)
      node['label'].present? && node['deprecated'] != 'true'
    end

    # The declaration to import when an OWL file declares a class several times: the first
    # labelled, non-deprecated one that names a parent, else the first labelled,
    # non-deprecated one, else the first one. A concatenation of ontology modules can declare
    # a class as a labelled stub before the declaration that carries its parent.
    #
    # @param declarations [Array<Hash>] +owl:Class+ elements with the same term id
    # @return [Hash]
    def preferred(declarations)
      eligible = declarations.select { |node| importable?(node) }
      eligible.find { |node| parent_term_id(node) } || eligible.first || declarations.first
    end

    # The term id of the first named parent class (+rdfs:subClassOf rdf:resource+);
    # anonymous parents such as restrictions are skipped. Falls back to the parent named in
    # an equivalent-class intersection (RXNO:0000024 encodes its parent that way).
    #
    # @param node [Hash] an +owl:Class+ element
    # @return [String, nil] +nil+ for a class without a named parent
    def parent_term_id(node)
      parents = Array.wrap(node['subClassOf']).grep(Hash)
      parent_iri = parents.find { |parent| parent['rdf:resource'].present? }&.fetch('rdf:resource')
      parent_iri ||= equivalent_class_parent_iri(node)

      term_id_from_iri(parent_iri)
    end

    # @param node [Hash] an +owl:Class+ element
    # @return [String, nil] the +rdf:about+ of the first named +rdf:Description+ in an
    #   +owl:equivalentClass+ intersection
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
    #
    # @param iri [String, nil]
    # @return [String, nil]
    def term_id_from_iri(iri)
      return nil if iri.blank?

      iri.to_s.split(%r{[/#]}).last&.tr('_', ':')
    end
  end
end
