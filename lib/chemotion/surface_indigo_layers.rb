# frozen_string_literal: true

module Chemotion
  # With S-groups, Indigo clears the area behind each letter, and cairo writes each clearing as a layer: a filter
  # that draws everything before it (its destination) through a mask with a hole in it. SurfaceIndigoSvg reads
  # lines and letters only outside <defs>, so the layers are unpacked first: their content goes where the layers
  # were, followed by each cleared area as a white path, below the letters. Only the structure that Indigo writes
  # is accepted. Anything else raises, because it could hide part of the picture.
  class SurfaceIndigoLayers
    Area = Struct.new(:node, :corner)

    NUMBER = /-?\d+(?:\.\d+)?(?:e-?\d+)?/i.freeze
    TRANSLATE = /\A\s*translate\(\s*(#{NUMBER})\s*,\s*(#{NUMBER})\s*\)\s*\z/.freeze
    # A rectangle: four corners, closed, then a move back to the start.
    AREA = /\A\s*M (#{NUMBER}) (#{NUMBER})(?: L (#{NUMBER}) (#{NUMBER})){3} Z M #{NUMBER} #{NUMBER}\s*\z/.freeze
    URL = /\Aurl\(#([^)]+)\)\z/.freeze
    XLINK = 'http://www.w3.org/1999/xlink'
    # Not rgb(): the sanitizer turns every rgb() colour into black.
    WHITE = '#ffffff'
    EPSILON = 1e-6
    # Indigo clears an area that starts about 2 pixels from the corner of each letter.
    AREA_LIMIT = 4.0

    def initialize(doc)
      @doc = doc
      @ids = doc.xpath('//*[@id]').index_by { |node| node['id'] }
      @used = []
      @areas = []
    end

    def unpack
      roots = @doc.root.element_children.select { |node| node['filter'] }
      return self if roots.empty?

      @areas = roots.flat_map { |root| unpack_root(root) }
      @used.uniq.each(&:remove)
      raise_layer if @doc.at_xpath('//*[@filter or @mask or local-name()="filter" or local-name()="mask"]')
      self
    end

    # A letter that is removed must not leave its cleared area behind. The position is the bottom left corner of
    # the letter, in pixels of the picture.
    def remove_area(position)
      return if @areas.empty?

      area = @areas.min_by { |candidate| distance(candidate.corner, position) }
      unless distance(area.corner, position) <= AREA_LIMIT
        raise Chemotion::SurfaceCtab::Error, 'a cleared area of the picture is not where it should be'
      end

      area.node.remove
      @areas.delete(area)
    end

    private

    def raise_layer
      raise Chemotion::SurfaceCtab::Error, 'a layer of the picture is not as expected'
    end

    # Layer after layer, from the outermost one: each destination holds the next layer, the innermost one the
    # content. Every translation must cancel out, so the content keeps its place.
    def unpack_root(root)
      offset = translation(root)
      layer = root
      areas = []
      loop do
        inner, area = open_layer(layer, offset)
        areas.unshift(area)
        nested = inner.element_children.select { |node| node['filter'] }
        break move_content(root, inner, areas) if nested.empty?

        layer = nested_layer(inner, nested, offset)
      end
    end

    # A layer element only covers the picture with a rectangle that the filter replaces.
    def open_layer(layer, offset)
      raise_layer unless layer.element_children.all? { |node| node.name == 'rect' }
      destination = destination(layer)
      inner = only_child(destination)
      raise_layer unless same?(translation(inner), offset.map(&:-@))
      [inner, area(destination, offset)]
    end

    def nested_layer(inner, nested, offset)
      raise_layer unless inner.element_children.size == 1 && same?(translation(nested.first), offset)
      nested.first
    end

    def move_content(root, content, areas)
      raise_layer if content.at_xpath('.//*[@filter or @mask]')
      content.element_children.each { |node| root.add_previous_sibling(node) }
      areas.each { |area| root.add_previous_sibling(area.node) }
      root.remove
      areas
    end

    # The filter draws an empty source over the destination.
    def destination(layer)
      images = images(referenced(layer['filter'][URL, 1], 'filter'))
      source, destination = images.map { |node| referenced(href(node), 'g') }
      raise_layer unless only_child(source).element_children.empty?
      # The source draws nothing, so its mask has no effect.
      referenced(source['mask'][URL, 1], 'mask') if source['mask']
      destination
    end

    def images(filter)
      images = filter.element_children
      raise_layer unless images.map(&:name) == %w[feImage feImage feComposite] &&
                         images.first(2).pluck('result') == %w[source destination]
      images.first(2)
    end

    def area(destination, offset)
      group = masked_group(destination)
      raise_layer unless same?(translation(group), offset.map(&:-@))
      path = area_path(group)
      Area.new(white_path(path), corner(path))
    end

    # The mask is the inverted compositing group.
    def masked_group(destination)
      use = only_child(referenced(destination['mask'].to_s[URL, 1], 'mask'), 'use')
      referenced(use['filter'].to_s[URL, 1], 'filter')
      referenced(href(use), 'g')
    end

    def area_path(group)
      paths = group.element_children.reject { |node| node.name == 'rect' }
      raise_layer unless paths.size == 1 && paths.first.name == 'path' && AREA.match?(paths.first['d'].to_s)
      paths.first['d']
    end

    def corner(path)
      xs, ys = path.scan(NUMBER).first(8).map(&:to_f).each_slice(2).to_a.transpose
      [xs.min, ys.max]
    end

    def white_path(path)
      node = @doc.create_element('path', 'fill' => WHITE, 'd' => path)
      node.namespace = @doc.root.namespace
      node
    end

    def referenced(id, name)
      node = @ids[id.to_s.delete_prefix('#')]
      raise_layer unless node&.name == name

      @used << node
      node
    end

    def href(node)
      node.attribute_with_ns('href', XLINK)&.value || node['href']
    end

    def only_child(node, name = 'g')
      children = node.element_children
      raise_layer unless children.size == 1 && children.first.name == name

      children.first
    end

    def translation(node)
      match = TRANSLATE.match(node['transform'].to_s) || raise_layer
      [match[1].to_f, match[2].to_f]
    end

    def distance(from, to)
      Math.hypot(from[0] - to[0], from[1] - to[1])
    end

    def same?(point, other)
      point.zip(other).all? { |a, b| (a - b).abs <= EPSILON }
    end
  end
end
