# frozen_string_literal: true

module Ai
  # CAS number and vendor catalogue links for a predicted molecule, from PubChem.
  module CompoundInfo
    PREFERRED = (['Sigma-Aldrich', 'Thermo Fisher Scientific'] + Chemotion::ChemicalsService::CURATED_VENDORS).freeze

    MAX_BATCH = 20
    FOUND_TTL = 1.day
    NOT_FOUND_TTL = 1.hour
    RETRY_WAIT_SECONDS = 2

    module_function

    def lookup(smiles)
      key = ['ai/compound_info', smiles]
      cached = Rails.cache.read(key)
      return cached unless cached.nil?

      info = fetch_again_once(smiles)
      Rails.cache.write(key, info, expires_in: info.empty? ? NOT_FOUND_TTL : FOUND_TTL)
      info
    end

    # PubChem answers 429 when it is asked too much; a short wait usually clears it.
    def fetch_again_once(smiles)
      fetch(smiles)
    rescue StandardError
      sleep RETRY_WAIT_SECONDS
      fetch(smiles)
    end

    # One at a time: PubChem answers 429 to bursts, and threads gained no speed.
    def lookup_all(list)
      list.uniq.index_with { |smiles| safe_lookup(smiles) }
    end

    def safe_lookup(smiles)
      lookup(smiles)
    rescue StandardError => e
      Rails.logger.error("[Ai::CompoundInfo] #{e.class}: #{e.message}")
      { error: Forwardinf::ERROR_MESSAGE }
    end

    def fetch(smiles)
      cid = PubChem.get_cid_from_smiles(smiles)
      return {} unless cid

      categories = PubChem.fetch_categories_from_cid(cid) || raise('PubChem vendor lookup failed')
      { cid: cid, cas: PubChem.get_cas_from_cid(cid).first,
        pubchem_url: format(Chemotion::ChemicalsService::PUBCHEM_VENDOR_URL, cid: cid),
        vendors: vendor_links(PubChem.vendor_sources(categories)) }
    end

    def vendor_links(sources)
      sources.partition { |source| source[:SourceRecordURL].present? }.flatten
             .uniq { |source| source[:SourceName] }
             .map { |source| { name: source[:SourceName], url: source[:SourceRecordURL].presence } }
             .sort_by { |vendor| [PREFERRED.index(vendor[:name]) || PREFERRED.size, vendor[:name].downcase] }
    end
  end
end
