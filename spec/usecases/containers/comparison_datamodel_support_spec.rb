# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Usecases::Containers::ComparisonDatamodelSupport do
  let(:user) { create(:person) }
  let(:sample) { create(:sample, creator: user, collections: [create(:collection, user: user)]) }
  let(:source_dataset) do
    analysis = create(:analysis_container, parent: sample.container.analyses_container)
    create(:container, parent: analysis, container_type: 'dataset')
  end
  let(:combined_image) do
    file = Tempfile.new(['combined', '.png'])
    file.write('png')
    file.rewind
    file
  end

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

  def attach_spectrum(dataset = source_dataset, uploader = user)
    create(:attachment, :with_spectra_file, attachable: dataset, created_by: uploader.id, created_for: uploader.id)
  end

  def compared_copies
    dataset = analysis_container.children.find_by(container_type: 'dataset')
    dataset ? dataset.attachments.where.not(filename: 'combined_image.png') : Attachment.none
  end

  def other_sample_dataset(owner)
    other = create(:sample, creator: owner, collections: [create(:collection, user: owner)])
    analysis = create(:analysis_container, parent: other.container.analyses_container)
    create(:container, parent: analysis, container_type: 'dataset')
  end

  before do
    allow(Chemotion::Jcamp::CombineImg).to receive(:combine).and_return([nil, combined_image])
  end

  describe '.analyses_already_in_same_dataset?' do
    let(:generated) { create(:container, parent: analysis_container, container_type: 'dataset') }
    let!(:copies) { Array.new(2) { attach_spectrum(generated) } }

    before { create(:attachment, attachable: generated, filename: 'combined_image.png') }

    def entries(*attachments)
      attachments.map { |att| { 'file' => { 'id' => att.id } } }
    end

    it 'is true when the generated dataset holds exactly the listed spectra' do
      expect(described_class.analyses_already_in_same_dataset?(analysis_container, entries(*copies.reverse)))
        .to be(true)
    end

    it 'is false when spectra were removed from the comparison' do
      expect(described_class.analyses_already_in_same_dataset?(analysis_container, entries(copies.first)))
        .to be(false)
    end

    it 'is false when a spectrum was added to the comparison' do
      listed = entries(*copies, attach_spectrum)

      expect(described_class.analyses_already_in_same_dataset?(analysis_container, listed)).to be(false)
    end
  end

  describe '.generate_comparison_dataset!' do
    it 'creates exactly one dataset child' do
      attachment = attach_spectrum
      analyses_compared = [{ 'file' => { 'id' => attachment.id }, 'layout' => 'Type: 1H NMR' }]

      described_class.generate_comparison_dataset!(analysis_container, analyses_compared, current_user: user)

      expect(analysis_container.children.where(container_type: 'dataset').count).to eq(1)
    end

    it 'removes the previous copies and combined image when regenerating' do
      first = attach_spectrum
      second = attach_spectrum
      entries = [first, second].map { |att| { 'file' => { 'id' => att.id } } }
      described_class.generate_comparison_dataset!(analysis_container, entries, current_user: user)
      previous = compared_copies.to_a
      previous_image = Attachment.find_by(filename: 'combined_image.png')

      narrowed = [{ 'file' => { 'id' => previous.first.id } }]
      described_class.generate_comparison_dataset!(analysis_container, narrowed, current_user: user)

      expect(Attachment.where(id: previous.map(&:id) + [previous_image.id])).to be_empty
    end

    it 'can regenerate from the previous copies' do
      entries = [{ 'file' => { 'id' => attach_spectrum.id } }]
      described_class.generate_comparison_dataset!(analysis_container, entries, current_user: user)

      again = [{ 'file' => { 'id' => compared_copies.first.id } }]
      described_class.generate_comparison_dataset!(analysis_container, again, current_user: user)

      expect(compared_copies.map { |att| File.exist?(att.abs_path) }).to eq([true])
    end

    it 'records the copies as created by the saving user' do
      colleague = create(:person)
      attachment = attach_spectrum(source_dataset, colleague)

      described_class.generate_comparison_dataset!(
        analysis_container, [{ 'file' => { 'id' => attachment.id } }], current_user: user
      )

      expect(compared_copies.pluck(:created_by, :created_for)).to eq([[user.id, user.id]])
    end

    it 'skips a spectrum of another user\'s sample' do
      owner = create(:person)
      foreign = attach_spectrum(other_sample_dataset(owner), owner)

      described_class.generate_comparison_dataset!(
        analysis_container, [{ 'file' => { 'id' => foreign.id } }], current_user: user
      )

      expect(compared_copies).to be_empty
      stored = analysis_container.reload.extended_metadata['analyses_compared']
      expect(described_class.parse_analyses_compared(stored)).to eq([])
    end

    it 'skips a spectrum of another sample of the same user' do
      elsewhere = attach_spectrum(other_sample_dataset(user))

      described_class.generate_comparison_dataset!(
        analysis_container, [{ 'file' => { 'id' => elsewhere.id } }], current_user: user
      )

      expect(compared_copies).to be_empty
    end

    it 'replaces the previous dataset instead of leaving it orphaned when called again (e.g. adding a spectrum)' do
      first_attachment = attach_spectrum
      described_class.generate_comparison_dataset!(
        analysis_container,
        [{ 'file' => { 'id' => first_attachment.id }, 'layout' => 'Type: 1H NMR' }],
        current_user: user,
      )
      first_dataset = analysis_container.children.where(container_type: 'dataset').first

      second_attachment = attach_spectrum
      analysis_container.reload
      existing_analyses_compared = described_class.parse_analyses_compared(
        analysis_container.extended_metadata['analyses_compared'],
      )
      updated_analyses_compared = existing_analyses_compared + [
        { 'file' => { 'id' => second_attachment.id }, 'layout' => 'Type: 1H NMR' },
      ]

      described_class.generate_comparison_dataset!(analysis_container, updated_analyses_compared, current_user: user)

      expect(analysis_container.children.where(container_type: 'dataset').count).to eq(1)
      expect(Container.unscoped.where(id: first_dataset.id).first.deleted_at).not_to be_nil
    end
  end
end
