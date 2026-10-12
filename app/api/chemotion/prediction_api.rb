# frozen_string_literal: true

module Chemotion
  class PredictionAPI < Grape::API
    # before do
      # return 401 unless current_user.matrix_check_by_name("reactionPrediction")
    # end

    # Molecules and reactions saved from the prediction UI all go to this
    # collection, created for the user on their first save.
    ML_COLLECTION_LABEL = 'MLGenerated'.freeze

    resource :prediction do

      resource :ml_collection do
        desc 'Find or create the collection that prediction saves go to'
        post do
          created = false
          collection = Collection.transaction do
            # Lock the user row so concurrent first saves create only one collection.
            current_user.lock!
            current_user.collections.unlocked.order(:id).find_by(label: ML_COLLECTION_LABEL) || begin
              created = true
              Usecases::Collections::Create.new(current_user).perform!(
                parent_id: nil, label: ML_COLLECTION_LABEL, inventory_id: nil,
              )
            end
          end
          { id: collection.id, label: collection.label, created: created }
        end
      end

      resource :products do
        desc 'Forward prediction'
        params do
          requires :reactant, type: String
          requires :reagent, type: String
          requires :solvent, type: String
          requires :num_res, type: String
          optional :products, type: String
          requires :flag, type: Boolean

        end
        post do
          reactant = params[:reactant]
          reagent = params[:reagent]
          solvent = params[:solvent]
          num_res = params[:num_res]
          products = params[:products]
          flag = params[:flag]
          Ai::Forwardinf.products(reactant, reagent, solvent, num_res, products, flag)
        end
      end

      resource :retro do
        desc 'Retro reaction prediction'
        params do
          optional :smis, type: String
        end
        post do
          smis = params[:smis]
          Ai::Forwardinf.retro(smis)
        end
      end

      resource :retrov2 do
        desc 'Retro reaction prediction'
        params do
          optional :smis, type: String
        end
        post do
          smis = params[:smis]
          Ai::Forwardinf.retrov2(smis)
        end
      end

      resource :impurity do
        desc 'Impurity Prediction'
        params do
          optional :reactants, type: String
          optional :reagents, type: String
          optional :product, type: String
          optional :solvent, type: String
        end
        post do
          Ai::Forwardinf.impurity(params)
        end
      end

      resource :template do
        desc 'Template info'
        params do
          optional :template_id, type: String
        end
        post do
          templateid = params[:template_id]
          Ai::Forwardinf.fetchTemplate(templateid)
        end
      end

      resource :png do
        desc 'Png file'
        params do
          optional :smiles, type: String
        end
        post do
          smis = params[:smiles]
          Ai::Forwardinf.png(smis) 
        end
      end

      resource :celery do
        desc 'Fetch celery task status by id'
        params do
          requires :task_id, type: String
        end
        post do
          task_id = params[:task_id]
          Ai::Forwardinf.fetchTask(task_id)
        end
      end

      # resource :svgfetcher do
      #   desc 'Fetch celery task status by id'
      #   params do
      #     requires :obj_arr, type: Array
      #   end
      #   post do
      #     obj_arr = params[:obj_arr]
      #     Ai::Forwardinf.addSvg(obj_arr)
      #   end
      # end

      
    end
  end
end
