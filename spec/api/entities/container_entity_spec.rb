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

    context 'with a container stored without a type or metadata' do
      let(:container) { create(:container, container_type: nil, extended_metadata: nil) }

      it 'gives an empty type and empty metadata' do
        expect(grape_entity_as_hash).to include(container_type: '', extended_metadata: {})
      end
    end

    # The extended metadata is an hstore that stores what the API is sent: only an analysis's content is written as
    # JSON (Usecases::Containers::UpdateDatamodel), hyperlinks and the content of other containers are stored as given.
    context 'with hyperlinks and content stored as plain text' do
      let(:container) do
        create(:container, container_type: 'dataset',
                           extended_metadata: { 'hyperlinks' => 'https://example.org', 'content' => 'a note' })
      end

      it 'gives the hyperlink as a list of one and the content as text' do
        expect(grape_entity_as_hash[:extended_metadata]).to include(
          hyperlinks: ['https://example.org'],
          content: { 'ops' => [{ 'insert' => 'a note' }] },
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
    end
  end
end
