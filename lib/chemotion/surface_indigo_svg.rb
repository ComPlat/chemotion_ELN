# frozen_string_literal: true

module Chemotion
  # Indigo's picture of SurfaceDrawing#render_ctab. It finds the exact position and scale from the reference
  # atoms, checks them, and then turns the picture into the structure below the shapes: without the reference
  # atoms and the letters of the pseudo-atoms, and with the bonds drawn up to the shapes.
  # rubocop:disable Metrics/ClassLength -- one pass over one picture; its steps share the scale and position
  class SurfaceIndigoSvg
    # A straight line, in pixels of the picture.
    Line = Struct.new(:node, :matrix, :ends)
    Glyph = Struct.new(:node, :id, :position)

    # Largest allowed difference between the expected and the drawn position of an atom, in pixels.
    TOLERANCE = 0.2
    NUMBER = /-?\d+(?:\.\d+)?(?:e-?\d+)?/i.freeze
    LINE_PATH = /\A\s*M\s+(#{NUMBER})\s+(#{NUMBER})\s+L\s+(#{NUMBER})\s+(#{NUMBER})\s*\z/.freeze
    IDENTITY = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0].freeze
    XLINK = 'http://www.w3.org/1999/xlink'
    OUTSIDE_DEFS = '[not(ancestor::*[local-name()="defs"])]'

    # Limits for the lines of a bond, in units: Indigo ends them up to GAP before a letter. The lines of double
    # and triple bonds run up to SIDE beside the axis, and can start that far behind the other atom.
    GAP = 0.6
    SIDE = 0.25
    PARALLEL = 0.1

    attr_reader :scale

    def initialize(svg, drawing)
      @drawing = drawing
      @doc = Nokogiri::XML(svg)
      @layers = Chemotion::SurfaceIndigoLayers.new(@doc).unpack
      @lines = path_nodes.filter_map { |node| read_line(node) }
      @glyphs = @doc.xpath("//*[local-name()='use']#{OUTSIDE_DEFS}").map { |node| read_glyph(node) }
      calibrate
      remove_pseudo_atoms
      index_lines
      shapes = drawing.shapes.index_by(&:atom)
      @drawing.bonds.each { |bond| connect(bond, shapes) }
      remove_unused_glyphs
    end

    # @return [Array(Float, Float)] the pixel position of a molfile position
    def position(x_pos, y_pos)
      [@origin[0] + (x_pos * scale), @origin[1] - (y_pos * scale)]
    end

    def to_xml
      @doc.root.element_children.map { |node| node.to_xml(indent: 0) }.join
    end

    # @return [Array<Array(Float, Float)>] points around everything that is drawn
    def extent(font_size)
      glyphs = @glyphs.flat_map do |glyph|
        x, y = glyph.position
        [[x, y - font_size], [x + font_size, y + (font_size / 2.0)]]
      end
      glyphs + path_nodes.flat_map { |node| path_points(node) }
    end

    private

    def path_nodes
      @doc.xpath("//*[local-name()='path']#{OUTSIDE_DEFS}")
    end

    def matrix(node)
      numbers = node['transform'].to_s.scan(NUMBER).map(&:to_f)
      numbers.size == 6 ? numbers : IDENTITY
    end

    def apply(matrix, x_pos, y_pos)
      a, b, c, d, e, f = matrix
      [(a * x_pos) + (c * y_pos) + e, (b * x_pos) + (d * y_pos) + f]
    end

    def path_points(node)
      node['d'].to_s.scan(NUMBER).map(&:to_f).each_slice(2).select(&:last).map { |x, y| apply(matrix(node), x, y) }
    end

    def read_line(node)
      return unless LINE_PATH.match?(node['d'].to_s)

      Line.new(node, matrix(node), path_points(node))
    end

    def read_glyph(node)
      id = node.attribute_with_ns('href', XLINK)&.value || node['href']
      Glyph.new(node, id, [node['x'].to_f, node['y'].to_f])
    end

    def distance(from, to)
      Math.hypot(from[0] - to[0], from[1] - to[1])
    end

    # --- Position and scale ---

    # The reference atoms are left of everything else. Of their lines, the one to the pseudo-atom is leftmost.
    def calibrate
      count = Chemotion::SurfaceCtab::REFERENCE_BONDS.size
      found = @lines.sort_by { |line| line.ends.map(&:first).max }.first(count)
      raise_reference unless found.size == count

      stub, *triangle = found
      measure(triangle.flat_map(&:ends))
      check_reference(stub.ends, triangle.flat_map(&:ends))
      found.each { |line| remove(line.node) }
      @lines -= found
    end

    def measure(points)
      left, right = points.minmax_by(&:first)
      @scale = right[0] - left[0]
      raise_reference unless scale.positive?

      x, y = @drawing.reference.first
      @origin = [left[0] - (x * scale), left[1] + (y * scale)]
    end

    # Each corner of the triangle is the end of two lines, and the line to the pseudo-atom starts at the first one.
    def check_reference(stub_ends, triangle_ends)
      corners = @drawing.reference.first(3).map { |x, y| position(x, y) }
      raise_reference unless corners.all? { |corner| triangle_ends.count { |point| at?(point, corner) } == 2 }
      raise_reference unless stub_ends.any? { |point| at?(point, corners[0]) }
    end

    def at?(point, expected)
      distance(point, expected) <= TOLERANCE
    end

    def raise_reference
      raise Chemotion::SurfaceCtab::Error, 'the reference atoms are not where they should be'
    end

    # --- Letters of pseudo-atoms ---

    def remove_pseudo_atoms
      bonded_at, lone_at = @drawing.reference.last(2).map { |x, y| position(x, y) }
      lone = @glyphs.min_by { |glyph| distance(glyph.position, lone_at) } || raise_reference
      same = @glyphs.select { |glyph| glyph.id == lone.id } - [lone]
      bonded = same.min_by { |glyph| distance(glyph.position, bonded_at) } || raise_reference
      found = match_atoms(same - [bonded], [offset(lone, lone_at), offset(bonded, bonded_at)])
      remove_glyphs([lone, bonded, *found])
    end

    def remove_glyphs(glyphs)
      glyphs.each do |glyph|
        remove(glyph.node)
        @layers.remove_area(glyph.position)
      end
      @glyphs -= glyphs
    end

    def offset(glyph, atom_position)
      raise_reference if distance(glyph.position, atom_position) > scale / 2

      [glyph.position[0] - atom_position[0], glyph.position[1] - atom_position[1]]
    end

    def match_atoms(glyphs, offsets)
      (@drawing.shapes.map(&:atom) + @drawing.locked).map do |atom|
        expected = position(@drawing.atoms[atom].x, @drawing.atoms[atom].y)
        glyph = glyphs.find { |g| offsets.any? { |x, y| at?(g.position, [expected[0] + x, expected[1] + y]) } }
        raise Chemotion::SurfaceCtab::Error, "atom #{atom + 1} is not where it should be" unless glyph

        glyphs -= [glyph]
        glyph
      end
    end

    def remove(node)
      parent = node.parent
      node.remove
      parent.remove if parent.name == 'g' && parent.element_children.empty?
    end

    def remove_unused_glyphs
      used = @glyphs.map { |glyph| glyph.id.delete_prefix('#') }
      @doc.xpath('//*[local-name()="defs"]//*[@id]').each { |node| node.remove unless used.include?(node['id']) }
    end

    # --- Bonds to shapes ---

    def connect(bond, shapes)
      [[bond.to, bond.from], [bond.from, bond.to]].each do |atom, other|
        shape = shapes[atom]
        next unless shape

        bond.dative && atom == bond.to ? move_arrow(shape, other) : extend_lines(shape, other)
      end
    end

    # @return [Array] the position of the shape, the unit vector from +other+ to it, and their distance
    def axis(shape, other)
      centre = position(shape.x, shape.y)
      from = position(@drawing.atoms[other].x, @drawing.atoms[other].y)
      length = distance(centre, from)
      [centre, [(centre[0] - from[0]) / length, (centre[1] - from[1]) / length], length]
    end

    # How far a point is before the shape along the axis, and how far it is beside the axis.
    def along(point, centre, direction)
      x = centre[0] - point[0]
      y = centre[1] - point[1]
      [(x * direction[0]) + (y * direction[1]), ((x * direction[1]) - (y * direction[0])).abs]
    end

    # The end of a bond near a shape is never further from its centre than this.
    def index_lines
      @grid = Chemotion::SurfaceGrid.new(((GAP + SIDE) * scale) + TOLERANCE)
      @lines.each { |line| @grid.add(line, line.ends) }
    end

    # The lines of the bond between a shape and +other+, with the number of the end near the shape. Repeated
    # units are drawn once, so a bond to a shape could be missing from the picture.
    def bond_lines(centre, direction, length)
      check_drawn(@grid.near(centre).filter_map do |line|
        places = line.ends.map { |point| along(point, centre, direction) }
        near, far = places.sort_by(&:first)
        [line, places.index(near)] if on_bond?(near, far, length) && parallel?(near, far)
      end)
    end

    def check_drawn(lines)
      raise Chemotion::SurfaceCtab::Error, 'a bond to a shape is not drawn' if lines.empty? && @drawing.repeated_units?

      lines
    end

    def on_bond?(near, far, length)
      near[0].between?(-TOLERANCE, GAP * scale) && far[0].between?(length / 4, length + (SIDE * scale))
    end

    def parallel?(near, far)
      [near[1], far[1]].max <= SIDE * scale && (near[1] - far[1]).abs <= PARALLEL * (far[0] - near[0])
    end

    def extend_lines(shape, other)
      centre, direction, length = axis(shape, other)
      bond_lines(centre, direction, length).each do |line, near|
        gap, = along(line.ends[near], centre, direction)
        line.ends[near] = moved(line.ends[near], direction, gap)
        write(line)
      end
    end

    # The image would hide an arrowhead at the centre of the shape, so it goes to the edge.
    def move_arrow(shape, other)
      centre, direction, length = axis(shape, other)
      line, near = bond_lines(centre, direction, length).first
      return unless line

      edge = edge_distance(shape, direction)
      return if edge > length - (GAP * scale)

      tip = line.ends[near]
      gap, = along(tip, centre, direction)
      move_head(line, tip, direction, gap - edge)
      line.ends[near] = moved(tip, direction, gap - edge)
      write(line)
    end

    # How far the edge of the shape's box is from its centre, in pixels.
    def edge_distance(shape, direction)
      [shape.width / 2 / direction[0].abs, shape.height / 2 / direction[1].abs].min * scale
    end

    def move_head(shaft, tip, direction, by_length)
      @grid.near(tip).each do |line|
        next if line == shaft || line.ends.none? { |point| at?(point, tip) }

        line.ends = line.ends.map { |point| moved(point, direction, by_length) }
        write(line)
      end
    end

    def moved(point, direction, by_length)
      [point[0] + (direction[0] * by_length), point[1] + (direction[1] * by_length)]
    end

    # Indigo only scales and moves its paths, so each axis is turned back on its own.
    def write(line)
      a, _, _, d, e, f = line.matrix
      points = line.ends.map { |x, y| [((x - e) / a).round(6), ((y - f) / d).round(6)].join(' ') }
      line.node['d'] = "M #{points.join(' L ')}"
      @grid.add(line, line.ends)
    end
  end
  # rubocop:enable Metrics/ClassLength
end
