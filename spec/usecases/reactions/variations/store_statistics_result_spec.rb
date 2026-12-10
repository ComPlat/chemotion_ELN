# frozen_string_literal: true

require 'rails_helper'

describe Usecases::Reactions::Variations::StoreStatisticsResult do
  let(:user) { create(:user) }
  let(:collection) { create(:collection, user: user) }
  let(:reaction) { create(:reaction, collections: [collection]) }
  let(:analyses_container) { reaction.container.analyses_container }
  let(:zip_entries) { { 'result/summary.json' => '{"Output":[]}' } }
  let(:zip_path) do
    file = Tempfile.new(['result', '.zip'])
    file.close
    Zip::OutputStream.open(file.path) do |zip|
      zip_entries.each do |name, content|
        zip.put_next_entry(name)
        zip.write(content)
      end
    end
    file.path
  end
  let(:store) { described_class.new(analyses_container, zip_path, user) }
  let(:statistical_analyses) { analyses_container.children.where(name: described_class::ANALYSIS_NAME) }

  # Makes every Attachment#save! fail with +message+, as Attachment's callbacks do.
  def fail_attachment_save(message)
    allow(Attachment).to receive(:new).and_wrap_original do |original, *args|
      original.call(*args).tap { |attachment| allow(attachment).to receive(:save!).and_raise(RuntimeError, message) }
    end
  end

  # These run Attachment's own callbacks, so the messages they raise are the real ones.
  context 'when an attachment exceeds the user quota' do
    before do
      allow(Attachment).to receive(:new).and_wrap_original do |original, *args|
        original.call(*args).tap { |attachment| allow(attachment).to receive(:user_quota_exceeded?).and_return(true) }
      end
    end

    it 'rejects the archive' do
      expect { store.call }.to raise_error(described_class::InvalidResult, 'User quota exceeded')
    end
  end

  context 'when an attachment exceeds the file size limit' do
    before do
      # Past the archive's own declared-size check, so Attachment#check_file_size is what refuses it.
      allow(store).to receive(:check_limits!)
      allow(Rails.configuration.shrine_storage).to receive(:maximum_size).and_return(0)
    end

    it 'rejects the archive' do
      expect { store.call }.to raise_error(described_class::InvalidResult, /cannot be uploaded/)
    end
  end

  context 'when an attachment fails for another reason' do
    before { fail_attachment_save('converter callback failed') }

    it 'lets the error through instead of rejecting the archive' do
      expect { store.call }.to raise_error(RuntimeError, 'converter callback failed')
    end

    it 'leaves no Statistical Analysis behind' do
      expect { store.call }.to raise_error(RuntimeError)
      expect(statistical_analyses).to be_empty
    end
  end
end
