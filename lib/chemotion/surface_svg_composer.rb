# frozen_string_literal: true

module Chemotion
  # Draws a surface chemistry molfile: Indigo draws the structure, and the shapes and labels are placed on it at
  # their exact positions. The position and scale of the structure are measured, never guessed. If they cannot be
  # checked, there is no picture.
  #
  # Inside the picture, 1 molfile unit is 40 px and y points down, as in the surface chemistry editor.
  class SurfaceSvgComposer
    # Change this when the same drawing should get a different picture.
    VERSION = 2
    UNIT = 40.0
    PADDING = 10
    FONT_SIZE = 13
    SMALL_FONT_SIZE = 10
    # How far a baseline is below the middle of the text, and the shifts for sub- and superscript.
    BASELINE = FONT_SIZE * 0.35
    SUB_SHIFT = 3
    SUP_SHIFT = -6
    CHARACTER_WIDTH = FONT_SIZE * 0.6
    # Every shape has its own copy of the template picture, and the largest one takes more than 1 MB.
    MAX_IMAGES_SIZE = 50_000_000
    # Indigo scales a picture by its mean bond length, but counts a longer one as this.
    MAX_MEAN_BOND_LENGTH = 2.5
    STYLES = { bold: 'font-weight="700"', italic: 'font-style="italic"', underline: 'text-decoration="underline"',
               sub: %(font-size="#{SMALL_FONT_SIZE}px"), sup: %(font-size="#{SMALL_FONT_SIZE}px") }.freeze
    KEY = 'data-surface-key'
    INVALID_XML = /[^\u0009\u000A\u000D -\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/.freeze

    class << self
      # Molfiles come from many programs, so nothing that is wrong with one may stop a sample from being saved.
      #
      # @return [String, nil] the sanitized picture, or nil (and a log entry) when there is no reliable one
      def render(molfile)
        render!(molfile)
      rescue StandardError => e
        Rails.logger.error("Surface chemistry picture: #{e.class}: #{e.message}")
        nil
      end

      # @raise [SurfaceCtab::Error] when there is no reliable picture
      def render!(molfile)
        new(Chemotion::SurfaceDrawing.new(molfile)).render
      end

      # Whether +svg+ is the picture this version draws for +molfile+.
      def current?(svg, molfile)
        key = stored_key(svg)
        key.present? && key == new(Chemotion::SurfaceDrawing.new(molfile)).key
      rescue StandardError
        false
      end

      private

      # Reads only as far as the outermost element, because the embedded shapes make pictures large.
      def stored_key(svg)
        root = Nokogiri::XML::Reader(svg.to_s).find { |node| node.node_type == Nokogiri::XML::Reader::TYPE_ELEMENT }
        root.attribute(KEY) if root&.name == 'svg'
      end
    end

    def initialize(drawing)
      @drawing = drawing
    end

    def key
      "#{VERSION}-#{@drawing.key}"
    end

    def render
      raise Chemotion::SurfaceCtab::Error, 'the shapes are too large for one picture' if images_size > MAX_IMAGES_SIZE

      @structure = Chemotion::SurfaceIndigoSvg.new(indigo_svg, @drawing)
      Chemotion::Sanitizer.scrub_svg(document, remap_glyph_ids: true)
    end

    private

    def images_size
      @drawing.shapes.map(&:template_id).tally.sum do |id, count|
        count * Chemotion::SurfaceTemplates.data_uri_size(id)
      end
    end

    def indigo_svg
      svg = IndigoService.new(@drawing.render_ctab, 'image/svg+xml', indigo_options).render_structure unless
        IndigoService.disabled?
      svg.presence || raise(Chemotion::SurfaceCtab::Error, 'Indigo did not return a picture')
    end

    # IndigoService multiplies scale_factor by 0.75, and Indigo rounds the result down to whole pixels. The exact
    # scale is measured afterwards.
    def indigo_options
      length = [(UNIT * [@drawing.mean_bond_length, MAX_MEAN_BOND_LENGTH].min).floor, 1].max
      { scale_factor: (length + 0.5) / 0.75, label_font_size: FONT_SIZE }
    end

    def document
      (left, width), (top, height) = extent.transpose.map { |values| padded(*values.minmax) }
      <<~SVG.delete("\n")
        <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"
         width="#{width}" height="#{height}" viewBox="0 0 #{width} #{height}" #{KEY}="#{key}">
        <g transform="translate(#{number(-left)},#{number(-top)})">#{layers}</g></svg>
      SVG
    end

    # @return [Array(Float, Integer)] where the picture starts, and its size
    def padded(from, to)
      [from - PADDING, (to - from + (2 * PADDING)).ceil]
    end

    def layers
      matrix = structure_matrix.join(',')
      %(<g data-part="structure" transform="matrix(#{matrix})">#{@structure.to_xml}</g>) +
        %(<g data-part="shapes">#{@drawing.shapes.map { |shape| image(shape) }.join}</g>) +
        %(<g data-part="labels">#{locked_texts.join}#{labelled.map { |shape| label(shape) }.join}</g>)
    end

    # --- Positions ---

    def structure_matrix
      factor = UNIT / @structure.scale
      x, y = @structure.position(0, 0)
      [factor, 0, 0, factor, -x * factor, -y * factor].map { |n| n.round(6) }
    end

    def extent
      @extent ||= begin
        factor, _, _, _, x, y = structure_matrix
        structure = @structure.extent(FONT_SIZE).map { |px, py| [(px * factor) + x, (py * factor) + y] }
        structure + @drawing.shapes.flat_map { |shape| box_corners(*box(shape)) } + text_corners
      end
    end

    def text_corners
      labels = labelled.flat_map do |shape|
        x, y = label_position(shape)
        box_corners(x, y - (FONT_SIZE / 2.0), shape.label.runs.sum { |run| run[:text].size } * CHARACTER_WIDTH,
                    FONT_SIZE)
      end
      labels + @drawing.locked.flat_map do |atom|
        x, y = atom_position(atom)
        box_corners(x - CHARACTER_WIDTH, y - (FONT_SIZE / 2.0), 2 * CHARACTER_WIDTH, FONT_SIZE)
      end
    end

    def box_corners(x_pos, y_pos, width, height)
      [[x_pos, y_pos], [x_pos + width, y_pos + height]]
    end

    def atom_position(atom)
      [@drawing.atoms[atom].x * UNIT, -@drawing.atoms[atom].y * UNIT]
    end

    def box(shape)
      [(shape.x - (shape.width / 2)) * UNIT, -(shape.y + (shape.height / 2)) * UNIT,
       shape.width * UNIT, shape.height * UNIT]
    end

    def label_position(shape)
      [(shape.x + shape.label.dx) * UNIT, -(shape.y + shape.label.dy) * UNIT]
    end

    # --- Elements ---

    # A picture is stretched to its box, as in Ketcher. Pictures that were cropped keep their proportions instead:
    # shapes saved before keep their older, larger box, and the picture is centred in it.
    def image(shape)
      x, y, width, height = box(shape).map { |n| number(n) }
      fit = Chemotion::SurfaceTemplates.keep_proportions?(shape.template_id) ? 'xMidYMid meet' : 'none'
      %(<image data-atom="#{shape.atom}" x="#{x}" y="#{y}" width="#{width}" height="#{height}" ) +
        %(preserveAspectRatio="#{fit}" xlink:href="#{Chemotion::SurfaceTemplates.data_uri(shape.template_id)}"/>)
    end

    def locked_texts
      @drawing.locked.map { |atom| text(%(data-atom="#{atom}" text-anchor="middle"), atom_position(atom), 'R#') }
    end

    def labelled
      @drawing.shapes.select(&:label)
    end

    def label(shape)
      text(%(data-label="#{shape.atom}" xml:space="preserve"), label_position(shape), spans(shape.label.runs))
    end

    # The baseline is given by y: not every program that reads these pictures knows dominant-baseline.
    def text(attributes, position, content)
      x, y = position
      %(<text #{attributes} x="#{number(x)}" y="#{number(y + BASELINE)}" font-family="Arial" ) +
        %(font-size="#{FONT_SIZE}px" fill="#000000">#{content}</text>)
    end

    # dy is relative to the text before it, so each run moves from that baseline to its own.
    def spans(runs)
      baseline = 0
      runs.filter_map do |run|
        content = run[:text].gsub(INVALID_XML, '')
        next if content.empty?

        shift = baseline_of(run) - baseline
        baseline = baseline_of(run)
        "<tspan#{span_attributes(run, shift)}>#{ERB::Util.html_escape(content)}</tspan>"
      end.join
    end

    def baseline_of(run)
      return SUB_SHIFT if run[:sub]

      run[:sup] ? SUP_SHIFT : 0
    end

    def span_attributes(run, shift)
      styles = STYLES.select { |style, _| run[style] }.values.uniq
      styles.unshift(%(dy="#{shift}")) unless shift.zero?
      styles.map { |attribute| " #{attribute}" }.join
    end

    def number(value)
      rounded = value.round(3)
      rounded == rounded.to_i ? rounded.to_i : rounded
    end
  end
end
