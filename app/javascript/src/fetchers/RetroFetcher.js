import postPrediction from 'src/fetchers/PredictionRequest';

export default class RetroFetcher {
  static fetchprecursors(params) {
    return postPrediction('retro', params, 'Retrosynthesis prediction successful');
  }
}
