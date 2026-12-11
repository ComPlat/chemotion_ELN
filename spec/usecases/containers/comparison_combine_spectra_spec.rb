# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Usecases::Containers::ComparisonCombineSpectra do
  let(:user) { create(:person) }
  let(:collection) { create(:collection, user: user) }
  let(:sample) { create(:sample, creator: user, collections: [collection]) }
  let(:combined_image) do
    file = Tempfile.new(['combined', '.png'])
    file.write('png')
    file.rewind
    file
  end

  before do
    allow(Chemotion::Jcamp::CombineImg).to receive(:combine).and_return([nil, combined_image])
  end

  describe '.execute!' do
    context 'when the container cannot be resolved' do
      it 'raises ContainerNotFound' do
        params = { container_id: -1, spectra_ids: [-1], front_spectra_idx: 0 }

        expect do
          described_class.execute!(params, current_user: user)
        end.to raise_error(described_class::ContainerNotFound)
      end
    end

    context 'when updating an existing comparison dataset' do
      let(:analysis_container) do
        create(
          :analysis_container,
          parent: sample.container.analyses_container,
          extended_metadata: {
            'is_comparison' => 'true',
            'kind' => 'Type: 1H NMR',
            'analyses_compared' => [],
          },
        )
      end
      let!(:dataset_container) do
        create(:container, parent: analysis_container, container_type: 'dataset', name: 'Comparison dataset')
      end
      let!(:spectrum_attachment) do
        create(
          :attachment,
          :with_spectra_file,
          attachable: dataset_container,
          created_by: user.id,
          created_for: user.id,
        )
      end
      let(:params) do
        {
          container_id: analysis_container.id,
          spectra_ids: [spectrum_attachment.id],
          front_spectra_idx: 0,
        }
      end

      it 'returns success with dataset and analyses_compared' do
        result = described_class.execute!(params, current_user: user)

        expect(result[:status]).to be true
        expect(result[:dataset_id]).to eq(dataset_container.id)
        expect(result[:analyses_compared]).not_to be_empty
      end

      it 'sets is_comparison on the comparison analysis' do
        described_class.execute!(params, current_user: user)

        expect(analysis_container.reload.extended_metadata['is_comparison']).to eq('true')
      end

      it 'stores combined_image.png as thumbnail' do
        described_class.execute!(params, current_user: user)

        combined = Attachment.find_by(filename: 'combined_image.png', attachable_id: dataset_container.id)
        expect(combined).to be_present
        expect(combined.thumb).to be true
      end
    end

    context 'when the modal saves through the generated dataset' do
      let(:analysis_container) { create(:analysis_container, parent: sample.container.analyses_container) }
      let!(:dataset_container) do
        create(:container, parent: analysis_container, container_type: 'dataset', name: 'Comparison dataset')
      end
      let!(:copy) do
        create(:attachment, :with_spectra_file, attachable: dataset_container,
                                                created_by: user.id, created_for: user.id)
      end
      let(:saved_entry) do
        {
          'file' => { 'id' => copy.id, 'name' => 'a.peak.jdx' },
          'source' => { 'file' => { 'id' => 4711 } },
          'layout' => 'Type: 1H NMR',
        }
      end
      let(:params) { { container_id: dataset_container.id, spectra_ids: [copy.id], front_spectra_idx: 0 } }

      before do
        metadata = analysis_container.extended_metadata.merge('analyses_compared' => [saved_entry])
        analysis_container.update_column(:extended_metadata, metadata) # rubocop:disable Rails/SkipsModelValidations
      end

      it 'keeps layout, source and names of each entry on the comparison analysis' do
        result = described_class.execute!(params, current_user: user)

        stored = described_class.send(:indexed_compare_entries, analysis_container.reload)
        expect(stored[copy.id]).to include('layout' => 'Type: 1H NMR', 'source' => { 'file' => { 'id' => 4711 } })
        expect(result[:analyses_compared].first).to include('layout' => 'Type: 1H NMR')
      end

      it 'leaves the dataset metadata alone' do
        described_class.execute!(params, current_user: user)

        expect(dataset_container.reload.extended_metadata.to_h).not_to include('analyses_compared')
      end
    end

    context 'when updating with edited_data_spectra' do
      let(:analysis_container) do
        create(
          :analysis_container,
          parent: sample.container.analyses_container,
          extended_metadata: {
            'is_comparison' => 'true',
            'kind' => 'Type: 1H NMR',
            'analyses_compared' => [],
          },
        )
      end
      let!(:dataset_container) do
        create(:container, parent: analysis_container, container_type: 'dataset', name: 'Comparison dataset')
      end
      let!(:spectrum_attachment) do
        create(
          :attachment,
          :with_spectra_file,
          attachable: dataset_container,
          created_by: user.id,
          created_for: user.id,
        )
      end
      let(:params) do
        {
          container_id: analysis_container.id,
          spectra_ids: [spectrum_attachment.id],
          front_spectra_idx: 0,
          edited_data_spectra: [{ si: { idx: spectrum_attachment.id }, peaksStr: '[]' }],
        }
      end

      before do
        new_jcamp = Tempfile.new(['regen', '.jdx'])
        allow(Chemotion::Jcamp::Create).to receive(:spectrum).and_return([new_jcamp, nil])
      end

      it 'regenerates the target spectrum before combining' do
        described_class.execute!(params, current_user: user)

        expect(Chemotion::Jcamp::Create).to have_received(:spectrum).once
      end
    end

    context 'when creating a comparison dataset under an analysis container' do
      let(:analysis_container) do
        create(
          :analysis_container,
          parent: sample.container.analyses_container,
          extended_metadata: {
            'is_comparison' => 'true',
            'kind' => 'Type: 1H NMR',
          },
        )
      end
      let(:source_analysis) { create(:analysis_container, parent: sample.container.analyses_container) }
      let(:source_dataset) do
        create(:container, parent: source_analysis, container_type: 'dataset', name: 'Source dataset')
      end
      let!(:source_attachment) do
        create(
          :attachment,
          :with_spectra_file,
          attachable: source_dataset,
          created_by: user.id,
          created_for: user.id,
        )
      end
      let(:params) do
        {
          container_id: analysis_container.id,
          spectra_ids: [source_attachment.id],
          front_spectra_idx: 0,
        }
      end

      it 'creates a dataset child and copies the selected spectra' do
        expect do
          described_class.execute!(params, current_user: user)
        end.to change { analysis_container.children.where(container_type: 'dataset').count }.by(1)

        dataset = analysis_container.children.find_by(container_type: 'dataset')
        expect(dataset.attachments.where.not(filename: 'combined_image.png').count).to eq(1)
      end
    end

    context 'when the user may not change the comparison' do
      let(:owner) { create(:person) }
      let(:sample) { create(:sample, creator: owner, collections: [create(:collection, user: owner)]) }
      let(:analysis_container) { create(:analysis_container, parent: sample.container.analyses_container) }
      let!(:dataset_container) do
        create(:container, parent: analysis_container, container_type: 'dataset', name: 'Comparison dataset')
      end
      let!(:spectrum_attachment) do
        create(:attachment, :with_spectra_file, attachable: dataset_container,
                                                created_by: owner.id, created_for: owner.id)
      end
      let(:params) do
        {
          container_id: analysis_container.id,
          spectra_ids: [spectrum_attachment.id],
          front_spectra_idx: 0,
          edited_data_spectra: [{ si: { idx: spectrum_attachment.id }, peaksStr: '[]' }],
        }
      end

      before { allow(Chemotion::Jcamp::Create).to receive(:spectrum) }

      it 'raises AccessDenied and leaves the comparison unchanged' do
        expect do
          described_class.execute!(params, current_user: user)
        end.to raise_error(described_class::AccessDenied)

        expect(Chemotion::Jcamp::Create).not_to have_received(:spectrum)
        expect(dataset_container.reload.attachments.pluck(:id)).to eq([spectrum_attachment.id])
      end
    end

    context 'when a selected spectrum belongs to an element the user cannot read' do
      let(:owner) { create(:person) }
      let(:other_sample) { create(:sample, creator: owner, collections: [create(:collection, user: owner)]) }
      let(:other_dataset) do
        analysis = create(:analysis_container, parent: other_sample.container.analyses_container)
        create(:container, parent: analysis, container_type: 'dataset')
      end
      let!(:foreign_spectrum) do
        create(:attachment, :with_spectra_file, attachable: other_dataset,
                                                created_by: owner.id, created_for: owner.id)
      end
      let(:analysis_container) { create(:analysis_container, parent: sample.container.analyses_container) }
      let(:params) do
        { container_id: analysis_container.id, spectra_ids: [foreign_spectrum.id], front_spectra_idx: 0 }
      end

      it 'raises AccessDenied without creating a comparison dataset' do
        expect do
          described_class.execute!(params, current_user: user)
        end.to raise_error(described_class::AccessDenied)

        expect(analysis_container.children.where(container_type: 'dataset')).to be_empty
      end
    end

    context 'when the target is not an analysis or dataset container' do
      it 'raises ContainerNotFound' do
        params = { container_id: sample.container.id, spectra_ids: [], front_spectra_idx: 0 }

        expect do
          described_class.execute!(params, current_user: user)
        end.to raise_error(described_class::ContainerNotFound)
      end
    end
  end
end
