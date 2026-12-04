# frozen_string_literal: true

require 'rails_helper'
require 'tempfile'

RSpec.describe OlsTerm do
  describe '.import_and_create_ols_from_file_path' do
    before do
      described_class.import_and_create_ols_from_file_path('bao', Rails.root.join('spec/fixtures/ontologies/bao.owl'))
    end

    it 'imports labelled, non-deprecated BAO classes identified by their fragment IRIs' do
      expect(described_class.where(owl_name: 'bao').pluck(:term_id))
        .to contain_exactly('BAO:0002753', 'BAO:0000001', 'BAO:0000002')
    end

    it 'preserves definitions, synonyms and version metadata' do
      term = described_class.find_by!(owl_name: 'bao', term_id: 'BAO:0002753')
      expect(term.desc).to eq('A method component of an assay.')
      expect(term.synonyms).to eq(['method component'])
      expect(term.metadata.dig('version', 'versionInfo')).to eq('test fixture')
    end

    it 'builds the hierarchy through named parents, skipping OWL restrictions' do
      term = described_class.find_by!(owl_name: 'bao', term_id: 'BAO:0000002')
      expect(term.ancestors.pluck(:term_id)).to eq(['BAO:0002753', 'BAO:0000001'])
      expect(term.synonyms).to be_nil
    end
  end

  describe '.import_and_create_ols_from_file_path with duplicate declarations' do
    it 'keeps the first eligible declaration when a duplicate is in a later batch' do
      first_declaration = <<~XML
        <owl:Class rdf:about="http://www.bioassayontology.org/bao#BAO_0000001">
          <rdfs:label>first declaration</rdfs:label>
        </owl:Class>
      XML
      classes = [first_declaration] + Array.new(99, '<owl:Class rdf:about="http://example.org/unused"/>')
      classes << first_declaration.sub('first declaration', 'later declaration')
      xml = <<~XML
        <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
                 xmlns:rdfs="http://www.w3.org/2000/01/rdf-schema#"
                 xmlns:owl="http://www.w3.org/2002/07/owl#">
          <owl:Ontology rdf:about="http://www.bioassayontology.org/bao/bao_complete.owl"/>
          #{classes.join}
        </rdf:RDF>
      XML

      Tempfile.create(['bao_duplicates', '.owl']) do |file|
        file.write(xml)
        file.flush
        described_class.import_and_create_ols_from_file_path('bao', file.path)
      end

      expect(described_class.where(owl_name: 'bao').pluck(:term_id, :label))
        .to eq([['BAO:0000001', 'first declaration']])
    end
  end

  describe '.import_and_create_ols_from_file_path with equivalent-class parents' do
    before do
      described_class.import_and_create_ols_from_file_path(
        'rxno',
        Rails.root.join('spec/fixtures/ontologies/rxno_equivalent_classes.owl'),
      )
    end

    {
      'RXNO:0000024' => 'a single equivalent class',
      'RXNO:0000025' => 'repeated equivalent classes',
      'RXNO:0000026' => 'repeated descriptions',
      'RXNO:0000027' => 'mixed and repeated elements at every level',
    }.each do |term_id, structure|
      it "selects the first named parent from #{structure}" do
        term = described_class.find_by!(owl_name: 'rxno', term_id: term_id)

        expect(term.ancestry_term_id).to eq('RXNO:0000001')
        expect(term.parent.term_id).to eq('RXNO:0000001')
      end
    end

    it 'prefers a direct named parent over equivalent-class parents' do
      term = described_class.find_by!(owl_name: 'rxno', term_id: 'RXNO:0000028')

      expect(term.ancestry_term_id).to eq('RXNO:0000002')
      expect(term.parent.term_id).to eq('RXNO:0000002')
    end

    it 'does not select IRIs nested inside OWL restrictions as parents' do
      term = described_class.find_by!(owl_name: 'rxno', term_id: 'RXNO:0000029')

      expect(term.ancestry_term_id).to be_nil
      expect(term).to be_root
    end

    it 'imports classes without parent elements as roots' do
      term = described_class.find_by!(owl_name: 'rxno', term_id: 'RXNO:0000030')

      expect(term.ancestry_term_id).to be_nil
      expect(term).to be_root
    end
  end

  describe '.rebuilt_ancestry_by_owl_name' do
    it 'reconstructs ancestry when a child is declared before its parent and grandparent' do
      described_class.import_and_create_ols_from_file_path(
        'bao',
        Rails.root.join('spec/fixtures/ontologies/bao_child_before_parent.owl'),
      )
      root = described_class.find_by!(owl_name: 'bao', term_id: 'BAO:0002753')
      parent = described_class.find_by!(owl_name: 'bao', term_id: 'BAO:0000001')
      child = described_class.find_by!(owl_name: 'bao', term_id: 'BAO:0000002')

      expect(child.ancestry).to eq("/#{root.id}/#{parent.id}/")
      expect(child.ancestors.pluck(:term_id)).to eq([root.term_id, parent.term_id])
      expect(parent.descendants.pluck(:term_id)).to eq([child.term_id])
    end
  end

  describe '.create_from_owl_nodes' do
    it 'keeps the first eligible BAO declaration and its parent, definition and metadata' do
      first_declaration = {
        'rdf:about' => 'http://www.bioassayontology.org/bao#BAO_0000001',
        'label' => 'first declaration',
        'IAO_0000115' => 'first definition',
        'subClassOf' => { 'rdf:resource' => 'http://www.bioassayontology.org/bao#BAO_0000002' },
      }
      later_declaration = first_declaration.merge(
        'label' => 'later declaration',
        'IAO_0000115' => 'later definition',
        'subClassOf' => { 'rdf:resource' => 'http://www.bioassayontology.org/bao#BAO_0000003' },
      )

      described_class.create_from_owl_nodes([first_declaration, later_declaration], 'bao')

      terms = described_class.where(owl_name: 'bao')
      expect(terms.pluck(:term_id, :label, :desc, :ancestry_term_id))
        .to eq([['BAO:0000001', 'first declaration', 'first definition', 'BAO:0000002']])
      expect(terms.first.metadata['klass']).to eq(first_declaration)
    end

    it 'keeps the first declaration when explicit CHMO IDs are duplicated' do
      nodes = [
        { 'id' => 'CHMO:0000001', 'label' => 'first declaration' },
        { 'id' => 'CHMO:0000001', 'label' => 'later declaration' },
      ]

      described_class.create_from_owl_nodes(nodes, 'chmo')

      expect(described_class.where(owl_name: 'chmo').pluck(:term_id, :label))
        .to eq([['CHMO:0000001', 'first declaration']])
    end

    it 'does not let unlabelled or deprecated declarations displace an eligible declaration' do
      iri = 'http://www.bioassayontology.org/bao#BAO_0000001'
      nodes = [
        { 'rdf:about' => iri },
        { 'rdf:about' => iri, 'label' => 'deprecated declaration', 'deprecated' => 'true' },
        { 'rdf:about' => iri, 'label' => 'eligible declaration' },
      ]

      described_class.create_from_owl_nodes(nodes, 'bao')

      expect(described_class.where(owl_name: 'bao').pluck(:term_id, :label))
        .to eq([['BAO:0000001', 'eligible declaration']])
    end

    %w[chmo rxno].each do |owl_name|
      context "when importing #{owl_name.upcase}" do
        it 'skips labelled classes without an explicit ID' do
          nodes = [{ 'rdf:about' => 'http://purl.obolibrary.org/obo/OBI_0000070', 'label' => 'assay' }]

          described_class.create_from_owl_nodes(nodes, owl_name)

          expect(described_class.where(owl_name: owl_name)).to be_empty
        end

        it 'uses the explicit ID even when the IRI identifies a different term' do
          term_id = "#{owl_name.upcase}:0000001"
          nodes = [
            { 'id' => term_id, 'rdf:about' => "http://purl.obolibrary.org/obo/#{owl_name.upcase}_0000002",
              'label' => 'explicitly identified term' },
          ]

          described_class.create_from_owl_nodes(nodes, owl_name)

          expect(described_class.where(owl_name: owl_name).pluck(:term_id)).to eq([term_id])
        end
      end
    end

    it 'does not collide an IRI-only CHMO declaration with an explicit ID' do
      nodes = [
        { 'rdf:about' => 'http://purl.obolibrary.org/obo/CHMO_0002934', 'label' => 'open circuit voltage' },
        { 'id' => 'CHMO:0002934', 'rdf:about' => 'http://purl.obolibrary.org/obo/CHMO_0002937',
          'label' => 'potentiostatic electrochemical impedance spectroscopy' },
      ]

      described_class.create_from_owl_nodes(nodes, 'chmo')

      expect(described_class.where(owl_name: 'chmo').pluck(:term_id, :label))
        .to eq([['CHMO:0002934', 'potentiostatic electrochemical impedance spectroscopy']])
    end

    it 'uses explicit BAO IDs and falls back to IRIs only when the ID is absent' do
      nodes = [
        { 'id' => 'BAO:0000001', 'rdf:about' => 'http://www.bioassayontology.org/bao#BAO_0000009',
          'label' => 'explicitly identified term' },
        { 'rdf:about' => 'http://www.bioassayontology.org/bao#BAO_0000002', 'label' => 'IRI-identified term' },
      ]

      described_class.create_from_owl_nodes(nodes, 'bao')

      expect(described_class.where(owl_name: 'bao').pluck(:term_id)).to contain_exactly('BAO:0000001', 'BAO:0000002')
    end

    it 'continues importing CHMO identifiers and OBO parent IRIs' do
      nodes = [
        { 'id' => 'CHMO:0000001', 'label' => 'parent', 'hasExactSynonym' => 'synonym' },
        { 'id' => 'CHMO:0000002', 'label' => 'child',
          'subClassOf' => { 'rdf:resource' => 'http://purl.obolibrary.org/obo/CHMO_0000001' } },
      ]
      described_class.create_from_owl_nodes(nodes, 'chmo')
      described_class.rebuilt_ancestry_by_owl_name('chmo')

      term = described_class.find_by!(owl_name: 'chmo', term_id: 'CHMO:0000002')
      expect(term.parent.term_id).to eq('CHMO:0000001')
      expect(term.synonyms).to be_nil
    end
  end
end
