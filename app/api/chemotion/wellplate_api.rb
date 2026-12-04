# frozen_string_literal: true

module Chemotion
  class WellplateAPI < Grape::API # rubocop:disable Metrics/ClassLength
    include Grape::Kaminari
    helpers ContainerHelpers
    helpers ParamsHelpers
    helpers CollectionHelpers
    helpers SampleHelpers
    helpers ProfileHelpers
    helpers UserLabelHelpers

    rescue_from Usecases::Wellplates::Errors::ResizeNotAllowedError,
                Usecases::Wellplates::Errors::InvalidDimensionsError do |error|
      error!(error.message, 422)
    end

    # Wellplate.find in the before blocks below would otherwise surface as a 500.
    # Scoped to the wellplate itself on purpose: a RecordNotFound raised deeper in
    # (User.find in Update, Well.find in WellplateUpdater, the collection lookup in
    # Create) is a genuine fault, so it is deliberately not answered here. Re-raising
    # takes it out of Grape's error middleware and leaves it to Rails, which keeps it
    # visible to error reporting rather than reporting a tidy 404 as if the wellplate
    # were simply missing.
    rescue_from ActiveRecord::RecordNotFound do |error|
      raise error unless error.model == 'Wellplate'

      error!('Resource not found', 404)
    end

    resource :wellplates do
      namespace :bulk do
        desc 'Bulk create wellplates'
        params do
          requires :wellplates, type: Array do
            requires :name, type: String
            optional :description, type: Hash
            optional :wells, type: Array
            optional :readout_titles, type: Array
            optional :collection_id, type: Integer
            optional :user_labels, type: Array
          end
        end
        post do
          Usecases::Wellplates::BulkCreate.new(declared(params, include_missing: false), current_user).execute!
          body false
        end
      end

      namespace :ui_state do
        desc 'Get Wellplates by UI state'
        params do
          requires :ui_state, type: Hash, desc: 'Selected wellplates from the UI' do
            use :ui_state_params
          end
        end
        # we are using POST because the fetchers don't support GET requests with body data
        post do
          cid = Collection.accessible_for(current_user).find(params[:ui_state][:collection_id]).id
          wellplates = Wellplate
                       .includes_for_list_display
                       .by_collection_id(cid)
                       .by_ui_state(params[:ui_state])
                       .for_user(current_user.id)
          error!('401 Unauthorized', 401) unless ElementsPolicy.new(current_user, wellplates).read_all?

          present wellplates, with: Entities::WellplateEntity, root: :wellplates, displayed_in_list: true
        end
      end

      desc "Return serialized wellplates. #{CollectionHelpers::LIST_DETAIL_LEVEL_DESC_NOTE}"
      params do
        optional :collection_id, type: Integer, desc: 'Collection id'
        optional :filter_created_at, type: Boolean, desc: 'filter by created at or updated at'
        optional :user_label, type: Integer, desc: 'user label'
        optional :from_date, type: Integer, desc: 'created_date from in ms'
        optional :to_date, type: Integer, desc: 'created_date to in ms'
      end
      paginate per_page: 5, offset: 0
      before do
        params[:per_page].to_i > 50 && (params[:per_page] = 50)
      end
      get do
        resolved_collection, scope = collection_scope_for(params[:collection_id], Wellplate, :wellplates)
        scope = scope.order('wellplates.created_at DESC')

        from = params[:from_date]
        to = params[:to_date]
        user_label = params[:user_label]
        by_created_at = params[:filter_created_at] || false

        scope = scope.includes_for_list_display
        scope = scope.created_time_from(Time.zone.at(from)) if from && by_created_at
        scope = scope.created_time_to(Time.zone.at(to) + 1.day) if to && by_created_at
        scope = scope.updated_time_from(Time.zone.at(from)) if from && !by_created_at
        scope = scope.updated_time_to(Time.zone.at(to) + 1.day) if to && !by_created_at
        scope = scope.by_user_label(user_label) if user_label

        reset_pagination_page(scope)

        detail_levels = ElementDetailLevelCalculator.for_list(
          collection: resolved_collection, user: current_user, owned_only: true,
        )

        wellplates = paginate(scope).map do |wellplate|
          Entities::WellplateEntity.represent(
            wellplate,
            displayed_in_list: true,
            detail_levels: detail_levels,
          )
        end

        { wellplates: wellplates }
      end

      desc 'Return serialized wellplate by id'
      params do
        requires :id, type: Integer, desc: 'Wellplate id'
      end
      route_param :id do
        get do
          wellplate = Wellplate.find(params[:id])
          detail_levels = ElementDetailLevelCalculator.new(user: current_user, element: wellplate).detail_levels
          policy = ElementPolicy.new(current_user, wellplate)
          error!('401 Unauthorized', 401) unless policy.read?

          {
            wellplate: Entities::WellplateEntity.represent(wellplate, detail_levels: detail_levels, policy: policy),
            attachments: Entities::AttachmentEntity.represent(wellplate.attachments),
          }
        rescue ActiveRecord::RecordNotFound
          error!('404 Not Found', 404)
        end
      end

      desc 'Delete a wellplate by id'
      params do
        requires :id, type: Integer, desc: 'Wellplate id'
      end
      route_param :id do
        before do
          error!('401 Unauthorized', 401) unless ElementPolicy.new(current_user, Wellplate.find(params[:id])).destroy?
        end

        delete do
          present Wellplate.find(params[:id]).destroy, with: Entities::WellplateEntity
        end
      end

      desc 'Update wellplate by id'
      params do
        requires :id, type: Integer
        optional :name, type: String
        optional :description, type: Hash
        optional :wells, type: Array
        optional :user_labels, type: Array
        optional :readout_titles, type: Array
        optional :leading_zeros, type: Boolean
        requires :container, type: Hash
        # width/height are deliberately absent: the grid is resized only through
        # PUT /api/v1/wellplates/resize/:id, which reconciles the well rows and
        # refuses to drop wells that hold data. Accepting them here would let a
        # stale tab silently revert someone else's resize.
        optional :segments, type: Array, desc: 'Segments'
      end
      route_param :id do
        before do
          @element_policy = ElementPolicy.new(current_user, Wellplate.find(params[:id]))
          error!('401 Unauthorized', 401) unless @element_policy.update?
        end

        put do
          update_datamodel(params[:container], element: Wellplate.find(params[:id]), creating: false)
          params.delete(:container)

          wellplate = Usecases::Wellplates::Update.new(declared(params, include_missing: false),
                                                       current_user.id).execute!

          # save to profile
          kinds = wellplate.container&.analyses&.pluck(Arel.sql("extended_metadata->'kind'"))
          recent_ols_term_update('chmo', kinds) if kinds&.length&.positive?

          present(
            wellplate,
            with: Entities::WellplateEntity,
            detail_levels: ElementDetailLevelCalculator.new(user: current_user, element: wellplate).detail_levels,
            root: :wellplate,
            policy: @element_policy,
          )
          present wellplate.attachments, with: Entities::AttachmentEntity, root: :attachments
        end
      end

      desc 'Create a wellplate'
      params do
        requires :name, type: String
        optional :description, type: Hash
        requires :wells, type: Array
        optional :readout_titles, type: Array
        optional :leading_zeros, type: Boolean
        requires :collection_id, type: Integer
        requires :container, type: Hash
        optional :height, type: Integer, default: 8, values: 0..Usecases::Wellplates::Dimensions::MAX_DIMENSION
        optional :width, type: Integer, default: 12, values: 0..Usecases::Wellplates::Dimensions::MAX_DIMENSION
        optional :segments, type: Array, desc: 'Segments'
        optional :user_labels, type: Array
      end
      post do
        container = params[:container]
        params.delete(:container)
        wellplate = Usecases::Wellplates::Create.new(declared(params, include_missing: false), current_user).execute!
        wellplate.container = update_datamodel(container, element: wellplate, creating: true)

        wellplate.save!
        update_element_labels(wellplate, params[:user_labels], current_user.id)

        # save to profile
        kinds = wellplate.container&.analyses&.pluck(Arel.sql("extended_metadata->'kind'"))
        recent_ols_term_update('chmo', kinds) if kinds&.length&.positive?

        present(
          wellplate,
          with: Entities::WellplateEntity,
          detail_levels: ElementDetailLevelCalculator.new(user: current_user, element: wellplate).detail_levels,
          root: :wellplate,
          policy: ElementPolicy.new(current_user, wellplate),
        )
        present wellplate.attachments, with: Entities::AttachmentEntity, root: :attachments
      end

      namespace :subwellplates do
        desc 'Split Wellplates into Subwellplates'
        params do
          requires :ui_state, type: Hash, desc: 'Selected wellplates from the UI'
        end

        post do
          ui_state = params[:ui_state]
          col_id = ui_state[:currentCollectionId]
          wellplate_ids = Wellplate.for_user(current_user.id)
                                   .for_ui_state_with_collection(ui_state[:wellplate], CollectionsWellplate, col_id)
          wellplates = Wellplate.where(id: wellplate_ids)
          # Splitting adds a new subwellplate to the target collection, so authorize that collection
          # directly rather than via ElementsPolicy#share_all? (which takes MAX(permission_level)
          # across every collection a wellplate belongs to, wrongly allowing a split into a read-only
          # currentCollectionId when the wellplate is also shared/owned elsewhere with :add_elements).
          error!('401 Unauthorized', 401) unless writable_collection_for(col_id)

          wellplates.each do |wellplate|
            wellplate.create_subwellplate current_user, col_id, true
          end

          # Frontend does not use the return value of this api, so we do not need to supply one
          {}
        end
      end

      namespace :import_spreadsheet do
        desc 'Import spreadsheet data to Wellplates and Wells'
        params do
          requires :wellplate_id, type: Integer
          requires :attachment_id, type: Integer
        end
        route_param :wellplate_id do
          before do
            @element_policy = ElementPolicy.new(current_user, Wellplate.find(params[:wellplate_id]))
            error!('401 Unauthorized', 401) unless @element_policy.update?
          end

          put do
            wellplate_id = params[:wellplate_id]
            attachment_id = params[:attachment_id]
            begin
              import = Import::ImportWellplateSpreadsheet.new(wellplate_id: wellplate_id,
                                                              attachment_id: attachment_id)
              import.process!
              wellplate = import.wellplate
              {
                wellplate: Entities::WellplateEntity.represent(
                  wellplate,
                  detail_levels: ElementDetailLevelCalculator.new(user: current_user,
                                                                  element: wellplate).detail_levels,
                  policy: @element_policy,
                ),
                attachments: Entities::AttachmentEntity.represent(wellplate.attachments),
                molarity_discarded: import.molarity_discarded,
              }
            rescue StandardError => e
              error!(e, 500)
            end
          end
        end
      end

      namespace :resize do
        desc 'Change the grid dimensions of a wellplate'
        # Declared inside this namespace on purpose: the params block preceding
        # the PUT route_param above is namespace-scoped and would otherwise
        # impose `requires :container` on this route too.
        params do
          requires :id, type: Integer, desc: 'Wellplate id'
          requires :width, type: Integer, values: 0..Usecases::Wellplates::Dimensions::MAX_DIMENSION
          requires :height, type: Integer, values: 0..Usecases::Wellplates::Dimensions::MAX_DIMENSION
        end
        route_param :id do
          before do
            @element_policy = ElementPolicy.new(current_user, Wellplate.find(params[:id]))
            error!('401 Unauthorized', 401) unless @element_policy.update?
          end

          put do
            wellplate = Usecases::Wellplates::Resize.new(
              wellplate: Wellplate.find(params[:id]),
              width: params[:width],
              height: params[:height],
            ).execute!

            present(
              wellplate,
              with: Entities::WellplateEntity,
              detail_levels: ElementDetailLevelCalculator.new(user: current_user, element: wellplate).detail_levels,
              root: :wellplate,
              policy: @element_policy,
            )
            present wellplate.attachments, with: Entities::AttachmentEntity, root: :attachments
          end
        end
      end

      namespace :template do
        desc 'Returns an xlsx template for a wellplate'
        params do
          requires :id, type: Integer, desc: 'Wellplate id'
        end
        route_param :id do
          before do
            error!('401 Unauthorized', 401) unless Wellplate.find_by(id: params[:id])
            error!('401 Unauthorized', 401) unless ElementPolicy.new(current_user, Wellplate.find(params[:id])).read?
          end

          get do
            content_type 'application/octet-stream'
            env['api.format'] = :binary
            header['Content-Disposition'] = 'attachment; filename=wellplate_import_template.xlsx'
            header['Content-Transfer-Encoding'] = 'binary'
            wellplate = Wellplate.find(params[:id])
            xlsx_template = Usecases::Wellplates::TemplateCreation.new(wellplate).execute!
            xlsx_template.to_stream.read
          end
        end
      end
    end
  end
end
