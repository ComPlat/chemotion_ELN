# frozen_string_literal: true

module Chemotion
  class CellLineAPI < Grape::API
    include Grape::Kaminari
    helpers CollectionHelpers
    helpers ParamsHelpers
    helpers ContainerHelpers
    helpers CellLineApiParamsHelpers

    rescue_from ActiveRecord::RecordNotFound do
      error!('Resource not found', 404)
    end
    resource :cell_lines do
      desc "return cell lines of a collection. #{CollectionHelpers::LIST_DETAIL_LEVEL_DESC_NOTE}"
      params do
        use :cell_line_get_params
      end
      paginate per_page: 5, offset: 0
      before do
        params[:per_page].to_i > 50 && (params[:per_page] = 50)
      end

      get do
        resolved_collection, scope = collection_scope_for(params[:collection_id], CelllineSample, :cellline_samples)
        scope = scope.order(created_at: :desc)

        from = params[:from_date]
        to = params[:to_date]
        by_created_at = params[:filter_created_at] || false

        scope = scope.created_time_from(Time.zone.at(from)) if from && by_created_at
        scope = scope.created_time_to(Time.zone.at(to) + 1.day) if to && by_created_at
        scope = scope.updated_time_from(Time.zone.at(from)) if from && !by_created_at
        scope = scope.updated_time_to(Time.zone.at(to) + 1.day) if to && !by_created_at

        reset_pagination_page(scope)

        detail_levels = ElementDetailLevelCalculator.for_list(
          collection: resolved_collection, user: current_user, owned_only: true,
        )

        cell_line_samples = paginate(scope).map do |cell_line_sample|
          Entities::CellLineSampleEntity.represent(
            cell_line_sample,
            displayed_in_list: true,
            detail_levels: detail_levels,
          )
        end
        { cell_lines: cell_line_samples }
      end

      desc 'Get a cell line by id'
      params do
        requires :id, type: Integer, desc: 'id of cell line sample to load'
      end
      get ':id' do
        cellline_sample = CelllineSample.find(params[:id])
        policy = ElementPolicy.new(current_user, cellline_sample)
        error!('401 Unauthorized', 401) unless policy.read?

        present cellline_sample, with: Entities::CellLineSampleEntity, policy: policy
      rescue ActiveRecord::RecordNotFound
        error!('404 Not Found', 404)
      end

      desc 'Create a new Cell line sample'
      params do
        use :cell_line_creation_params
      end
      post do
        error!('403 Forbidden', 403) unless writable_collection_for(params[:collection_id])
        use_case = Usecases::CellLines::Create.new(params, current_user)
        cell_line_sample = use_case.execute!
        cell_line_sample.container = update_datamodel(params[:container], element: cell_line_sample, creating: true)
        cell_line_sample.save_segments(segments: params[:segments], current_user_id: current_user.id)

        return present cell_line_sample,
                       with: Entities::CellLineSampleEntity,
                       policy: ElementPolicy.new(current_user, cell_line_sample)
      end
      desc 'Update a Cell line sample'
      params do
        use :cell_line_update_params
      end
      put do
        use_case = Usecases::CellLines::Update.new(params, current_user)
        cell_line_sample = use_case.execute!
        cell_line_sample.container = update_datamodel(params[:container], element: cell_line_sample, creating: false)
        cell_line_sample.save_segments(segments: params[:segments], current_user_id: current_user.id)
        return present cell_line_sample,
                       with: Entities::CellLineSampleEntity,
                       policy: ElementPolicy.new(current_user, cell_line_sample)
      end

      desc 'Copy a cell line'
      params do
        requires :id, type: Integer, desc: 'id of cell line sample to copy'
        requires :collection_id, type: Integer, desc: 'id of collection of copied cell line sample'
        requires :container, type: Hash, desc: 'root container of element'
      end
      namespace :copy do
        post do
          # The source may be any cell line the user may copy (own, or shared at full detail), the
          # rule behind the entity's can_copy. A missing id gets the same answer as a forbidden one.
          cell_line_to_copy = CelllineSample.find_by(id: params[:id])
          copyable = cell_line_to_copy && ElementPolicy.new(current_user, cell_line_to_copy).copy?
          error!('403 Forbidden', 403) unless copyable

          # Copy links the new cell line into params[:collection_id], so authorize the *target*
          # collection as well. writable_collection_for is :add_elements-aware and returns nil
          # when the user may not add elements there.
          error!('403 Forbidden', 403) unless writable_collection_for(params[:collection_id])

          begin
            use_case = Usecases::CellLines::Copy.new(cell_line_to_copy, @current_user, params[:collection_id])
            copied_cell_line_sample = use_case.execute!
            copied_cell_line_sample.container = update_datamodel(
              params[:container], element: copied_cell_line_sample, creating: true
            )
          rescue StandardError => e
            error!(e, 400)
          end
          return present copied_cell_line_sample,
                         with: Entities::CellLineSampleEntity,
                         policy: ElementPolicy.new(current_user, copied_cell_line_sample)
        end
      end

      desc 'Splits a cell line'
      params do
        requires :id, type: Integer, desc: 'id of cell line sample to copy'
        requires :collection_id, type: Integer, desc: 'id of collection of copied cell line sample'
        optional :container, type: Hash, desc: 'root container of element'
      end
      namespace :split do
        post do
          cell_line_to_copy = @current_user.cellline_samples.where(id: [params[:id]]).reorder('id')

          # Split links the new cell line into params[:collection_id], so authorize the *target*
          # collection, not the source scope (which is always the user's own cell lines and would
          # make the check a no-op). writable_collection_for is :add_elements-aware and returns nil
          # when the user may not add elements there.
          error!('403 Forbidden', 403) unless writable_collection_for(params[:collection_id])

          begin
            use_case = Usecases::CellLines::Split.new(cell_line_to_copy.first, @current_user, params[:collection_id])
            splitted_cell_line_sample = use_case.execute!
            if @params.key?('container')
              splitted_cell_line_sample.container = update_datamodel(
                params[:container], element: splitted_cell_line_sample, creating: true
              )
            end
          rescue StandardError => e
            error!(e, 400)
          end
          return present splitted_cell_line_sample,
                         with: Entities::CellLineSampleEntity,
                         policy: ElementPolicy.new(current_user, splitted_cell_line_sample)
        end
      end

      resource :names do
        desc 'Returns all accessable cell line material names and their id'
        get 'all' do
          return present CelllineMaterial.all, with: Entities::CellLineMaterialNameEntity
        end
      end

      resource :material do
        params do
          requires :id, type: Integer, desc: 'id of cell line material to load'
        end
        get ':id' do
          return CelllineMaterial.find(params[:id])
        end
      end
    end
  end
end
