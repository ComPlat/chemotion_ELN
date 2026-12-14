# frozen_string_literal: true

module Usecases
  module ElementGraph
    # Answers "which of these elements may the user see, and at which detail level" for the element
    # graph, in batch (a constant number of queries per call, independent of the number of ids).
    #
    # An element is readable when it is in at least one collection from Collection.accessible_for(user).
    # Its effective detail level is Collection::OWNER_LEVEL (10) when one of those collections is owned
    # by the user, otherwise the maximum of the matching detail-level column over the user's (direct
    # and group) shares of the collections that contain the element.
    class Access
      # Node type => element class. 'element' is the generic (Labimotion) element.
      ELEMENT_CLASS = API::ELEMENT_CLASS.merge('element' => Labimotion::Element).freeze

      # Element class => collection_shares column, reused from the detail level calculator.
      LEVEL_COLUMN_BY_CLASS = ElementDetailLevelCalculator::CLASS_BY_DETAIL_KEY.invert.freeze

      attr_reader :user

      def initialize(user)
        @user = user
      end

      # @return [Array<Integer>] ids of the collections the user owns or has been shared (directly or via group)
      def accessible_collection_ids
        @accessible_collection_ids ||= Collection.accessible_for(user).reorder(nil).pluck(:id)
      end

      # @return [Array<Integer>] ids of the collections the user owns
      def own_collection_ids
        @own_collection_ids ||= Collection.own_collections_for(user).reorder(nil).pluck(:id)
      end

      # @param type [String] node type (a key of ELEMENT_CLASS)
      # @param ids [Array<Integer>]
      # @return [Hash{Integer => Integer}] element id => effective detail level, only for readable ids
      def detail_levels(type, ids)
        ids = Array(ids).uniq
        return {} if ids.empty? || accessible_collection_ids.empty?

        klass = ELEMENT_CLASS.fetch(type)
        collection_ids_by_id = collection_ids_by_element(klass, ids)
        share_levels = share_levels_for(klass, collection_ids_by_id.values.flatten.uniq - own_collection_ids)

        collection_ids_by_id.transform_values do |collection_ids|
          effective_level(collection_ids, share_levels)
        end
      end

      def readable?(type, id)
        detail_levels(type, [id]).key?(id)
      end

      def full_detail?(type, id)
        detail_levels(type, [id]).fetch(id, 0) >= Collection::OWNER_LEVEL
      end

      private

      def collection_ids_by_element(klass, ids)
        klass.joins(:collections)
             .where(id: ids, collections: { id: accessible_collection_ids })
             .pluck(:id, 'collections.id')
             .group_by(&:first)
             .transform_values { |pairs| pairs.map(&:last) }
      end

      # @return [Hash{Integer => Integer}] shared collection id => highest level granted by the user's shares
      def share_levels_for(klass, collection_ids)
        return {} if collection_ids.empty?

        column = LEVEL_COLUMN_BY_CLASS[klass]
        # Types without a detail-level column (vessel) are fully visible to any reader.
        return collection_ids.index_with { Collection::OWNER_LEVEL } if column.nil?

        CollectionShare.shared_with(user).where(collection_id: collection_ids).group(:collection_id).maximum(column)
      end

      def effective_level(collection_ids, share_levels)
        return Collection::OWNER_LEVEL if (collection_ids & own_collection_ids).any?

        collection_ids.map { |collection_id| share_levels[collection_id] || 0 }.max || 0
      end
    end
  end
end
