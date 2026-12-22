# frozen_string_literal: true

module Usecases
  module DeviceDescriptions
    class Update
      attr_reader :params, :device_description, :current_user

      def initialize(params, device_description, current_user)
        @params = params
        @device_description = device_description
        @segments = params[:segments] || []
        @current_user = current_user
        @klass_ids_to_destroy = []
      end

      def execute
        ActiveRecord::Base.transaction do
          attributes = remove_ontologies_marked_as_deleted

          device_description.update!(attributes.except(:segments))
          save_segments
        end
        device_description.destroy_segments(@klass_ids_to_destroy) if @klass_ids_to_destroy.any?
        device_description.reload
      end

      private

      def remove_ontologies_marked_as_deleted
        return params if params[:ontologies].blank?

        deleted, kept = params[:ontologies].partition { |ontology| ontology[:is_deleted] }
        kept_klass_ids = kept.flat_map { |ontology| (ontology[:segments] || []).map { |s| s[:segment_klass_id].to_s } }
        deleted.each { |ontology| remove_segments_of_deleted_ontology(ontology, kept_klass_ids) }
        params[:ontologies] = kept
        params
      end

      def remove_segments_of_deleted_ontology(ontology, kept_klass_ids)
        return if ontology[:segments].blank?

        ontology[:segments].each do |segment|
          next if kept_klass_ids.include?(segment[:segment_klass_id].to_s)

          @klass_ids_to_destroy << segment[:segment_klass_id]
          idx = @segments.index { |s| s[:segment_klass_id] == segment[:segment_klass_id] }
          @segments.delete_at(idx) if idx.present?
        end
      end

      def segments_to_save
        segments = []
        @segments.each do |segment|
          dd_index = device_description.segments.index { |s| s[:id] == segment[:id] }
          dd_segment = dd_index && device_description.segments[dd_index]
          layer = dd_segment.present? ? dd_segment.properties['layers'] : []
          next if dd_index.present? && layer == segment['properties']['layers']

          segments << segment.merge('properties' => segment['properties'].except('u_flag'))
        end
        segments
      end

      def save_segments
        device_description.save_segments(segments: segments_to_save, current_user_id: current_user.id)
      end
    end
  end
end
