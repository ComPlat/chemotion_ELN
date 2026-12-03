import postPrediction from 'src/fetchers/PredictionRequest';

export default class PredictionTemplateFetcher {
  static fetchtemplate(params) {
    return postPrediction('template', params, 'Template loaded');
  }
}
