# frozen_string_literal: true

describe Chemotion::PredictionAPI do
  include_context 'api request authorization context'

  let(:forward_params) do
    { reactant: 'CC(=O)O.OCC', reagent: '', solvent: '', num_res: 5, flag: false }
  end
  let(:prediction_enabled) { true }
  let(:matrice_granted) { true }

  before do
    allow(UiComponents).to receive(:enabled?).and_call_original
    allow(UiComponents).to receive(:enabled?).with(:reaction_prediction).and_return(prediction_enabled)
    allow(user).to receive(:matrix_check_by_name).with('reactionPrediction').and_return(matrice_granted)
    allow(Ai::Forwardinf).to receive(:products).and_return('outcomes' => [])
  end

  describe 'POST /api/v1/prediction/products' do
    context 'when the reaction_prediction UI component is disabled' do
      let(:prediction_enabled) { false }

      it 'returns 404 without calling the service' do
        post '/api/v1/prediction/products', params: forward_params

        expect(response).to have_http_status(404)
        expect(Ai::Forwardinf).not_to have_received(:products)
      end
    end

    context 'when the user lacks the reactionPrediction matrice' do
      let(:matrice_granted) { false }

      it 'returns 401 without calling the service' do
        post '/api/v1/prediction/products', params: forward_params

        expect(response).to have_http_status(401)
        expect(Ai::Forwardinf).not_to have_received(:products)
      end
    end

    context 'when enabled and granted' do
      it 'forwards the declared params to the service' do
        post '/api/v1/prediction/products', params: forward_params

        expect(response).to have_http_status(201)
        expect(parsed_json_response).to eq('outcomes' => [])
        expect(Ai::Forwardinf).to have_received(:products)
          .with(hash_including(reactant: 'CC(=O)O.OCC', num_res: 5, flag: false))
      end
    end
  end

  describe 'POST /api/v1/prediction/compound_infos' do
    it 'returns the lookups keyed by SMILES' do
      allow(Ai::CompoundInfo).to receive(:lookup_all).with(%w[CCO C]).and_return('CCO' => {}, 'C' => { cid: 1 })

      post '/api/v1/prediction/compound_infos', params: { smiles: %w[CCO C] }

      expect(response).to have_http_status(201)
      expect(parsed_json_response).to eq('CCO' => {}, 'C' => { 'cid' => 1 })
    end

    it 'rejects a list longer than the limit' do
      too_many = Array.new(Ai::CompoundInfo::MAX_BATCH + 1) { |index| "C#{index}" }

      post '/api/v1/prediction/compound_infos', params: { smiles: too_many }

      expect(response).to have_http_status(400)
    end
  end

  describe 'POST /api/v1/prediction/celery' do
    it 'rejects a task id that is not a plain identifier' do
      post '/api/v1/prediction/celery', params: { task_id: '../x' }

      expect(response).to have_http_status(400)
    end
  end
end
