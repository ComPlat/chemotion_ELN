# frozen_string_literal: true

module Chemotion
  # Indexes the 16 GHS section headings of an SDS so a scan can be bounded to one of them.
  class SdsSections
    HEADINGS = {
      sigma: /\A(?:SECTION|ABSCHNITT)\s+(\d{1,2})\s*:\s*(\S.*)\z/,
      fisher: /\A(\d{1,2})\.\s+(\S.*)\z/,
    }.freeze
    MAX_SECTION = 16
    # English and German title wording per section, to tell a heading from a numbered body line.
    TITLE_WORDS = {
      1 => /identifi|bezeichnung/i, 2 => /hazard|gefahr/i, 3 => /composition|zusammensetzung/i,
      4 => /first.?aid|erste.?hilfe/i, 5 => /fire|brand/i, 6 => /release|freisetzung/i,
      7 => /handling|storage|handhabung/i, 8 => /exposure|protection|exposition|schutzausr/i,
      9 => /physical|chemical|physikalisch/i, 10 => /stability|reactivity|stabilit|reaktivit/i,
      11 => /toxicolog|toxikolog/i, 12 => /ecolog|umwelt/i, 13 => /disposal|entsorgung/i,
      14 => /transport/i, 15 => /regulat|rechtsvorschrift/i, 16 => /other|sonstige/i
    }.freeze

    attr_reader :style

    # The layout is read off the headings, since one vendor prints both.
    def self.detect(lines)
      HEADINGS.keys.map { |style| new(lines, style) }.max_by { |sections| sections.found.length }
    end

    def initialize(lines, style)
      @lines = Array(lines)
      @style = style
      @pattern = HEADINGS.fetch(style)
    end

    # nil when the heading is missing or appears more than once.
    def lines_of(number)
      return nil if headings[number].nil? || ambiguous?(number)

      first = headings[number][:index] + 1
      last = following_index(number) - 1
      first > last ? [] : @lines[first..last]
    end

    # A second run of the chain, as in a sheet printed twice, or a heading whose bounds
    # a numbered body line leaves undecided; a numbered body line the chain skipped is not.
    def ambiguous?(number)
      repeated_headings.key?(number) || unsettled.include?(number)
    end

    def title(number)
      headings[number]&.fetch(:title)
    end

    def found
      headings.keys.sort
    end

    private

    def following_index(number)
      later = headings.keys.select { |num| num > number }.min
      later ? headings[later][:index] : @lines.length
    end

    # Only a run 1, 2, 3, ... counts, so a numbered list inside the body cannot pose as a heading.
    def headings
      @headings ||= settle(chain(candidates))
    end

    def unsettled
      headings
      @unsettled
    end

    # A rival with the same number inside a heading's span wins only if it alone reads like the
    # heading and the chained one does not; otherwise the bounds on both sides are undecided.
    def settle(run)
      @unsettled = []
      run.each_key do |number|
        rivals = rivals(run, number)
        next if rivals.empty? || title_like?(run[number])

        known = rivals.select { |rival| title_like?(rival) }
        if known.one?
          run[number] = known.first
        else
          @unsettled.push(number - 1, number)
        end
      end
      run
    end

    def rivals(run, number)
      from = run[number][:index]
      to = run[number + 1]&.fetch(:index) || @lines.length
      candidates.select { |candidate| candidate[:num] == number && candidate[:index].between?(from + 1, to - 1) }
    end

    def title_like?(candidate)
      TITLE_WORDS[candidate[:num]].match?(candidate[:title])
    end

    # A repeat must restate at least half the chain under the same titles, so a numbered list is no copy.
    def repeated_headings
      @repeated_headings ||= begin
        last = headings.values.pluck(:index).max
        repeat = last ? chain(candidates.select { |candidate| candidate[:index] > last }) : {}
        copy?(repeat) ? repeat : {}
      end
    end

    def copy?(repeat)
      same = repeat.count { |number, candidate| same_first_word?(candidate, headings[number]) }
      repeat.length > 1 && repeat.length * 2 >= headings.length && same * 2 > repeat.length
    end

    def same_first_word?(candidate, heading)
      word = candidate[:title][/\p{L}+/]
      word.present? && heading.present? && heading[:title][/\p{L}+/]&.casecmp?(word)
    end

    def chain(found)
      found.each_with_object({}) do |candidate, run|
        run[candidate[:num]] = candidate if candidate[:num] == run.length + 1
      end
    end

    def candidates
      @candidates ||= @lines.each_with_index.filter_map do |line, index|
        match = line.strip.match(@pattern)
        next if match.nil?

        number = match[1].to_i
        next unless number.between?(1, MAX_SECTION)

        { num: number, index: index, title: match[2].strip }
      end
    end
  end
end
