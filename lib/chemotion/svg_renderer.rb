# frozen_string_literal: true

require Rails.root.join('lib/ketcher_service/render_svg.rb')
require Rails.root.join('lib/chemotion/molfile_polymer_support')

module Chemotion
  # Draws a molfile. Only Chemotion::SurfaceSvgComposer draws shapes. Other molfiles go through a chain of
  # services, by default Ketcher and then Open Babel, until one returns a picture.
  class SvgRenderer
    # Renders SVG from molfile. Service order can be chosen or auto-detected from molfile.
    #
    # @param struct [String] The molfile structure to render
    # @param service [String, Symbol, nil] First service to try for a molfile without shapes: :indigo, :ketcher
    #   (default) or :open_babel
    # @return [String, nil] The rendered SVG, or nil if there is none
    def self.render_svg_from_molfile(struct, service: nil)
      has_shapes = Chemotion::MolfilePolymerSupport.has_polymer_content?(struct)
      return Chemotion::SurfaceSvgComposer.render(struct) if has_shapes

      render_struct = without_data_blocks(struct)
      service_chain(service).each do |name|
        rendered_svg = send(:"#{name}_service", render_struct)
        return sanitize_svg(remove_placeholder_paths(rendered_svg)) if rendered_svg.present?
      end

      nil
    end

    # Returns the ordered list of service names to try (e.g. %i[indigo ketcher open_babel]).
    def self.service_chain(service)
      case service.to_s.downcase
      when 'indigo' then %i[indigo ketcher open_babel]
      when 'open_babel' then %i[open_babel]
      else %i[ketcher open_babel]
      end
    end

    # The services may not know these blocks. An empty "> <PolymersList>" is common, see MolfilePolymerSupport.
    # In older files the list comes before "M  END", which must stay.
    def self.without_data_blocks(struct)
      Chemotion::MolfilePolymerSupport.to_utf8(struct)
                                      .gsub(/^> <PolymersList>\R.*?(?=^> <|^M  END|\z)/m, '')
                                      .gsub(%r{^> <TextNode>\R.*?^> </TextNode>\R?}m, '')
    end

    # A small ellipse placeholder: M x y C (6 numbers) C (6 numbers). Matches both known variants (0.44/0.39 and
    # 0.39/0.33).
    PLACEHOLDER_PATH = /M\s*[\d.]+\s+[\d.]+\s+C(?:\s*[\d.]+)(?:\s+[\d.]+){5}\s+C(?:\s*[\d.]+)(?:\s+[\d.]+){5}\s*/.freeze

    # Removes the small ellipse placeholder path sometimes emitted by Indigo (R# placeholder).
    # Matches path with fill="none", stroke-width 0.0166667, and the distinctive d curve.
    # @param svg [String] SVG markup
    # @return [String] SVG with matching path(s) removed, or original string if parse fails
    def self.remove_placeholder_paths(svg)
      return svg if svg.blank?

      doc = Nokogiri::XML(svg)
      placeholders = doc.xpath('//*[local-name()="path"]').select { |path| placeholder_path?(path) }
      return svg if placeholders.empty?

      placeholders.each(&:remove)
      doc.to_xml
    rescue StandardError
      svg
    end

    def self.placeholder_path?(path)
      path['fill'] == 'none' && path['stroke-width'].to_s.start_with?('0.016') &&
        path['d'].to_s.match?(PLACEHOLDER_PATH)
    end

    # Sanitizes the rendered SVG
    #
    # @param svg [String] The SVG to sanitize
    # @return [String, nil] The sanitized SVG, or nil if input is blank or sanitization fails
    def self.sanitize_svg(svg)
      return nil if svg.blank?

      sanitized = Chemotion::Sanitizer.scrub_svg(svg, remap_glyph_ids: true)
      # Return nil if sanitization resulted in empty or blank string
      sanitized.presence
    rescue StandardError => e
      Rails.logger.error("SVG sanitization failed: #{e.message}")
      # Return nil on error to ensure we don't return unsanitized content
      nil
    end

    # Attempts to render SVG using IndigoService
    #
    # @param struct [String] The molfile structure to render
    # @return [String, nil] The rendered SVG, or nil if rendering fails or is disabled
    def self.indigo_service(struct)
      return nil if IndigoService.disabled?

      IndigoService.new(struct).render_structure.presence
    end

    # Attempts to render SVG using KetcherService
    #
    # @param struct [String] The molfile structure to render
    # @return [String, nil] The rendered SVG, or nil if rendering fails or is disabled
    def self.ketcher_service(struct)
      return nil if KetcherService.disabled?

      rendered_svg = render_svg(struct)
      rendered_svg.presence
    rescue StandardError => e
      Rails.logger.error("KetcherService exception: #{e.message}")
      nil
    end

    # Attempts to render SVG using OpenBabelService
    #
    # @param struct [String] The molfile structure to render
    # @return [String, nil] The rendered and processed SVG, or nil if rendering fails
    def self.open_babel_service(struct)
      rendered_svg = OpenBabelService.svg_from_molfile(struct)
      rendered_svg.presence
    rescue StandardError => e
      Rails.logger.error("❌ OpenBabelService failed: #{e.message}")
      nil
    end

    # Renders SVG from molfile using Ketcher service only
    #
    # @param molfile [String] The molfile structure to render
    # @return [String, nil] The rendered and processed SVG, or nil if rendering fails
    def self.render_svg(molfile)
      rendered_svg = KetcherService::RenderSvg.svg(molfile)
      return nil if rendered_svg.blank?

      svg = KetcherService::SVGProcessor.new(rendered_svg)
      svg.centered_and_scaled_svg
    rescue StandardError => e
      Rails.logger.error("Chemotion::SvgRenderer failed: #{e.message}")
      nil
    end
  end
end
