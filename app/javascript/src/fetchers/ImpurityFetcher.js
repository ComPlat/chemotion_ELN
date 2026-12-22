import postPrediction from 'src/fetchers/PredictionRequest';

export default class ImpurityFetcher {
  static fetchimpurity(params) {
    return postPrediction('impurity', params, 'Impurity prediction submitted');
  }
}
