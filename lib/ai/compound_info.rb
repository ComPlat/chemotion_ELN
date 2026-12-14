# frozen_string_literal: true

module Ai
  # CAS number and vendor catalogue links for a predicted molecule, from PubChem.
  module CompoundInfo
    PREFERRED = (['Sigma-Aldrich', 'Thermo Fisher Scientific'] + Chemotion::ChemicalsService::CURATED_VENDORS).freeze

    module_function

    def lookup(smiles)
      Rails.cache.fetch(['ai/compound_info', smiles], expires_in: 1.day, skip_nil: true) { fetch(smiles).presence }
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
