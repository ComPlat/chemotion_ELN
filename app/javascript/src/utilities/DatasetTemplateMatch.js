import GenericDSsFetcher from 'src/fetchers/GenericDSsFetcher';

const answers = new Map();

export const matchDatasetTemplate = (termId) => {
  if (!termId) return Promise.resolve({ id: null });
  if (!answers.has(termId)) {
    const unanswered = () => {
      answers.delete(termId);
      return null;
    };
    const answer = GenericDSsFetcher.findTemplate(termId).then((result) => {
      if (!result || typeof result !== 'object' || !('data' in result)) return unanswered();
      const { id, ols_term_id: olsTermId } = result.data || {};
      return id ? { id, olsTermId } : { id: null };
    }).catch(unanswered);
    answers.set(termId, answer);
  }
  return answers.get(termId);
};

export const datasetKlassFor = (klasses, termId, match) => {
  if (match && !match.id) return {};
  const matched = match && klasses.find((klass) => klass.id === match.id);
  return matched || klasses.find((klass) => klass.ols_term_id === termId) || {};
};

export const isDatasetMisTyped = (dataset, termId, match) => {
  if (!dataset || dataset.klass_ols === termId || match === undefined) return false;
  return !match || dataset.klass_ols !== match.olsTermId;
};
