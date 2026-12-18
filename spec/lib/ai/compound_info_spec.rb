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
    before { allow(described_class).to receive(:sleep) }

    it 'raises and caches nothing when the PubChem vendor call fails' do
      allow(Rails).to receive(:cache).and_return(ActiveSupport::Cache::MemoryStore.new)
      allow(PubChem).to receive_messages(get_cid_from_smiles: 1, get_cas_from_cid: [], fetch_categories_from_cid: nil)

      expect { described_class.lookup('C') }.to raise_error(RuntimeError)
      expect(Rails.cache.exist?(['ai/compound_info', 'C'])).to be(false)
    end

    it 'asks again after a short wait when PubChem fails the first time' do
      allow(Rails).to receive(:cache).and_return(ActiveSupport::Cache::MemoryStore.new)
      attempts = 0
      allow(PubChem).to receive(:get_cid_from_smiles) do
        attempts += 1
        raise 'PubChem CID lookup failed: 429' if attempts == 1

        7
      end
      allow(PubChem).to receive_messages(get_cas_from_cid: [], fetch_categories_from_cid: {})

      expect(described_class.lookup('C')).to include(cid: 7)
      expect(described_class).to have_received(:sleep).with(described_class::RETRY_WAIT_SECONDS)
    end

    it 'reports no vendors when PubChem knows the compound but holds no vendor data for it' do
      allow(Rails).to receive(:cache).and_return(ActiveSupport::Cache::MemoryStore.new)
      allow(PubChem).to receive_messages(get_cid_from_smiles: 7, get_cas_from_cid: [], fetch_categories_from_cid: {})

      expect(described_class.lookup('C')).to include(cid: 7, vendors: [])
    end

    it 'remembers a compound PubChem does not know, for a short time only' do
      allow(Rails).to receive(:cache).and_return(ActiveSupport::Cache::MemoryStore.new)
      allow(Rails.cache).to receive(:write).and_call_original
      allow(PubChem).to receive(:get_cid_from_smiles).and_return(nil)

      2.times { expect(described_class.lookup('C')).to eq({}) }

      expect(PubChem).to have_received(:get_cid_from_smiles).once
      expect(Rails.cache).to have_received(:write)
        .with(['ai/compound_info', 'C'], {}, expires_in: described_class::NOT_FOUND_TTL)
    end
  end

  describe '.lookup_all' do
    it 'looks each molecule up once and keys the answers by SMILES' do
      allow(described_class).to receive(:lookup).and_return({ cid: 1 })

      result = described_class.lookup_all(%w[CCO C CCO])

      expect(result).to eq('CCO' => { cid: 1 }, 'C' => { cid: 1 })
      expect(described_class).to have_received(:lookup).twice
    end

    it 'reports an error for the molecule that failed and still answers the others' do
      allow(described_class).to receive(:lookup) { |smiles| smiles == 'bad' ? raise('boom') : { cid: 1 } }

      result = described_class.lookup_all(%w[ok bad])

      expect(result).to eq('ok' => { cid: 1 }, 'bad' => { error: Ai::Forwardinf::ERROR_MESSAGE })
    end
  end
end
