# frozen_string_literal: true

module Usecases
  module Search
    module QuickSearch
      # Keep pg_search's rank and ID tie-breaker; matches only on the selected name come last.
      def self.with_molecule_name_matches(ranked, name_matches)
        model = ranked.klass
        hits = ranked.reselect(:id).with_pg_search_rank.unscope(:order)

        name_matches.or(model.where.not(quick_search_hits: { id: nil }))
                    .with(quick_search_hits: hits)
                    .joins("LEFT JOIN quick_search_hits ON quick_search_hits.id = #{model.quoted_table_name}.id")
                    .order(Arel.sql('quick_search_hits.pg_search_rank DESC NULLS LAST'), :id)
      end
    end
  end
end
