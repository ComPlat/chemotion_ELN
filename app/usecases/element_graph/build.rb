# frozen_string_literal: true

module Usecases
  module ElementGraph
    # Breadth-first traversal of the relations around one element. Every level is expanded in a batch
    # (all frontier nodes at once, one finder call per relation). Elements the user cannot read are left
    # out, elements below full detail level are shown but not expanded, literature is always shown.
    class Build
      MAX_NODES = 500
      LITERATURE = 'literature'

      # @param user [User]
      # @param element [ApplicationRecord] the root element; the API has checked that the user may read it
      # @param radius [Integer] number of hops to follow from the root
      def initialize(user:, element:, radius: 5)
        @access = Access.new(user)
        @radius = radius
        @root_type = Access::ELEMENT_CLASS.key(element.class)
        @root_key = "#{@root_type}:#{element.id}"
        @depths = { @root_key => 0 }
        @found = {}
        @truncated = false
        @frontier = initial_frontier(element)
      end

      # @return [Hash] +{ root:, radius:, truncated:, nodes:, edges: }+ as in the API contract
      def perform!
        (1..@radius).each do |depth|
          break if @frontier.empty?

          expand(depth)
          break if @truncated
        end
        nodes = present_nodes
        { root: @root_key, radius: @radius, truncated: @truncated, nodes: nodes, edges: present_edges(nodes) }
      end

      private

      # Only a root of full detail level is expanded (rule 4).
      def initial_frontier(element)
        return {} unless @access.full_detail?(@root_type, element.id)

        { @root_type => [element.id] }
      end

      def expand(depth)
        edges = Relations.all.flat_map { |finder| finder.new(@access).call(@frontier) }
        edges.each { |edge| @found[edge.key] ||= edge }
        levels = readable_levels(new_node_ids(edges))
        accepted = accept(levels)
        accepted.each { |pair| @depths[pair.first] = depth }
        @frontier = next_frontier(accepted, levels)
      end

      # @return [Hash{String => Array<Integer>}] type => ids of endpoints not visited yet
      def new_node_ids(edges)
        edges.flat_map { |edge| [[edge.source_type, edge.source_id], [edge.target_type, edge.target_id]] }
             .reject { |type, id| @depths.key?("#{type}:#{id}") }
             .uniq
             .group_by(&:first)
             .transform_values { |pairs| pairs.map(&:last) }
      end

      # @return [Hash{String => Integer}] node key => detail level; literature counts as full detail
      def readable_levels(ids_by_type)
        ids_by_type.each_with_object({}) do |(type, ids), levels|
          type_levels = levels_for(type, ids)
          type_levels.each { |id, level| levels["#{type}:#{id}"] = level }
        end
      end

      def levels_for(type, ids)
        return ids.index_with { Collection::OWNER_LEVEL } if type == LITERATURE

        @access.detail_levels(type, ids)
      end

      # New nodes in a deterministic order, cut at MAX_NODES.
      # @return [Array<Array(String, Integer)>] pairs of node key and level
      def accept(levels)
        room = [MAX_NODES - @depths.size, 0].max
        sorted = levels.sort_by(&:first)
        @truncated = sorted.size > room
        sorted.first(room)
      end

      def next_frontier(accepted, levels)
        accepted.map(&:first)
                .select { |key| levels[key] >= Collection::OWNER_LEVEL }
                .map { |key| key.split(':').then { |type, id| [type, Integer(id)] } }
                .group_by(&:first)
                .transform_values { |pairs| pairs.map(&:last) }
      end

      def present_nodes
        presenter = NodePresenter.new(@access)
        nodes = @depths.keys.map { |key| key.split(':').then { |type, id| [type, Integer(id)] } }
                       .group_by(&:first)
                       .flat_map { |type, pairs| presenter.present(type, pairs.map(&:last), @depths) }
        nodes.sort_by { |node| [node[:depth], node[:type], node[:element_id]] }
      end

      def present_edges(nodes)
        keys = nodes.to_set { |node| node[:id] }
        @found.values
              .select { |edge| keys.include?(edge.source_key) && keys.include?(edge.target_key) }
              .map { |edge| edge_hash(edge) }
              .sort_by { |edge| edge[:id] }
      end

      def edge_hash(edge)
        { id: edge.key, source: edge.source_key, target: edge.target_key, relation: edge.relation }
      end
    end
  end
end
