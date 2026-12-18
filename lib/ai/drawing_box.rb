# frozen_string_literal: true

module Ai
  # OpenBabel leaves a wide blank border around a drawing; this measures the
  # bonds and atom labels so the drawing can be cropped to the molecule.
  module DrawingBox
    MARGIN = 6
    LINE = /<line x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)"/.freeze
    LABEL = /<text x="([\d.]+)" y="([\d.]+)"[^>]*font-size="([\d.]+)"[^>]*>([^<]+)</.freeze

    module_function

    # @param drawing [String] OpenBabel SVG
    # @return [String, nil] "x y width height" for a viewBox, nil when nothing is drawn
    def view_box(drawing)
      points = bond_ends(drawing) + label_corners(drawing)
      return if points.empty?

      xs, ys = points.transpose
      "#{xs.min - MARGIN} #{ys.min - MARGIN} #{xs.max - xs.min + (2 * MARGIN)} #{ys.max - ys.min + (2 * MARGIN)}"
    end

    def bond_ends(drawing)
      drawing.scan(LINE).flat_map { |coords| coords.map(&:to_f).each_slice(2).to_a }
    end

    # A label starts at x and sits on baseline y; its glyphs are about 0.7 of the font size wide.
    def label_corners(drawing)
      drawing.scan(LABEL).flat_map do |x, y, size, text|
        x, y, size = [x, y, size].map(&:to_f)
        [[x, y - size], [x + (text.length * size * 0.7), y + (size * 0.25)]]
      end
    end
  end
end
