import postPrediction from 'src/fetchers/PredictionRequest';

export default class PngFetcher {
  // Resolves to the Base64 drawing, or undefined when it could not be made
  // (the failure is already shown as a notification); callers store the
  // value as image data.
  static fetchpng(params) {
    return postPrediction('png', params).then((png) => (png?.error ? undefined : png));
  }
}
