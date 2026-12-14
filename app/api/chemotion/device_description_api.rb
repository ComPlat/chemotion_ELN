# frozen_string_literal: true

# rubocop:disable Metrics/ClassLength
module Chemotion
  class DeviceDescriptionAPI < Grape::API
    include Grape::Kaminari
    helpers ContainerHelpers
    helpers ParamsHelpers
    helpers CollectionHelpers

    helpers do
      params :create_params do
        requires :collection_id, type: Integer
      end

      params :update_params do
        requires :id, type: Integer
        optional :device_id, type: Integer
      end

      params :default_params do
        optional :name, type: String
        optional :short_label, type: String
        optional :device_type_name, type: String
        optional :device_type_id, type: String
        optional :device_type_id_type, type: String
        optional :device_class, type: String
        optional :device_class_detail, type: String
        optional :operation_mode, type: String
        optional :vendor_device_name, type: String
        optional :vendor_device_id, type: String
        optional :serial_number, type: String
        optional :vendor_company_name, type: String
        optional :vendor_id, type: String
        optional :description, type: String
        optional :general_tags, type: Array
        optional :version_number, type: String
        optional :version_installation_start_date, type: DateTime, allow_blank: true
        optional :version_installation_end_date, type: DateTime, allow_blank: true
        optional :version_identifier_type, type: String
        optional :version_doi, type: String
        optional :version_doi_url, type: String
        optional :version_characterization, type: String
        optional :operators, type: Array do
          optional :name, type: String
          optional :phone, type: String
          optional :email, type: String
          optional :type, type: String
          optional :comment, type: String
        end
        optional :owner_institution, type: String
        optional :owner_email, type: String
        optional :owner_id, type: String
        optional :owner_id_type, type: String
        optional :inventory_id, type: String
        optional :alternative_identifier, type: String
        optional :vendor_id_type, type: String
        optional :university_campus, type: String
        optional :institute, type: String
        optional :building, type: String
        optional :room, type: String
        optional :infrastructure_assignment, type: String
        optional :access_options, type: String
        optional :access_comments, type: String
        optional :size, type: String
        optional :weight, type: String
        optional :weight_unit, type: String
        optional :application_name, type: String
        optional :application_version, type: String
        optional :vendor_url, type: String
        optional :device_image_identifier, type: String
        optional :software, type: Array, except_values: -> { [nil] } do
          optional :role, type: String
          optional :name, type: String
          optional :version, type: String
          optional :installed, type: Date, allow_blank: true
          optional :deactivated, type: Date, allow_blank: true
          optional :comment, type: String
        end
        optional :remote_service_access, type: String, values: ['', 'yes', 'no']
        optional :data_formats, type: Array[String], except_values: -> { [nil] }
        optional :data_formats_other, type: String
        optional :data_storage_locations, type: Array, coerce_with: lambda { |rows|
          raise ArgumentError unless rows.is_a?(Array) && rows.all?(Hash)

          rows
        } do
          optional :location, type: String
          optional :link, type: String
          optional :valid_from, type: DateTime, allow_blank: true
        end
        optional :data_storage_location, type: String
        optional :data_storage_valid_from, type: DateTime, allow_blank: true
        optional :data_storage_comment, type: String
        optional :instrument_web_page, type: String
        optional :helpers_uploaded, type: Boolean
        optional :policies_and_user_information, type: String
        optional :description_for_methods_part, type: String
        optional :container, type: Hash
        optional :ontologies, type: Array do
          optional :data, type: Hash
          optional :paths, type: Array
          optional :segments, type: Array
          optional :index, type: Integer
          optional :is_deleted, type: Boolean
        end
        optional :segments, type: Array
        optional :setup_descriptions, type: Hash
        optional :maintenance_contract_available, type: String
        optional :maintenance_scheduling, type: String
        optional :contact_for_maintenance, type: Array do
          optional :company, type: String
          optional :contact, type: String
          optional :email, type: String
          optional :phone, type: String
          optional :comment, type: String
        end
        optional :planned_maintenance, type: Array do
          optional :date, type: Date
          optional :type, type: String
          optional :details, type: String
          optional :status, type: String
          optional :costs, type: Float
          optional :time, type: String
          optional :changes, type: String
        end
        optional :consumables_needed_for_maintenance, type: Array do
          optional :name, type: String
          optional :type, type: String
          optional :number, type: Integer
          optional :status, type: String
          optional :costs, type: Float
          optional :details, type: String
        end
        optional :unexpected_maintenance, type: Array do
          optional :date, type: Date
          optional :type, type: String
          optional :details, type: String
          optional :status, type: String
          optional :costs, type: Float
          optional :time, type: String
          optional :changes, type: String
        end
        optional :measures_after_full_shut_down, type: String
        optional :measures_after_short_shut_down, type: String
        optional :measures_to_plan_offline_period, type: String
        optional :restart_after_planned_offline_period, type: String
      end

      def device_description_with_entity(device_description)
        @element_policy = ElementPolicy.new(current_user, device_description)
        present(
          device_description,
          with: Entities::DeviceDescriptionEntity,
          detail_levels: ElementDetailLevelCalculator.new(user: current_user, element: device_description)
                                                     .detail_levels,
          policy: @element_policy,
          root: :device_description,
        )
      end
    end

    resource :device_descriptions do
      desc "Return serialized device descriptions by collection id. #{CollectionHelpers::LIST_DETAIL_LEVEL_DESC_NOTE}"
      params do
        optional :collection_id, type: Integer
        optional :filter_created_at, type: Boolean, desc: 'filter by created at or updated at'
        optional :from_date, type: Integer, desc: 'created_date from in ms'
        optional :to_date, type: Integer, desc: 'created_date to in ms'
      end
      paginate per_page: 5, offset: 0
      before do
        params[:per_page].to_i > 50 && (params[:per_page] = 50)
      end
      get do
        resolved_collection, scope = collection_scope_for(
          params[:collection_id], DeviceDescription, :device_descriptions
        )
        scope = scope.order(updated_at: :desc)

        from = params[:from_date]
        to = params[:to_date]
        by_created_at = params[:filter_created_at] || false

        scope = scope.includes_for_list_display
        scope = scope.created_time_from(Time.zone.at(from)) if from && by_created_at
        scope = scope.created_time_to(Time.zone.at(to) + 1.day) if to && by_created_at
        scope = scope.updated_time_from(Time.zone.at(from)) if from && !by_created_at
        scope = scope.updated_time_to(Time.zone.at(to) + 1.day) if to && !by_created_at

        reset_pagination_page(scope)

        detail_levels = ElementDetailLevelCalculator.for_list(
          collection: resolved_collection, user: current_user, owned_only: true,
        )

        device_descriptions = paginate(scope).map do |device_description|
          Entities::DeviceDescriptionEntity.represent(
            device_description,
            displayed_in_list: true,
            detail_levels: detail_levels,
          )
        end

        { device_descriptions: device_descriptions }
      end

      # create a device description
      params do
        use :default_params
        use :create_params
      end
      post do
        attributes = declared(params.except(:container), include_missing: false)
        attributes[:created_by] = current_user.id
        device_description = Usecases::DeviceDescriptions::Create.new(attributes, current_user).execute
        if params[:container].present?
          device_description.container = update_datamodel(
            params[:container], element: device_description, creating: true
          )
        end
        device_description_with_entity(device_description)
      rescue ActiveRecord::RecordInvalid
        { errors: device_description.errors.messages }
      end

      # get ontologies by segment klasses
      namespace :ontologies do
        get do
          Usecases::DeviceDescriptions::Ontologies.new.execute
        end
      end

      # get device descriptions by UI state
      namespace :ui_state do
        params do
          requires :ui_state, type: Hash, desc: 'Selected device descriptions from the UI' do
            optional :all, type: Boolean
            optional :included_ids, type: Array
            optional :excluded_ids, type: Array
            optional :from_date, type: Date
            optional :to_date, type: Date
            optional :collection_id, type: Integer
          end
          optional :limit, type: Integer, desc: 'Limit number of device descriptions'
        end

        before do
          collection = Collection.accessible_for(current_user).find(params[:ui_state][:collection_id])
          @device_descriptions = DeviceDescription.includes_for_list_display
                                                  .by_collection_id(collection.id)
                                                  .by_ui_state(params[:ui_state])
                                                  .for_user(current_user.id)
          error!('401 Unauthorized', 401) unless ElementsPolicy.new(current_user, @device_descriptions).read_all?
        end

        post do
          @device_descriptions = @device_descriptions.limit(params[:limit]) if params[:limit]

          present @device_descriptions, with: Entities::DeviceDescriptionEntity, root: :device_descriptions
        end
      end

      # split device description into sub device description
      namespace :sub_device_descriptions do
        params do
          requires :ui_state, type: Hash, desc: 'Selected device descriptions from the UI'
        end
        post do
          ui_state = params[:ui_state]
          col_id = ui_state[:currentCollectionId]
          element_params = ui_state[:device_description]
          device_description_ids =
            DeviceDescription.for_user(current_user.id)
                             .for_ui_state_with_collection(element_params, CollectionsDeviceDescription, col_id)
          device_descriptions = DeviceDescription.where(id: device_description_ids)
          # Splitting adds a new sub device description to the target collection, so authorize that
          # collection directly rather than via ElementsPolicy#share_all? (which takes
          # MAX(permission_level) across every collection a record belongs to, wrongly allowing a
          # split into a read-only currentCollectionId when the record is also shared/owned elsewhere
          # with :add_elements).
          error!('401 Unauthorized', 401) unless writable_collection_for(col_id)

          ActiveRecord::Base.transaction do
            device_descriptions.find_each do |device_description|
              device_description.create_sub_device_description(current_user, col_id)
            end
          end

          {} # JS layer does not use the reply
        end
      end

      # return serialized device description by id
      params do
        requires :id, type: Integer
      end
      route_param :id do
        get do
          device_description = DeviceDescription.find(params[:id])
          error!('401 Unauthorized', 401) unless ElementPolicy.new(current_user, device_description).read?

          device_description_with_entity(device_description)
        rescue ActiveRecord::RecordNotFound
          error!('404 Not Found', 404)
        end
      end

      # update a device description
      params do
        use :update_params
        use :default_params
      end
      put ':id' do
        device_description = DeviceDescription.find(params[:id])
        error!('401 Unauthorized', 401) unless ElementPolicy.new(current_user, device_description).update?
        attributes = declared(params.except(:container), include_missing: false)
        device_description =
          Usecases::DeviceDescriptions::Update.new(attributes, device_description, current_user).execute
        if params[:container].present?
          device_description.container = update_datamodel(
            params[:container], element: device_description, creating: false
          )
        end
        device_description_with_entity(device_description)
      rescue ActiveRecord::RecordInvalid
        { errors: device_description.errors.messages }
      end

      # delete a device description
      delete ':id' do
        device_description = DeviceDescription.find(params[:id])

        error!('401 Unauthorized', 401) unless ElementPolicy.new(current_user, device_description).destroy?
        error!('Device could not be deleted', 400) unless device_description.present? && device_description.destroy

        { deleted: device_description.id }
      end
    end
  end
end
# rubocop:enable Metrics/ClassLength
