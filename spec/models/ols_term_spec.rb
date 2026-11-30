# frozen_string_literal: true

require 'rails_helper'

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
