# frozen_string_literal: true

module Ai
  # Search settings a user may change for a retrosynthesis, checked before they reach the prediction service.
  module RetroSettings
    LIMITS = { max_ppg: 1..1000, expansion_time: 10..180, max_depth: 1..6, max_branching: 5..50 }.freeze
    SMILES = %r{\A[A-Za-z0-9@+\-\[\]()=\#/\\%.:*]{1,500}\z}.freeze

    module_function

    # @param settings [Hash] numbers (clamped to {LIMITS}, whole numbers) and one +forbidden_molecule+ SMILES
    # @return [Hash] query options for the tree builder; unknown or blank settings are dropped
    def options(settings)
      settings = settings.to_h.symbolize_keys
      options = LIMITS.filter_map do |key, range|
        [key, settings[key].to_f.round.clamp(range.min, range.max)] if settings[key].present?
      end.to_h
      avoid = settings[:forbidden_molecule].to_s.strip
      options[:forbidden_molecules] = avoid if SMILES.match?(avoid)
      options
    end
  end
end
