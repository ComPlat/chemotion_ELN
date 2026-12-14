# frozen_string_literal: true

module Usecases
  module ElementGraph
    # A directed relation between two graph nodes.
    Edge = Struct.new(:source_type, :source_id, :target_type, :target_id, :relation, keyword_init: true) do
      # @return [String] node id of the source, e.g. "sample:12"
      def source_key
        "#{source_type}:#{source_id}"
      end

      # @return [String] node id of the target, e.g. "reaction:7"
      def target_key
        "#{target_type}:#{target_id}"
      end

      # @return [String] edge id, e.g. "sample:12->reaction:7:starting_material"
      def key
        "#{source_key}->#{target_key}:#{relation}"
      end
    end
  end
end
