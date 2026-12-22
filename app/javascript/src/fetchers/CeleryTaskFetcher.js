import postPrediction from 'src/fetchers/PredictionRequest';

export default class CeleryTaskFetcher {
  static fetchtask(params) {
    return postPrediction('celery', params);
  }
}
