# frozen_string_literal: true

module Usecases
  module ElementGraph
    module Relations
      # Contract for relation finders.
      class Base
        attr_reader :access

        # @param access [Usecases::ElementGraph::Access, nil] permission helper of the current traversal
        def initialize(access = nil)
          @access = access
        end

        # @param frontier [Hash{String => Array<Integer>}] node type => ids to expand,
        #   e.g. { 'sample' => [1, 2] }
        # @return [Array<Usecases::ElementGraph::Edge>] every edge touching a frontier node for this relation
        def call(_frontier)
          raise NotImplementedError, "#{self.class} must implement #call"
        end

        private

        def ids_for(frontier, type)
          Array(frontier[type]).map { |id| Integer(id) }
        end
      end
    end
  end
end
