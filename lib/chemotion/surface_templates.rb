# frozen_string_literal: true

require 'mini_magick'

module Chemotion
  # The shape templates of the surface chemistry editor and Ketcher: their default sizes and pictures.
  module SurfaceTemplates
    CATALOGUE = Rails.public_path.join('json/surfaceChemistryShapes.json')
    DATA_URI_PREFIX = 'data:image/svg+xml;base64,'
    # Some templates embed a photo of about 1000 px, which a picture shows at about 50-100 px, so every shape
    # added about 1 MB to the picture. Photos are sent at most this many px wide or high.
    PHOTO_SIZE = 300
    PHOTO = %r{(data:image/png;base64,)((?:[A-Za-z0-9+/=\s]|&#1[03];)+)}.freeze

    module_function

    def ids
      templates.keys
    end

    # @return [Array(Float, Float), nil] the [height, width] of a new shape
    def size(template_id)
      templates.dig(template_id, :size)
    end

    # @return [String, nil] the picture of a template as a data URI
    def data_uri(template_id)
      svg = picture(template_id)
      "#{DATA_URI_PREFIX}#{Base64.strict_encode64(svg)}" if svg
    end

    # @return [Integer, nil] the length of .data_uri
    def data_uri_size(template_id)
      svg = picture(template_id)
      DATA_URI_PREFIX.size + ((svg.bytesize + 2) / 3 * 4) if svg
    end

    # The template picture with its photos made smaller, read once per template.
    def picture(template_id)
      @pictures ||= {}
      return @pictures[template_id] if @pictures.key?(template_id)

      path = picture_path(template_id)
      return unless path

      @pictures[template_id] = path.binread.gsub(PHOTO) do
        "#{Regexp.last_match(1)}#{smaller_photo(Regexp.last_match(2))}"
      end
    end

    # A photo that cannot be made smaller is kept as it is: a large picture is better than a wrong one.
    def smaller_photo(text)
      image = MiniMagick::Image.read(Base64.decode64(text.gsub(/&#1[03];|\s/, '')))
      return text if image.width <= PHOTO_SIZE && image.height <= PHOTO_SIZE

      image.resize("#{PHOTO_SIZE}x#{PHOTO_SIZE}>")
      image.strip
      Base64.strict_encode64(image.to_blob)
    rescue MiniMagick::Error, MiniMagick::Invalid => e
      Rails.logger.warn("Surface template photo kept at full size: #{e.message}")
      text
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
                                   size: [shape['height'].to_f, shape['width'].to_f] }]
        end
      end.to_h
    end
  end
end
