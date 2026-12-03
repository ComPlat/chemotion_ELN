import postPrediction from 'src/fetchers/PredictionRequest';

export default class ForwardFetcher {
  static fetchforward(params) {
    return postPrediction('products', params, 'Prediction successful');
  }
}
