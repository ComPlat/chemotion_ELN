# frozen_string_literal: true

module Chemotion
  class PredictionAPI < Grape::API
    # Molecules and reactions saved from the prediction UI all go to this
    # collection, created for the user on their first save.
    ML_COLLECTION_LABEL = 'MLGenerated'

    # Disabled unless the Reaction Prediction UI component is turned on in
    # config/ui_components.yml (kept in sync with the frontend); respond with a
    # generic 404 like a route that does not exist. When enabled, a user also
    # needs the reactionPrediction matrice.
    before do
      error!('404 Not Found', 404) unless UiComponents.enabled?(:reaction_prediction)
      error!('401 Unauthorized', 401) unless current_user.matrix_check_by_name('reactionPrediction')
    end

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
          requires :num_res, type: Integer, values: 1..100
          optional :products, type: String
          requires :flag, type: Boolean
        end
        post do
          Ai::Forwardinf.products(declared(params).to_h.symbolize_keys)
        end
      end

      resource :retro do
        desc 'Retrosynthesis prediction'
        params do
          requires :smis, type: String
          optional :settings, type: Hash do
            optional :max_ppg, type: Float
            optional :expansion_time, type: Float
            optional :max_depth, type: Float
            optional :max_branching, type: Float
            optional :forbidden_molecule, type: String
          end
        end
        post do
          Ai::Forwardinf.retro(params[:smis], declared(params, include_missing: false)[:settings] || {})
        end
      end

      resource :impurity do
        desc 'Impurity prediction'
        params do
          optional :reactants, type: String
          optional :reagents, type: String
          optional :products, type: String
          optional :solvent, type: String
        end
        post do
          Ai::Forwardinf.impurity(declared(params, include_missing: false).to_h)
        end
      end

      resource :template do
        desc 'Reaction template details'
        params do
          requires :template_id, type: String, regexp: Ai::Forwardinf::ID_PATTERN
        end
        post do
          Ai::Forwardinf.fetch_template(params[:template_id])
        end
      end

      resource :png do
        desc 'Structure drawing (Base64 SVG) of a SMILES'
        params do
          requires :smiles, type: String
        end
        post do
          Ai::Forwardinf.svg(params[:smiles])
        rescue StandardError => e
          Ai::Forwardinf.error_body(e)
        end
      end

      resource :compound_infos do
        desc 'CAS number and vendor links for several SMILES at once, from PubChem'
        params do
          requires :smiles, type: Array[String], desc: "At most #{Ai::CompoundInfo::MAX_BATCH} SMILES"
        end
        post do
          error!('Too many molecules', 400) if params[:smiles].size > Ai::CompoundInfo::MAX_BATCH

          Ai::CompoundInfo.lookup_all(params[:smiles])
        end
      end

      resource :celery do
        desc 'Fetch celery task status by id'
        params do
          requires :task_id, type: String, regexp: Ai::Forwardinf::ID_PATTERN
        end
        post do
          Ai::Forwardinf.fetch_task(params[:task_id])
        end
      end
    end
  end
end
