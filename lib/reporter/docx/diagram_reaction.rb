module Reporter
  module Docx
    class DiagramReaction < Diagram

      private

      def set_svg(products_only)
        si = @template == 'supporting_information'
        show_yield = !si
        if products_only
          @svg_data = SVG::ProductsComposer
                      .new(materials_svg_paths,
                           is_report: true,
                           show_yield: show_yield,
                           supporting_information: si)
                      .compose_svg
        else
          @svg_data = SVG::ReactionComposer
                      .new(materials_svg_paths,
                           solvents: solvents,
                           temperature: temperature_svg_paths,
                           duration: obj.duration,
                           conditions: obj.conditions,
                           is_report: true,
                           show_yield: show_yield,
                           supporting_information: si)
                      .compose_reaction_svg
        end
      end

      def load_svg_paths
        paths = {}
        svg_text_path = Proc.new do |s|
          text = (s[:name].presence || s[:sum_formula].presence || s[:molecule]&.dig(:iupac_name)) || ''
          "svg_text/#{text}"
        end
        # A material without a picture is shown by its name, as in Reaction#scheme_material_svg_paths.
        svg_path = proc { |m| (m[:get_svg_path] unless m[:show_label] == true) || svg_text_path.call(m) }

        paths[:starting_materials] = obj.starting_materials.map(&svg_path)
        paths[:reactants] = obj.reactants.map(&svg_path)
        paths[:reactants] += Array(obj.reactant_sbmm_samples).map do |sbmm|
          label = sbmm[:name].presence || sbmm[:short_label].presence || sbmm[:external_label].presence
          "svg_text/#{label}" if label.present?
        end.compact
        paths[:products] = obj.products.map { |p| [svg_path.call(p), p[:equivalent]] }
        @materials_svg_paths = paths
      end

      def solvents
        obj.solvents.present? ? obj.solvents.map{ |s| s[:preferred_tag] } : [obj.solvent]
      end

      def temperature_svg_paths
        [obj.temperature_display_with_unit].reject{|c| c.blank?}.join(", ")
      end
    end
  end
end
