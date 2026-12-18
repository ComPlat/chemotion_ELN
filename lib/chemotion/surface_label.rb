# frozen_string_literal: true

module Chemotion
  # The text of a shape label: runs of text with the formatting they share, for example
  # [{ text: 'H' }, { text: '2', sub: true }, { text: 'O' }]. dx/dy is its position from the shape centre.
  class SurfaceLabel
    DRAFT_STYLES = { 'BOLD' => :bold, 'ITALIC' => :italic, 'UNDERLINE' => :underline,
                     'SUBSCRIPT' => :sub, 'SUPERSCRIPT' => :sup }.freeze
    PART_STYLES = { 'bold' => :bold, 'italic' => :italic, 'underline' => :underline,
                    'subscript' => :sub, 'superscript' => :sup }.freeze
    BLOCK_STYLES = { 'b' => :bold, 'i' => :italic, 'u' => :underline, 'sub' => :sub, 'sup' => :sup }.freeze
    ALIAS = /\At_\d+(?:_(\d+))?\z/.freeze

    attr_reader :runs, :dx, :dy

    def initialize(runs, d_x, d_y)
      @runs = runs
      @dx = d_x.to_f
      @dy = d_y.to_f
    end

    class << self
      # @param line [String] "index#key#t_<template>_<index>#content", or the same without the key
      # @return [Array(Integer, Array<Hash>), nil] the label's shape (counted among the shapes) and its runs
      def parse_text_node(line)
        index, *rest = line.split('#', -1)
        rest.shift unless ALIAS.match?(rest[0].to_s)
        number = ALIAS.match(rest.shift.to_s)
        return unless number

        shape = Integer(number[1] || index, 10, exception: false)
        [shape, parse_content(rest.join('#'))] if shape
      end

      # @param label [Hash] the label of a SurfaceChemistry entry
      def block_runs(label)
        merge((label['runs'] || [{ 't' => label['text'] }]).map { |run| run(run['t'], run, BLOCK_STYLES) })
      end

      private

      def parse_content(content)
        data = parse_json(content)
        return draft_runs(data['blocks']) if data['blocks'].is_a?(Array)
        return paragraph_runs(data['paragraphs']) if data['paragraphs'].is_a?(Array)

        merge([{ text: content }])
      end

      def parse_json(content)
        data = JSON.parse(content)
        data.is_a?(Hash) ? data : {}
      rescue JSON::ParserError
        {}
      end

      def draft_runs(blocks)
        merge(lines_to_runs(blocks) { |block| draft_block_runs(block) })
      end

      def paragraph_runs(paragraphs)
        merge(lines_to_runs(paragraphs) do |paragraph|
          hashes(paragraph['parts']).map { |part| run(part['text'], part, PART_STYLES) }
        end)
      end

      # Labels have one line: a space separates blocks or paragraphs.
      def lines_to_runs(items, &block)
        hashes(items).map(&block).flat_map { |runs| [{ text: ' ' }, *runs] }.drop(1)
      end

      def hashes(items)
        items.is_a?(Array) ? items.grep(Hash) : []
      end

      def run(text, source, styles)
        { text: text.to_s }.merge(styles.select { |name, _| source[name] }.values.index_with(true))
      end

      # Draft.js counts UTF-16 units, so a character outside the BMP counts as two.
      def draft_block_runs(block)
        ranges = draft_ranges(block)
        offset = 0
        block['text'].to_s.each_char.map do |char|
          styles = ranges.filter_map { |style, range| style if range.cover?(offset) }
          offset += char.ord > 0xFFFF ? 2 : 1
          { text: char }.merge(styles.index_with(true))
        end
      end

      def draft_ranges(block)
        hashes(block['inlineStyleRanges']).filter_map do |item|
          style = DRAFT_STYLES[item['style']]
          from, length = item.values_at('offset', 'length')
          [style, from...(from + length)] if style && [from, length].all?(Integer)
        end
      end

      def merge(runs)
        runs.each_with_object([]) do |run, merged|
          text = run[:text].gsub(/\r\n|\r|\n/, ' ')
          next if text.empty?

          if merged.any? && merged.last.except(:text) == run.except(:text)
            merged.last[:text] += text
          else
            merged << run.merge(text: text)
          end
        end
      end
    end
  end
end
