# frozen_string_literal: true

require 'rails_helper'

describe Entities::ContainerEntity do
  describe '.represent' do
    subject(:entity) do
      described_class.represent(container)
    end

    let(:container) { create(:analysis_container) }

    context 'with an analysis container entry' do
      it 'returns the correct attributes' do
        expect(grape_entity_as_hash).to include(
          :id,
          :name,
          :description,
          :extended_metadata,
          code_log: satisfy do |code_log|
                      code_log.fetch(:id, '').match(/\A[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\z/)
                    end,
          children: satisfy { |children| children.is_a?(Array) },
          container_type: 'analysis',
          # dataset: '?', # TODO Labimotion::DatasetEntity
        )
      end
    end

    context 'with a dataset container entry' do
      let(:container) { create(:analysis_container, container_type: 'dataset') }

      it 'returns the correct attributes' do
        expect(grape_entity_as_hash).to include(
          container_type: 'dataset',
          attachments: satisfy { |attachments| attachments.is_a?(Array) },
        )
      end
    end

    context 'with a MOF CIF container entry' do
      let(:container) do
        create(:container, container_type: 'mof_cif').tap do |cif_container|
          create(:attachment, attachable: cif_container, filename: 'cu-btc.cif')
        end.reload
      end

      it 'returns its attachments and children' do
        expect(grape_entity_as_hash).to include(
          container_type: 'mof_cif',
          attachments: [include(filename: 'cu-btc.cif')],
          children: [],
        )
      end
    end

    context 'when extended metadata attributes are input' do
      it 'returns the extended_metadata related attributes' do
        expect(grape_entity_as_hash[:extended_metadata]).to include(
          report: false,
          status: 'Confirmed',
          kind: 'CHMO:0000595 | 13C nuclear magnetic resonance spectroscopy (13C NMR)',
          instrument: 'analysis instrument',
          index: '0',
          content: JSON.parse('{"ops": [{"insert": "analysis contents"}]}'),
        )
      end

      it 'returns the saved source ontology alongside the kind' do
        container.update!(extended_metadata: container.extended_metadata.merge('kind_ontology' => 'bao'))

        expect(grape_entity_as_hash[:extended_metadata][:kind_ontology]).to eq('bao')
      end

      it 'does not add a source ontology to legacy analyses' do
        expect(grape_entity_as_hash[:extended_metadata]).not_to have_key(:kind_ontology)
      end
    end

    context 'when an analysis container has nil extended_metadata' do
      let(:container) { create(:analysis_container) }

      before { container.update_column(:extended_metadata, nil) } # rubocop:disable Rails/SkipsModelValidations

      it 'does not raise and returns the default comparable_info' do
        expect { grape_entity_as_hash }.not_to raise_error
        expect(grape_entity_as_hash[:comparable_info]).to include(
          is_comparison: false,
          list_attachments: [],
          list_dataset: [],
          list_analyses: [],
          layout: '',
        )
      end
    end

    context 'when analyses_compared lists spectra of the same element' do
      let(:sample) { create(:sample) }
      let(:container) do
        create(:analysis_container, parent: sample.container.analyses_container).tap do |analysis|
          dataset = create(:container, parent: analysis, container_type: 'dataset', name: 'Comparison')
          spectrum = create(:attachment, attachable: dataset, filename: 'compared.txt')
          entry = { 'file' => { 'id' => spectrum.id }, 'dataset' => { 'id' => dataset.id },
                    'analysis' => { 'id' => analysis.id }, 'layout' => '1H NMR' }
          analysis.update!(extended_metadata: { 'is_comparison' => 'true', 'analyses_compared' => [entry].to_json })
        end
      end

      it 'lists only the ids and names of the compared files and containers' do
        info = grape_entity_as_hash[:comparable_info]

        expect(info[:list_attachments]).to eq([{ id: Attachment.last.id, filename: 'compared.txt' }])
        expect(info[:list_dataset].map(&:keys)).to eq([%i[id name]])
        expect(info[:list_analyses]).to eq([{ id: container.id, name: container.name }])
      end
    end

    context 'when analyses_compared names files and containers of another element' do
      let(:other_dataset) do
        other = create(:sample)
        create(:container, parent: create(:analysis_container, parent: other.container.analyses_container),
                           container_type: 'dataset')
      end
      let(:other_spectrum) { create(:attachment, attachable: other_dataset) }
      let(:container) do
        entry = { 'file' => { 'id' => other_spectrum.id }, 'dataset' => { 'id' => other_dataset.id },
                  'analysis' => { 'id' => other_dataset.parent_id } }
        create(:analysis_container, parent: create(:sample).container.analyses_container).tap do |analysis|
          analysis.update!(extended_metadata: { 'is_comparison' => 'true', 'analyses_compared' => [entry].to_json })
        end
      end

      it 'does not resolve them' do
        expect(grape_entity_as_hash[:comparable_info]).to include(
          list_attachments: [],
          list_dataset: [nil],
          list_analyses: [nil],
        )
      end
    end

    context 'when analyses_compared holds a malformed entry missing file/dataset/analysis ids' do
      let(:container) do
        create(
          :analysis_container,
          extended_metadata: {
            'is_comparison' => 'true',
            'analyses_compared' => [{ 'layout' => '1H NMR' }].to_s,
          },
        )
      end

      it 'does not raise and skips the entry' do
        expect { grape_entity_as_hash }.not_to raise_error
        expect(grape_entity_as_hash[:comparable_info]).to include(
          is_comparison: true,
          list_attachments: [],
          layout: '1H NMR',
        )
      end
    end
  end
end
