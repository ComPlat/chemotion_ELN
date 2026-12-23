# frozen_string_literal: true

module Chemotion
  # The shape templates of the surface chemistry editor and Ketcher: their default sizes and pictures.
  module SurfaceTemplates
    CATALOGUE = Rails.public_path.join('json/surfaceChemistryShapes.json')
    DATA_URI_PREFIX = 'data:image/svg+xml;base64,'

    module_function

    def ids
      templates.keys
    end

    # @return [Array(Float, Float), nil] the [height, width] of a new shape
    def size(template_id)
      templates.dig(template_id, :size)
    end

    # A template whose picture was cropped to its own proportions keeps them in any box; the others are stretched
    # to their box, as Ketcher draws them (a surface, for example, is stretched on purpose).
    def keep_proportions?(template_id)
      templates.dig(template_id, :keep_proportions) == true
    end

    # @return [String, nil] the picture of a template as a data URI
    def data_uri(template_id)
      path = picture_path(template_id)
      "#{DATA_URI_PREFIX}#{Base64.strict_encode64(path.binread)}" if path
    end

    # @return [Integer, nil] the length of .data_uri, without reading the picture
    def data_uri_size(template_id)
      path = picture_path(template_id)
      DATA_URI_PREFIX.size + ((path.size + 2) / 3 * 4) if path
    end

    def picture_path(template_id)
      template = templates[template_id]
      Rails.public_path.join('polymerShapes', template[:category], "#{template[:icon]}.svg") if template
    end

    # Only a successful read is kept, so a failed one is tried again.
    def templates
      @templates ||= JSON.parse(File.read(CATALOGUE)).flat_map do |category, tabs|
        tabs.flat_map { |tab| tab['subTabs'] }.flat_map { |group| group['shapes'] }.map do |shape|
          [shape['template_id'], { category: category, icon: shape['iconName'],
                                   size: [shape['height'].to_f, shape['width'].to_f],
                                   keep_proportions: shape['keepProportions'] == true }]
        end
      end.to_h
    end
  end
end
