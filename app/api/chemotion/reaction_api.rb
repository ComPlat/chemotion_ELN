# frozen_string_literal: true

# rubocop:disable Metrics/ClassLength
module Chemotion
  # Reaction API
  class ReactionAPI < Grape::API
    ENVIRONMENT_OBJECT_COERCER = lambda do |value|
      raise ArgumentError, 'must be an object' unless value.is_a?(Hash)

      value
    end

    # Preserve numeric JSON values as plain decimals before Grape coerces them to strings.
    ENVIRONMENT_VALUE_COERCER = lambda do |value|
      case value
      when Integer then value.to_s
      when Numeric then BigDecimal(value.to_s).to_s('F')
      else value
      end
    end

    rescue_from ActiveRecord::RecordInvalid do |exception|
      error!(exception.record.errors.full_messages.join(', '), 422)
    end

    include Grape::Kaminari
    helpers CollectionHelpers
    helpers ContainerHelpers
    helpers ParamsHelpers
    helpers LiteratureHelpers
    helpers ProfileHelpers
    helpers UserLabelHelpers

    helpers do
      params :environment_params do
        # Unsupported imported labels must round-trip unchanged; the UI renders them read-only.
        optional :environment, type: Hash, coerce_with: ENVIRONMENT_OBJECT_COERCER do
          optional :temperature, type: Hash, coerce_with: ENVIRONMENT_OBJECT_COERCER do
            optional :value, type: String, coerce_with: ENVIRONMENT_VALUE_COERCER
            optional :unit, type: String, allow_blank: false
          end
          optional :humidity, type: Hash, coerce_with: ENVIRONMENT_OBJECT_COERCER do
            optional :value, type: String, coerce_with: ENVIRONMENT_VALUE_COERCER
            optional :unit, type: String, allow_blank: false
          end
          optional :air_pressure, type: Hash, coerce_with: ENVIRONMENT_OBJECT_COERCER do
            optional :value, type: String, coerce_with: ENVIRONMENT_VALUE_COERCER
            optional :unit, type: String, allow_blank: false
          end
        end
      end

      def normalize_legacy_concentration_mode!(attributes)
        return attributes unless attributes.key?(:use_reaction_volume)

        legacy_value = attributes.delete(:use_reaction_volume)
        unless attributes.key?(:concentration_mode)
          attributes[:concentration_mode] = legacy_value ? 'reaction_volume' : 'solvents_only'
        end
        attributes
      end

      # The reaction a copy names as its +origin+, if the current user may read it.
      #
      # @param origin [Hash, nil] the +origin+ attribute sent with the reaction
      # @return [Reaction, nil]
      def readable_origin_reaction(origin)
        source = Reaction.find_by(id: origin&.dig('id'))
        source if source && ElementPolicy.new(current_user, source).read?
      end
    end

    resource :reactions do
      desc "Return serialized reactions. #{CollectionHelpers::LIST_DETAIL_LEVEL_DESC_NOTE}"
      params do
        optional :collection_id, type: Integer, desc: 'Collection id'
        optional :from_date, type: Integer, desc: 'created_date from in ms'
        optional :to_date, type: Integer, desc: 'created_date to in ms'
        optional :user_label, type: Integer, desc: 'user label'
        optional :filter_created_at, type: Boolean, desc: 'filter by created at or updated at'
        optional :sort_column, type: String, desc: 'sort by created_at, updated_at, rinchi_short_key, or rxno',
                               values: %w[created_at updated_at rinchi_short_key rxno],
                               default: 'created_at'
        optional :sort_direction, type: String, desc: 'sort direction',
                                  values: %w[ASC DESC]
      end
      paginate per_page: 7, offset: 0

      before do
        params[:per_page].to_i > 100 && (params[:per_page] = 100)
      end

      get do
        resolved_collection, scope = collection_scope_for(params[:collection_id], Reaction, :reactions)

        from = params[:from_date]
        to = params[:to_date]
        user_label = params[:user_label]
        by_created_at = params[:filter_created_at] || false

        sort_column = params[:sort_column].presence || 'created_at'
        sort_direction = params[:sort_direction].presence ||
                         (%w[created_at updated_at].include?(sort_column) ? 'DESC' : 'ASC')

        scope = scope.includes_for_list_display.order("reactions.#{sort_column} #{sort_direction}")
        scope = scope.created_time_from(Time.at(from)) if from && by_created_at
        scope = scope.created_time_to(Time.at(to) + 1.day) if to && by_created_at
        scope = scope.updated_time_from(Time.at(from)) if from && !by_created_at
        scope = scope.updated_time_to(Time.at(to) + 1.day) if to && !by_created_at
        scope = scope.by_user_label(user_label) if user_label

        reset_pagination_page(scope)

        detail_levels = ElementDetailLevelCalculator.for_list(
          collection: resolved_collection, user: current_user, owned_only: true,
        )

        reactions = paginate(scope).map do |reaction|
          Entities::ReactionEntity.represent(
            reaction,
            displayed_in_list: true,
            detail_levels: detail_levels,
          )
        end

        { reactions: reactions }
      end

      desc 'Return serialized reaction by id'
      params do
        requires :id, type: Integer, desc: 'Reaction id'
      end
      route_param :id do
        after_validation do
          @element_policy = ElementPolicy.new(current_user, Reaction.find(params[:id]))
          error!('401 Unauthorized', 401) unless @element_policy.read?
        rescue ActiveRecord::RecordNotFound
          error!('404 Not Found', 404)
        end

        get do
          reaction = Reaction.find(params[:id])
          research_plans =
            ResearchPlan.where('body @> ?', [{ value: { 'reaction_id' => reaction&.id } }].to_json).select(:id, :name)

          {
            reaction: Entities::ReactionEntity.represent(
              reaction,
              policy: @element_policy,
              detail_levels: ElementDetailLevelCalculator.new(user: current_user, element: reaction).detail_levels,
            ),
            literatures: Entities::LiteratureEntity.represent(
              citation_for_elements(params[:id], "Reaction"),
              with_user_info: true,
            ),
            research_plans: research_plans,
          }
        end
      end

      # Endpoint does not seem to be called from JS.
      # ReactionsFetcher has no corresponding method
      desc 'Delete a reaction by id'
      params do
        requires :id, type: Integer, desc: 'Reaction id'
      end
      route_param :id do
        before do
          error!('401 Unauthorized', 401) unless ElementPolicy.new(current_user, Reaction.find(params[:id])).destroy?
        end

        delete do
          Reaction.find(params[:id]).destroy
        end
      end

      namespace :findByShortLabel do
        desc 'Fetch reaction id and collection based on short label'
        params do
          requires :short_label, type: String, desc: 'Unique short label of sample'
        end
        route_param :short_label do
          get do
            finder = Usecases::Reactions::FindByShortLabel.new(params[:short_label], current_user)

            finder.result
          end
        end
      end

      desc 'Update reaction by id'
      params do
        requires :id, type: Integer, desc: 'Reaction id'
        optional :name, type: String
        optional :description, type: Hash
        optional :timestamp_start, type: String
        optional :timestamp_stop, type: String
        optional :observation, type: Hash
        optional :purification, type: [String]
        optional :dangerous_products, type: [String]
        optional :conditions, type: String
        use :environment_params
        optional :ph_operator, type: String
        optional :ph_value, type: Float
        optional :tlc_solvents, type: String
        optional :solvent, type: String
        optional :tlc_description, type: String
        optional :rf_value, type: String
        optional :temperature, type: Hash
        optional :status, type: String
        optional :reaction_type, type: String, values: Reaction.reaction_types.keys
        optional :role, type: String
        optional :origin, type: Hash
        optional :reaction_svg_file, type: String

        requires :materials, type: Hash
        optional :literatures, type: Hash

        requires :container, type: Hash
        optional :duration, type: String
        optional :rxno, type: String
        optional :segments, type: Array
        optional :user_labels, type: Array
        optional :variations, type: [Hash]
        optional :vessel_size, type: Hash
        optional :volume, type: BigDecimal
        optional :use_reaction_volume, type: Boolean
        optional :concentration_mode, type: String, values: Reaction::CONCENTRATION_MODES
        optional :lock_reaction_volume, type: Boolean
        optional :gaseous, type: Boolean
        optional :weight_percentage, type: Boolean
      end
      route_param :id do
        after_validation do
          @reaction = Reaction.find_by(id: params[:id])
          @element_policy = ElementPolicy.new(current_user, @reaction)
          error!('401 Unauthorized', 401) unless @reaction && @element_policy.update?
        end

        put do
          reaction = @reaction
          attributes = declared(params, include_missing: false)
          # an outdated tab still lists a sample merged away since it loaded
          sent_ids = attributes[:materials].to_h.values.flatten.filter_map { |m| m[:id] unless m[:is_new] }
          if Sample.exists?(id: sent_ids, is_legacy: true)
            error!('This reaction was changed elsewhere (a sample was merged). Please reload it.', 409)
          end
          if SampleMerge.where(reaction_id: reaction.id).where.not(target_sample_id: sent_ids).exists?
            error!('Unmerge its samples before removing a merged material.', 422)
          end
          # Omitted readings and units stay intact; a supplied unit requires its value.
          if attributes.key?(:environment)
            environment_patch = attributes[:environment].deep_stringify_keys
            environment_patch.each do |field, reading|
              next unless reading.key?('unit') && !reading.key?('value')

              error!("Environment #{field.humanize.downcase} value is required when unit is supplied", 422)
            end
            attributes[:environment] = (reaction.environment || {}).deep_merge(environment_patch)
          end
          normalize_legacy_concentration_mode!(attributes)
          ActiveRecord::Base.transaction do
            update_element_labels(reaction, attributes[:user_labels], current_user.id)
            attributes.delete(:user_labels)
            materials = attributes.delete(:materials)
            attributes.delete(:literatures)
            attributes.delete(:id)

            update_datamodel(attributes[:container], element: reaction, creating: false)
            attributes.delete(:container)
            attributes.delete(:segments)

            reaction.update!(attributes.merge(updated_at: Time.current))
            reaction_vessel_size = attributes[:vessel_size]
            # Also drops variations keys of materials removed in this update (ReactionVariationMaterialKeys).
            reaction = Usecases::Reactions::UpdateMaterials.new(
              reaction, materials,
              current_user,
              reaction_vessel_size
            ).execute!
            reaction.save_segments(segments: params[:segments], current_user_id: current_user.id)
            reaction.reload
            recent_ols_term_update('rxno', [params[:rxno]]) if params[:rxno].present?
            # save to profile
            kinds = reaction.container&.analyses&.pluck(Arel.sql("extended_metadata->'kind'"))
            recent_ols_term_update('chmo', kinds) if kinds&.length&.positive?
          end

          research_plans =
            ResearchPlan.where('body @> ?', [{ value: { 'reaction_id' => reaction&.id } }].to_json).select(:id, :name)

          {
            reaction: Entities::ReactionEntity.represent(
              reaction,
              policy: @element_policy,
              detail_levels: ElementDetailLevelCalculator.new(user: current_user, element: reaction).detail_levels,
            ),
            literatures: Entities::LiteratureEntity.represent(
              citation_for_elements(reaction.id, "Reaction"),
              with_user_info: true,
            ),
            research_plans: research_plans,
          }
        end
      end

      desc 'Creates reaction'
      params do
        requires :collection_id, type: Integer, desc: 'Collection id'
        optional :name, type: String
        optional :description, type: Hash
        optional :timestamp_start, type: String
        optional :timestamp_stop, type: String
        optional :observation, type: Hash
        optional :purification, type: [String]
        optional :dangerous_products, type: [String]
        optional :conditions, type: String
        use :environment_params
        optional :ph_operator, type: String
        optional :ph_value, type: Float
        optional :tlc_solvents, type: String
        optional :solvent, type: String
        optional :tlc_description, type: String
        optional :rf_value, type: String
        optional :temperature, type: Hash
        optional :status, type: String
        optional :reaction_type, type: String, values: Reaction.reaction_types.keys
        optional :role, type: String
        optional :origin, type: Hash
        optional :reaction_svg_file, type: String
        optional :segments, type: Array
        optional :user_labels, type: Array
        requires :materials, type: Hash
        optional :literatures, type: Hash
        requires :container, type: Hash
        optional :duration, type: String
        optional :rxno, type: String
        optional :variations, type: [Hash]
        optional :vessel_size, type: Hash
        optional :volume, type: BigDecimal
        optional :use_reaction_volume, type: Boolean
        optional :concentration_mode, type: String, values: Reaction::CONCENTRATION_MODES
        optional :lock_reaction_volume, type: Boolean
        optional :gaseous, type: Boolean
        optional :weight_percentage, type: Boolean
      end

      post do
        attributes = declared(params, include_missing: false)
        normalize_legacy_concentration_mode!(attributes)
        materials = attributes.delete(:materials)
        literatures = attributes.delete(:literatures)
        attributes.delete(:can_copy)
        collection_id = attributes.delete(:collection_id)
        container_info = params[:container]
        attributes.delete(:container)
        attributes.delete(:segments)
        attributes.delete(:user_labels)

        collection = writable_collection_for(collection_id)
        error!('403 Forbidden', 403) if collection_id && collection.nil?
        attributes[:created_by] = current_user.id
        origin_reaction = readable_origin_reaction(attributes['origin'])
        # Database writes are rolled back together if a step fails, so a failed create leaves no
        # half-saved reaction behind. Files written meanwhile (SVGs) are not rolled back, and a client
        # retrying after a timeout on a successful create still creates a second reaction.
        reaction = ActiveRecord::Base.transaction do
          reaction = Reaction.create!(attributes)
          recent_ols_term_update('rxno', [params[:rxno]]) if params[:rxno].present?

          create_literatures_and_literals(reaction, literatures)
          reaction.container = update_datamodel(container_info, element: reaction, creating: true)
          reaction.save!
          update_element_labels(reaction, params[:user_labels], current_user.id)
          reaction.save_segments(segments: params[:segments], current_user_id: current_user.id)
          all_coll_owner_id = collection && user_ids.exclude?(collection.user_id) ? collection.user_id : current_user.id
          all_collection = Collection.get_all_collection_for_user(all_coll_owner_id)
          # Use find_or_create_by so we don't violate the unique
          # (reaction_id, collection_id) index when the chosen collection is the
          # user's "All" collection (both inserts would otherwise be identical).
          CollectionsReaction.find_or_create_by(reaction: reaction, collection: collection) if collection
          # nil when the owning account has no "All" collection — a Group never gets one.
          CollectionsReaction.find_or_create_by(reaction: reaction, collection: all_collection) if all_collection
          CollectionsReaction.update_tag_by_element_ids(reaction.id)

          if attributes['origin'] && attributes['origin']['short_label'] && materials['products'].present?
            materials['products'].map! do |prod|
              prod[:name]&.gsub! params['short_label'], reaction.short_label if params['short_label']
              prod[:name]&.gsub! attributes['origin']['short_label'], reaction.short_label
              prod
            end
          end
          # Also points a copy's variations keys at the saved materials (ReactionVariationMaterialKeys).
          Usecases::Reactions::UpdateMaterials.new(
            reaction,
            materials,
            current_user,
            attributes[:vessel_size],
            origin_reaction: origin_reaction,
          ).execute!.reload
        end

        # save to profile
        kinds = reaction.container&.analyses&.pluck(Arel.sql("extended_metadata->'kind'"))
        recent_ols_term_update('chmo', kinds) if kinds&.length&.positive?

        present(
          reaction,
          with: Entities::ReactionEntity,
          detail_levels: ElementDetailLevelCalculator.new(user: current_user, element: reaction).detail_levels,
          root: :reaction,
        )
      end
    end
  end
end
# rubocop:enable Metrics/ClassLength
