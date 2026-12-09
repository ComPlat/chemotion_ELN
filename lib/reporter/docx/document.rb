module Reporter
  module Docx
    class Document
      attr_reader :objs, :contents
      def initialize(args)
        @objs = args[:objs]
        @index_offset = args.fetch(:index_offset, 0)
        @spl_settings = args[:spl_settings]
        @rxn_settings = args[:rxn_settings]
        @si_rxn_settings = args[:si_rxn_settings]
        @configs = args[:configs]
        @contents = Array.new
        @img_format = args[:img_format]
        @font_family = args[:font_family]
        @template = args[:template]
        @mol_serials = args[:mol_serials]
        @template_path = args[:template_path]
        @std_rxn = args[:std_rxn]
      end

      def convert
        objs.each_with_index do |obj, i|
          obj_os = OpenStruct.new(obj)
          contents.push(to_content(obj_os, i))
        end
        contents
      end

      private
      def to_content(obj, index)
        type_name = obj.type.capitalize
        "Reporter::Docx::Detail#{type_name}".constantize.new(
          "#{type_name.downcase}": obj,
          index: @index_offset + index,
          spl_settings: @spl_settings,
          rxn_settings: @rxn_settings,
          si_rxn_settings: @si_rxn_settings,
          configs: @configs,
          not_last: index < objs.size - 1,
          img_format: @img_format,
          font_family: @font_family,
          template: @template,
          mol_serials: @mol_serials,
          std_rxn: @std_rxn,
        ).content
      end

    end
  end
end
