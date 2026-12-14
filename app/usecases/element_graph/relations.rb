# frozen_string_literal: true

module Usecases
  module ElementGraph
    module Relations
      # Finder classes used by the graph traversal. Each is built as +finder_class.new(access)+.
      # Constants are resolved lazily (strings), so the list can name finders autoloaded from relations/.
      ALL_NAMES = %w[
        SampleSplit
        ReactionSample
        WellplateSample
        ResearchPlanLink
        ResearchPlanTable
        Reference
        PlanScreenWellplate
        GenericElementLink
        GenericElementHierarchy
      ].freeze

      # @return [Array<Class>] the finder classes, in a stable order
      def self.all
        ALL_NAMES.map { |name| const_get(name) }
      end
    end
  end
end
