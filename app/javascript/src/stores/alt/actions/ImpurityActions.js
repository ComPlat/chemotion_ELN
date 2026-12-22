import alt from 'src/stores/alt/alt';
import PngFetcher from 'src/fetchers/PngFetcher';
import SamplesFetcher from 'src/fetchers/SamplesFetcher';
import ImpurityFetcher from 'src/fetchers/ImpurityFetcher';
import CeleryTaskFetcher from 'src/fetchers/CeleryTaskFetcher';

const POLL_INTERVAL_MS = 2000;
// Give up after 30 minutes.
const MAX_POLLS = 900;
let pollTimer = null;

const stopPolling = () => {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
};

class ImpurityActions {

    handleReactantChange(sampleId) {
        return (dispatch) => {
          SamplesFetcher.fetchById(sampleId)
            .then((sample) => {
              const params = { smiles: sample._molecule.cano_smiles };

              return PngFetcher.fetchpng(params).then((pngfile) => {
                sample['png'] = pngfile;

                dispatch({
                  type: 'UPDATE_REACTANT',
                  payload: sample
                });
              });
            })
            .catch((error) => {
              dispatch({
                type: 'UPDATE_REACTANT_ERROR',
                error: error.message || 'Error fetching reactant data'
              });
            });
        };
      }

    handleReagentChange(sampleId) {
        return (dispatch) => {
          SamplesFetcher.fetchById(sampleId)
            .then((sample) => {
              const params = { smiles: sample._molecule.cano_smiles };

              return PngFetcher.fetchpng(params).then((pngfile) => {
                sample['png'] = pngfile;

                dispatch({
                  type: 'UPDATE_REAGENT',
                  payload: sample
                });
              });
            })
            .catch((error) => {
              dispatch({
                type: 'UPDATE_REAGENT_ERROR',
                error: error.message || 'Error fetching reagent data'
              });
            });
        };
      }

    handleProductChange(sampleId) {
        return (dispatch) => {
          SamplesFetcher.fetchById(sampleId)
            .then((sample) => {
              const params = { smiles: sample._molecule.cano_smiles };

              return PngFetcher.fetchpng(params).then((pngfile) => {
                sample['png'] = pngfile;

                dispatch({
                  type: 'UPDATE_PRODUCT',
                  payload: sample
                });
              });
            })
            .catch((error) => {
              dispatch({
                type: 'UPDATE_PRODUCT_ERROR',
                error: error.message || 'Error fetching product data'
              });
            });
        };
      }

    handleSolventChange(sampleId) {
        return (dispatch) => {
          SamplesFetcher.fetchById(sampleId)
            .then((sample) => {
              const params = { smiles: sample._molecule.cano_smiles };

              return PngFetcher.fetchpng(params).then((pngfile) => {
                sample['png'] = pngfile;

                dispatch({
                  type: 'UPDATE_SOLVENT',
                  payload: sample
                });
              });
            })
            .catch((error) => {
              dispatch({
                type: 'UPDATE_SOLVENT_ERROR',
                error: error.message || 'Error fetching solvent data'
              });
            });
        };
      }

    pollTaskStatus(taskId) {
        return (dispatch) => {
          stopPolling();
          const params = { task_id: taskId };
          let polls = 0;

          pollTimer = setInterval(() => {
            polls += 1;
            if (polls > MAX_POLLS) {
              stopPolling();
              dispatch({ error: 'Impurity prediction timed out' });
              return;
            }
            CeleryTaskFetcher.fetchtask(params)
              .then((response) => {
                if (!response || response.error) {
                  stopPolling();
                  dispatch({ error: response?.error || 'Task status unavailable' });
                  return;
                }
                if (response.state === 'SUCCESS' || response.state === 'FAILURE') stopPolling();
                dispatch(response);
              })
              .catch((error) => {
                stopPolling();
                dispatch({ error: error.message });
              });
          }, POLL_INTERVAL_MS);
        };
      }

    // Stops a running task poll, e.g. when the impurity panel unmounts.
    // eslint-disable-next-line class-methods-use-this
    stopPolling() {
        stopPolling();
      }

    fetchApiResponse(params) {
        return (dispatch) => {
          stopPolling();
          ImpurityFetcher.fetchimpurity(params)
            .then((response) => {
              if (!response || response.error || !response.task_id) {
                dispatch({ error: response?.error || 'Impurity prediction failed' });
                return;
              }
              dispatch(response);
              this.pollTaskStatus(response.task_id);
            })
            .catch((error) => {
              dispatch({ error: error.message });
            });
        };
      }

}

export default alt.createActions(ImpurityActions);