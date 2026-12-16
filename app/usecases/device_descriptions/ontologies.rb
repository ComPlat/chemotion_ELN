# frozen_string_literal: true

module Usecases
  module DeviceDescriptions
    class Ontologies
      DETAIL_TAB = 'detail'
      ONTOLOGY_LAYER = 'ontology'

      def initialize
        @segment_klasses = details_segment_klasses
        @ontologies = []
      end

      def execute
        return [] if @segment_klasses.blank?

        @segment_klasses.each do |segment_klass|
          ontology_layer_fields(segment_klass).each do |field|
            next if field['ontology'].blank?

            set_ontologies(field, segment_klass)
          end
        end
        @ontologies.sort_by { |o| o['label'].downcase }
      end

      def details_segment_klasses
        Labimotion::SegmentKlass.placed_in('device_description', DETAIL_TAB)
      end

      def ontology_layer_fields(segment_klass)
        layers = segment_klass.properties_release&.dig('layers') || {}
        layers.values.select { |layer| layer['key'] == ONTOLOGY_LAYER }.flat_map { |layer| Array(layer['fields']) }
      end

      def set_ontologies(field, segment_klass)
        position = @ontologies.find_index { |o| o['short_form'] == field['ontology']['short_form'] }

        if position.present?
          unless @ontologies[position]['segment_ids'].include?(segment_klass.id)
            @ontologies[position]['segment_ids'].push(segment_klass.id)
          end
        else
          @ontologies << field['ontology'].merge({ 'segment_ids' => [segment_klass.id] })
        end
      end
    end
  end
end
