# frozen_string_literal: true

module LlmTaskValidators
  # Validates and normalises the output of the sds_extraction task
  # (config/llm_tasks/sds_extraction.yml).
  #
  # The task prompt asks for GHS/hazard codes in canonical form ("H225",
  # "EUH001", "P301+P312", "GHS06") and omits any field it cannot fill. Models
  # comply loosely: codes come back spaced ("H 225"), lower-cased, or with the
  # statement text appended ("H225: Highly flammable liquid and vapour"), and a
  # single-element list arrives as a bare string. All of that is repaired here,
  # because every consumer downstream treats these as exact codes:
  #   - ChemicalsService.construct_pictograms looks up "GHS06" as a hash key
  #   - the safety-phrase editor and the H/P renderers match on the code
  # A code that arrives as "h 225" would silently render nothing at all.
  #
  # Only genuinely unusable output is rejected: a non-Hash, or a Hash with none
  # of the core safety fields. Fields of the wrong container type are dropped
  # (they are all optional by design) rather than failing the whole extraction,
  # which for an async SDS job would cost the user a full re-run.
  class SdsExtractionValidator < Base
    # At least one of these must be present for the extraction to be worth saving.
    # cas_number is optional because a mixture SDS has no single CAS.
    CORE_KEYS = %w[chemical_name cas_number hazard_statements ghs_codes signal_word properties
                   mixture_components].freeze

    # Fields the prompt declares as lists.
    LIST_KEYS = %w[hazard_statements hazard_statement_texts eu_h_statements
                   precautionary_statements precautionary_statement_texts
                   classification_categories ghs_codes mixture_components].freeze

    # key => [fallback matcher, phrase file holding the canonical spellings].
    # The file is consulted first: a suffix carries meaning and its case is
    # significant (H360Fd and H360Df are different phrases, H361fd is a third),
    # and combined codes such as H300+H310+H330 are single entries, so neither
    # survives a bare /H\d{3}/ match followed by upcase.
    CODE_SPECS = {
      'hazard_statements' => [/\A(EUH\d{3}|H\d{3})/i, 'hazardPhrases.json'],
      'eu_h_statements' => [/\A(EUH\d{3})/i, 'hazardPhrases.json'],
      'precautionary_statements' => [/\A(P\d{3}(?:\+P\d{3})*)/i, 'precautionaryPhrases.json'],
      'ghs_codes' => [/\A(GHS\d{2})/i, nil],
    }.freeze

    def validate!(data)
      require_hash!(data)
      require_any_of!(data, *CORE_KEYS)

      LIST_KEYS.each { |key| coerce_array!(data, key) }
      CODE_SPECS.each { |key, (pattern, file)| normalise_codes!(data, key, pattern, file) }
      normalise_boolean!(data, 'is_mixture')
      drop_unless_type!(data, 'properties', Hash)
      keep_only_hashes!(data, 'mixture_components')

      # Again, on what survived: normalisation drops fields of the wrong type,
      # and an extraction left with none of the core fields is not worth saving.
      require_any_of!(data, *CORE_KEYS)

      data
    end

    def self.known_codes_cache
      @known_codes_cache ||= {}
    end

    private

    # Reduce each entry to its canonical code: drop all whitespace (so "H 225"
    # and "P301 + P312" both resolve) and upcase the match. Entries that do not
    # look like a code at all are left untouched — better to hand a consumer an
    # unexpected string it can ignore than to discard real data here.
    def normalise_codes!(data, key, pattern, phrase_file)
      return unless data[key].is_a?(Array)

      known = known_codes(phrase_file)
      data[key] = data[key].flat_map do |entry|
        next [] if entry.blank?

        codes = resolve_codes(entry.to_s.gsub(/\s+/, ''), known, pattern)
        codes.presence || [entry.to_s.strip]
      end.uniq
    end

    # The codes +compact+ starts with. A combined code missing from the table is split
    # after its longest known part, and the rest resolved the same way.
    def resolve_codes(compact, known, pattern)
      prefix = known_code_prefix(compact, known)
      unless prefix
        match = compact.match(pattern)
        return match ? [match[1].upcase] : []
      end

      rest = compact[prefix.length..]
      rest.start_with?('+') ? [prefix, *resolve_codes(rest[1..], known, pattern)] : [prefix]
    end

    # The longest code in +known+ that +compact+ starts with. Longest wins so
    # H360FD is not reduced to H360, and an exact-case match wins over an
    # insensitive one: a lower-cased suffix cannot distinguish H360FD from
    # H360Fd, so a model that spelled the case correctly keeps its spelling.
    def known_code_prefix(compact, known)
      known.find { |code| compact.start_with?(code) } ||
        known.find { |code| compact.downcase.start_with?(code.downcase) }
    end

    # Codes from one of the public/json phrase files, longest first. An
    # unreadable file leaves the regex fallback in charge.
    def known_codes(phrase_file)
      return [] if phrase_file.blank?

      self.class.known_codes_cache[phrase_file] ||= begin
        path = Rails.public_path.join('json', phrase_file)
        JSON.parse(path.read).keys.sort_by { |code| -code.length }
      rescue StandardError => e
        Rails.logger.warn("[#{self.class.name}] could not read #{phrase_file}: #{e.message}")
        []
      end
    end

    # Models sometimes answer a JSON boolean as the string "false"/"true".
    def normalise_boolean!(data, key)
      return unless data.key?(key)

      case data[key].to_s.strip.downcase
      when 'true'  then data[key] = true
      when 'false' then data[key] = false
      end
    end

    # mixture_components must be a list of objects; a stray string entry would
    # break every reader that calls .dig on it.
    def keep_only_hashes!(data, key)
      return unless data[key].is_a?(Array)

      kept = data[key].grep(Hash)
      if kept.size < data[key].size
        Rails.logger.warn(
          "[#{self.class.name}] dropped #{data[key].size - kept.size} non-object " \
          "entr#{(data[key].size - kept.size) == 1 ? 'y' : 'ies'} from '#{key}'",
        )
      end
      data[key] = kept
    end
  end
end
