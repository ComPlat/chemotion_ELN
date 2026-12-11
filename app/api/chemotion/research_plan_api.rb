# frozen_string_literal: true

module Chemotion
  # rubocop: disable Metrics/ClassLength

  class ResearchPlanAPI < Grape::API
    include Grape::Kaminari
    helpers ParamsHelpers
    helpers CollectionHelpers
    helpers ContainerHelpers
    helpers UserLabelHelpers
    helpers LiteratureHelpers

    namespace :research_plans do
      desc "Return serialized research plans of current user. #{CollectionHelpers::LIST_DETAIL_LEVEL_DESC_NOTE}"
      params do
        optional :collection_id, type: Integer, desc: 'Collection id'
        optional :filter_created_at, type: Boolean, desc: 'filter by created at or updated at'
        optional :user_label, type: Integer, desc: 'user label'
        optional :from_date, type: Integer, desc: 'created_date from in ms'
        optional :to_date, type: Integer, desc: 'created_date to in ms'
      end
      paginate per_page: 7, offset: 0, max_per_page: 100
      get do
        resolved_collection, scope = collection_scope_for(params[:collection_id], ResearchPlan, :research_plans)
        scope = scope.order('research_plans.created_at DESC')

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

        research_plans = paginate(scope).map do |research_plan|
          Entities::ResearchPlanEntity.represent(
            research_plan,
            displayed_in_list: true,
            detail_levels: detail_levels,
          )
        end

        { research_plans: research_plans }
      end

      desc 'Create a research plan'
      params do
        requires :name, type: String, desc: 'Research plan name'
        optional :body, type: Array, desc: 'Research plan body'
        optional :collection_id, type: Integer, desc: 'Collection ID'
        requires :container, type: Hash, desc: 'Containers'
        optional :user_labels, type: Array
        optional :segments, type: Array, desc: 'Segments'
        optional :attachments, type: Array, desc: 'Attachments'
        optional :source_plan_id, type: Integer, desc: 'Research plan to copy attachments from'
        optional :literatures, type: Hash
      end
      post do
        collection = writable_collection_for(params[:collection_id])
        error!('403 Forbidden', 403) if params[:collection_id] && collection.nil?

        copier = Usecases::Attachments::Copy.new(
          params[:attachments], current_user, source_plan_id: params[:source_plan_id]
        )
        copier.transaction do
          attributes = {
            name: params[:name],
            body: params[:body],
          }

          attributes.delete(:can_copy)
          literatures = attributes.delete(:literatures)
          research_plan = ResearchPlan.new attributes
          research_plan.creator = current_user
          research_plan.container = update_datamodel(params[:container], element: research_plan, creating: true)
          research_plan.save!

          research_plan.collections << collection if collection

          all_coll_owner_id = collection && user_ids.exclude?(collection.user_id) ? collection.user_id : current_user.id
          all_coll = Collection.get_all_collection_for_user(all_coll_owner_id)
          # Avoid violating the unique (research_plan_id, collection_id) index when
          # the chosen collection is already the user's "All" collection.
          research_plan.collections << all_coll if all_coll && research_plan.collections.exclude?(all_coll)

          create_literatures_and_literals(research_plan, literatures)

          research_plan.save_segments(segments: params[:segments], current_user_id: current_user.id)
          copier.execute!(research_plan)

          update_element_labels(research_plan, params[:user_labels], current_user.id)
          @element_policy = ElementPolicy.new(current_user, research_plan)
          present research_plan.reload,
                  with: Entities::ResearchPlanEntity,
                  root: :research_plan,
                  policy: @element_policy
          present :attachments_omitted, true if copier.attachments_omitted
        end
      rescue Usecases::Attachments::Copy::Forbidden
        error!('403 Forbidden', 403)
      rescue Usecases::Attachments::Copy::InvalidInput => e
        error!(e.message, 400)
      rescue Usecases::Attachments::Copy::QuotaExceeded => e
        error!(e.message, 422)
      rescue Usecases::Attachments::Copy::Error
        error!('Unable to copy attachment files', 422)
      end

      namespace :table_schemas do
        desc 'Return serialized table schemas of current user'
        get do
          { table_schemas: ResearchPlanTableSchema.where(creator: current_user) }
        end

        desc 'Save table schema'
        params do
          requires :name, type: String
          requires :value, type: Hash
        end
        post do
          attributes = {
            name: params[:name],
            value: params[:value],
          }

          table_schema = ResearchPlanTableSchema.new attributes
          table_schema.creator = current_user
          table_schema.save!

          present table_schema, with: Entities::ResearchPlanTableSchemaEntity
        end

        desc 'Delete table schema'
        route_param :id do
          before do
            unless TableSchemaPolicy.new(current_user, ResearchPlanTableSchema.find(params[:id])).destroy?
              error!('401 Unauthorized', 401)
            end
          end
          delete do
            present ResearchPlanTableSchema.find(params[:id]).destroy, with: Entities::ResearchPlanTableSchemaEntity
          end
        end
      end

      desc 'Return element linked to research plan'
      params do
        requires :id, type: Integer, desc: 'Research plan id'
        requires :element, type: String, desc: 'Sample or Reaction'
      end

      get 'linked' do
        type = "#{params[:element]}_id"
        ResearchPlan.where('body @> ?', [{ value: { type => params[:id] } }].to_json).select(:id, :name)
      end

      desc 'Return serialized research plan by id'
      params do
        requires :id, type: Integer, desc: 'Research plan id'
      end
      route_param :id do
        get do
          research_plan = ResearchPlan.find(params[:id])
          @element_policy = ElementPolicy.new(current_user, research_plan)
          error!('401 Unauthorized', 401) unless @element_policy.read?
          # TODO: Refactor this massively ugly fallback to be in a more convenient place
          # (i.e. the entity or maybe return a null element from the model)
          if research_plan.research_plan_metadata.nil?
            research_plan.build_research_plan_metadata(
              title: research_plan.name,
              subject: '',
            )
          end
          {
            research_plan: Entities::ResearchPlanEntity.represent(
              research_plan,
              detail_levels: ElementDetailLevelCalculator.new(user: current_user, element: research_plan).detail_levels,
              policy: @element_policy,
            ),
            attachments: Entities::AttachmentEntity.represent(research_plan.attachments),
            literatures: Entities::LiteratureEntity.represent(
              citation_for_elements(params[:id], 'ResearchPlan'),
              with_user_info: true,
            ),
          }
        rescue ActiveRecord::RecordNotFound
          error!('404 Not Found', 404)
        end
      end

      desc 'Update research plan by id'
      params do
        requires :id, type: Integer, desc: 'Research plan id'
        optional :name, type: String, desc: 'Research plan name'
        optional :body, type: Array, desc: 'Research plan body'
        optional :wellplate_ids, type: Array, desc: 'Research plan Wellplates'
        requires :container, type: Hash, desc: 'Research plan analyses'
        optional :user_labels, type: Array
        optional :segments, type: Array, desc: 'Segments'
        optional :literatures, type: Hash
      end
      route_param :id do
        before do
          @element_policy = ElementPolicy.new(current_user, ResearchPlan.find(params[:id]))
          error!('401 Unauthorized', 401) unless @element_policy.update?
        end

        put do
          research_plan = ResearchPlan.find(params[:id])
          attributes = declared(params.except(:segments, :user_labels), include_missing: false)
          update_datamodel(attributes[:container], element: research_plan, creating: false)
          attributes.delete(:container)
          attributes.delete(:literatures)

          if (research_plan = ResearchPlan.find(params[:id]))
            research_plan.update!(attributes)
            research_plan.save_segments(segments: params[:segments], current_user_id: current_user.id)
            update_element_labels(research_plan, params[:user_labels], current_user.id)
          end

          research_plan.reload
          detail_levels = ElementDetailLevelCalculator.new(user: current_user, element: research_plan).detail_levels
          {
            research_plan: Entities::ResearchPlanEntity.represent(
              research_plan,
              detail_levels: detail_levels,
              policy: @element_policy,
            ),
            attachments: Entities::AttachmentEntity.represent(research_plan.attachments),
            literatures: Entities::LiteratureEntity.represent(
              citation_for_elements(research_plan.id, 'ResearchPlan'),
              with_user_info: true,
            ),
          }
        end
      end

      desc 'Save svg file to filesystem'
      params do
        requires :svg_file, type: String, desc: 'SVG raw file'
        requires :is_chemdraw, type: Boolean, desc: 'is chemdraw file?'
        optional :sdf_file, type: String, desc: 'Molfile of the drawing'
      end
      post :svg do
        sdf = params[:sdf_file]
        if Chemotion::MolfilePolymerSupport.has_polymer_content?(sdf)
          # A drawing with shapes only gets the server's picture, as samples do. It is already final.
          # When the server cannot draw it, the field gets no picture rather than the editor's one.
          svg = Chemotion::SurfaceSvgComposer.render(sdf)
        elsif params[:svg_file].strip.empty?
          # An empty picture would be stored as an empty file and replace the field's picture.
          error!('422 Unprocessable Entity: empty SVG', 422) if sdf.blank?

          # An editor may give no picture (Ketcher, for a drawing it can only write as V3000). It is drawn from
          # the molfile, as for samples, so that the field never shows the picture of a previous drawing.
          svg = Chemotion::SvgRenderer.render_svg_from_molfile(sdf, service: 'ketcher')
          svg = KetcherService::SVGProcessor.new(svg).centered_and_scaled_svg if svg.present?
        else
          svg = params[:svg_file]
          processor = if params[:is_chemdraw]
                        Chemotion::ChemdrawSvgProcessor.new(svg)
                      else
                        KetcherService::SVGProcessor.new(svg)
                      end
          svg = processor.centered_and_scaled_svg
        end

        if svg.blank?
          { svg_path: nil }
        else
          digest = Digest::SHA256.hexdigest svg
          digest = Digest::SHA256.hexdigest digest
          svg_file_name = "#{digest}.svg"
          svg_file_path = "public/images/research_plans/#{svg_file_name}"

          svg_file = File.new(svg_file_path, 'w+')
          svg_file.write(svg)
          svg_file.close

          { svg_path: svg_file_name }
        end
      end

      desc 'Save image file to filesystem'
      params do
        requires :file, type: File
      end
      post :image do
        file_name = params[:file][:filename]
        file_extname = File.extname(file_name)

        public_name = "#{SecureRandom.uuid}#{file_extname}"
        public_path = "public/images/research_plans/#{public_name}"

        File.binwrite(public_path, params[:file][:tempfile].read)

        {
          file_name: file_name,
          public_name: public_name,
        }
      end

      desc 'Export research plan by id'
      params do
        requires :id, type: Integer, desc: 'Research plan id'
        optional :export_format, type: Symbol, desc: 'Export format', values: %i[docx odt html markdown latex]
      end
      route_param :id do
        before do
          error!('401 Unauthorized', 401) unless ElementPolicy.new(current_user, ResearchPlan.find(params[:id])).read?
        end

        get :export do
          research_plan = ResearchPlan.find(params[:id])

          # convert researhc plan
          export = Export::ExportResearchPlan.new current_user, research_plan, params[:export_format]

          # return the response "as is"
          env['api.format'] = :binary

          if params[:export_format]
            # return a file
            content_type 'application/octet-stream'

            # init the export object
            if %i[html markdown latex].include? params[:export_format]
              header['Content-Disposition'] = "attachment; filename=\"#{research_plan.name}.zip\""
              present export.to_zip
            else
              header['Content-Disposition'] = "attachment; filename=\"#{research_plan.name}.#{params[:export_format]}\""
              present export.to_file
            end
          else
            send_data export.to_html, filename: 'document.docx'
          end
        end
      end

      desc 'Export research plan table by id and field_id'
      params do
        requires :id, type: Integer, desc: 'Research plan id'
        requires :field_id, type: String, desc: 'Field id'
      end
      route_param :id do
        before do
          error!('401 Unauthorized', 401) unless ElementPolicy.new(current_user, ResearchPlan.find(params[:id])).read?
        end

        get 'export_table/:field_id' do
          research_plan = ResearchPlan.find(params[:id])
          field = research_plan.body.find { |f| f['id'] == params[:field_id] }

          # return the response "as is" and set the content type and the filename
          env['api.format'] = :binary
          content_type 'application/vnd.ms-excel'
          header['Content-Disposition'] = 'attachment; filename="Table.xlsx"'

          export = Export::ExportResearchPlanTable.new
          export.generate_sheet(field['value']['columns'], field['value']['rows'])
          export.read
        end
      end

      desc 'Import Wellplate as table into a research plan'
      params do
        requires :id, type: Integer, desc: 'Research plan id'
        requires :wellplate_id, type: String, desc: 'Wellplate id'
      end
      route_param :id do
        before do
          @element_policy = ElementPolicy.new(current_user, ResearchPlan.find(params[:id]))
          error!('401 Unauthorized', 401) unless @element_policy.update?
          error!('401 Unauthorized', 401) unless ElementPolicy.new(
            current_user, Wellplate.find(params[:wellplate_id])
          ).read?
        end

        post 'import_wellplate/:wellplate_id' do
          wellplate = Wellplate.find(params[:wellplate_id])
          research_plan = ResearchPlan.find(params[:id])
          exporter = Usecases::ResearchPlans::ImportWellplateAsTable.new(research_plan, wellplate)
          begin
            exporter.execute!

            {
              research_plan: Entities::ResearchPlanEntity.represent(
                research_plan,
                detail_levels: ElementDetailLevelCalculator.new(
                  user: current_user, element: research_plan,
                ).detail_levels,
                policy: @element_policy,
              ),
              attachments: Entities::AttachmentEntity.represent(research_plan.attachments),
            }
          rescue StandardError => e
            error!(e, 500)
          end
        end
      end

      desc 'Import table from spreadsheet into a research plan'
      params do
        requires :id, type: Integer, desc: 'Research plan id'
        requires :attachment_id, type: String, desc: 'Wellplate id'
      end
      route_param :id do
        before do
          research_plan = ResearchPlan.find(params[:id])
          @element_policy = ElementPolicy.new(current_user, research_plan)
          error!('401 Unauthorized', 401) unless @element_policy.update?
        end

        post 'import_table/:attachment_id' do
          research_plan = ResearchPlan.find(params[:id])
          attachment = research_plan.attachments.find(params[:attachment_id])
          exporter = Usecases::ResearchPlans::ImportTableFromSpreadsheet.new(research_plan, attachment)
          begin
            exporter.execute!

            {
              research_plan: Entities::ResearchPlanEntity.represent(
                research_plan,
                detail_levels: ElementDetailLevelCalculator.new(
                  user: current_user, element: research_plan,
                ).detail_levels,
                policy: @element_policy,
              ),
              attachments: Entities::AttachmentEntity.represent(research_plan.attachments),
            }
          rescue StandardError => e
            error!(e, 500)
          end
        end
      end
    end
  end

  # rubocop: enable Metrics/ClassLength
end
