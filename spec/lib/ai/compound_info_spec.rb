# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Ai::CompoundInfo do
  describe '.vendor_links' do
    it 'lists each vendor once, preferring a product link, known vendors first' do
      sources = [
        { SourceName: 'Sigma-Aldrich', SourceRecordURL: '' },
        { SourceName: 'Sigma-Aldrich', SourceRecordURL: 'https://www.sigmaaldrich.com/catalog/product/aldrich/1' },
        { SourceName: 'abcr GmbH', SourceRecordURL: 'https://abcr.com/1' },
        { SourceName: 'abcr GmbH', SourceRecordURL: 'https://abcr.com/2' },
        { SourceName: '001Chemical', SourceRecordURL: 'https://001chemical.com/1' },
        { SourceName: 'Ambinter', SourceRecordURL: '' },
      ]

      expect(described_class.vendor_links(sources)).to eq(
        [{ name: 'Sigma-Aldrich', url: 'https://www.sigmaaldrich.com/catalog/product/aldrich/1' },
         { name: 'abcr GmbH', url: 'https://abcr.com/1' },
         { name: '001Chemical', url: 'https://001chemical.com/1' },
         { name: 'Ambinter', url: nil }],
      )
    end
  end

  describe '.lookup' do
    it 'raises and caches nothing when the PubChem vendor call fails' do
      allow(Rails).to receive(:cache).and_return(ActiveSupport::Cache::MemoryStore.new)
      allow(PubChem).to receive_messages(get_cid_from_smiles: 1, get_cas_from_cid: [], fetch_categories_from_cid: nil)

      expect { described_class.lookup('C') }.to raise_error(RuntimeError)
      expect(Rails.cache.exist?(['ai/compound_info', 'C'])).to be(false)
    end
  end
end
