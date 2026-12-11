module Chemotion
  class ComputeTaskAPI < Grape::API
    helpers do
      def compute_base_url
        uri = URI.parse(AppConfig.get('compute_config.server').to_s)
        error!('Compute service is not configured', 503) unless uri.is_a?(URI::HTTP) && uri.host.present?

        uri.query = uri.fragment = nil
        uri.path = ''
        uri.to_s
      rescue URI::InvalidURIError
        error!('Compute service is not configured', 503)
      end
    end

    resource :compute_tasks do
      desc 'Return all computational tasks.'
      get :all do
        computed_props = ComputedProp.where(creator: current_user.id).order(updated_at: :desc)

        present computed_props, with: Entities::ComputedPropEntity, root: :compute_tasks
      end

      desc "Handle task by id"
      params do
        requires :id, type: Integer, desc: "Compute task id"
      end
      route_param :id do
        before do
          error!('401 Unauthorized', 401) unless ComputedProp.find(params[:id]).creator == current_user.id
        end

        desc 'Check task status.'
        get :check do
          task = ComputedProp.find(params[:id])

          req = HTTParty.get("#{compute_base_url}/check/#{task.task_id}")
          if req.code == 200
            task.status = req.body.downcase
            task.save!
          end

          present task, with: Entities::ComputedPropEntity, root: :check
        end

        desc 'Revoke task.'
        get :revoke do
          task = ComputedProp.find(params[:id])

          req = HTTParty.get("#{compute_base_url}/revoke/#{task.task_id}")
          if req.code == 200
            task.status = 'revoked'
            task.save!
          end

          present task, with: Entities::ComputedPropEntity, root: :revoke
        end
      end

      desc 'Delete a task.'
      params do
        requires :id, type: Integer, desc: 'Task ID.'
      end
      route_param :id do
        before do
          error!('401 Unauthorized', 401) unless ComputedProp.find(params[:id]).creator == current_user.id
        end

        delete do
          present ComputedProp.find(params[:id]).destroy, with: Entities::ComputedPropEntity
        end
      end
    end
  end
end
