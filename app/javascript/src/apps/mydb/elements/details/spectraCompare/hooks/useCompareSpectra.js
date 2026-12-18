import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { FN } from '@complat/react-spectra-editor';

import { loadCompareSpectra } from '../services/compareLoadService';
import { saveCompareSpectra } from '../services/compareSaveService';
import { buildCompareInfos } from '../utils/compareInfos';

const STATUS = Object.freeze({
  IDLE: 'idle',
  LOADING: 'loading',
  READY: 'ready',
  ERROR: 'error',
  SAVING: 'saving',
});

const initialState = {
  status: STATUS.IDLE,
  spectra: [],
  failures: [],
  error: null,
  container: null,
  saveError: null,
};

const sameInfos = (a, b) => {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b)) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i]?.idx !== b[i]?.idx) return false;
  }
  return true;
};

function reducer(state, action) {
  switch (action.type) {
    case 'INIT_CONTAINER':
      return { ...state, container: action.container };
    case 'SET_CONTAINER':
      return { ...state, container: action.container };
    case 'LOAD_START':
      return { ...state, status: STATUS.LOADING, error: null };
    case 'LOAD_SUCCESS':
      return {
        ...state,
        status: STATUS.READY,
        spectra: action.spectra,
        failures: action.failures,
        error: null,
      };
    case 'LOAD_FAIL':
      return {
        ...state,
        status: STATUS.ERROR,
        spectra: [],
        failures: action.failures || [],
        error: action.error,
      };
    case 'SAVE_START':
      return { ...state, status: STATUS.SAVING, saveError: null };
    case 'SAVE_SUCCESS':
      return {
        ...state,
        status: STATUS.READY,
        container: action.container,
        spectra: action.spectra || state.spectra,
        failures: action.failures || state.failures,
        saveError: null,
      };
    case 'SAVE_FAIL':
      return { ...state, status: STATUS.READY, saveError: action.error };
    case 'RESET':
      return { ...initialState };
    default:
      return state;
  }
}

const buildEntityCache = () => {
  const cache = new Map();
  return {
    get(spc) {
      if (!spc) return null;
      const key = spc.idx;
      if (cache.has(key)) return cache.get(key);
      const built = spc.jcamp ? FN.buildData(spc.jcamp) : null;
      const entity = built?.entity || null;
      cache.set(key, entity);
      return entity;
    },
    invalidate(keys = null) {
      if (!keys) {
        cache.clear();
        return;
      }
      keys.forEach((k) => cache.delete(k));
    },
  };
};

export const useCompareSpectra = ({ sample, container }, deps = {}) => {
  const [state, dispatch] = useReducer(reducer, initialState);
  const cacheRef = useRef(buildEntityCache());
  const loadRef = useRef(0);
  const previousInfosRef = useRef([]);

  const load = deps.load || loadCompareSpectra;
  const save = deps.save || saveCompareSpectra;

  useEffect(() => {
    if (container && container !== state.container) {
      dispatch({ type: 'INIT_CONTAINER', container });
    }
  }, [container]); // eslint-disable-line react-hooks/exhaustive-deps

  const compareInfos = useMemo(
    () => buildCompareInfos(sample, state.container || container),
    [sample, state.container, container],
  );

  useEffect(() => {
    if (sameInfos(previousInfosRef.current, compareInfos)) return;
    previousInfosRef.current = compareInfos;

    if (compareInfos.length === 0) {
      cacheRef.current.invalidate();
      dispatch({ type: 'LOAD_SUCCESS', spectra: [], failures: [] });
      return;
    }

    loadRef.current += 1;
    const callId = loadRef.current;
    dispatch({ type: 'LOAD_START' });

    load(compareInfos)
      .then(({ spectra, failures }) => {
        if (callId !== loadRef.current) return;
        cacheRef.current.invalidate();
        if (spectra.length === 0 && failures.length > 0) {
          dispatch({
            type: 'LOAD_FAIL',
            error: new Error('Unable to decode any spectrum.'),
            failures,
          });
          return;
        }
        dispatch({ type: 'LOAD_SUCCESS', spectra, failures });
      })
      .catch((error) => {
        if (callId !== loadRef.current) return;
        dispatch({ type: 'LOAD_FAIL', error, failures: [] });
      });
  }, [compareInfos, load]);

  const multiEntities = useMemo(() => (
    state.spectra.map((spc) => cacheRef.current.get(spc)).filter(Boolean)
  ), [state.spectra]);

  const setContainer = useCallback((nextContainer) => {
    dispatch({ type: 'SET_CONTAINER', container: nextContainer });
  }, []);

  const persist = useCallback(async ({
    payloads,
    frontCurveIdx = 0,
    container: containerOverride = null,
  } = {}) => {
    const containerForSave = containerOverride || state.container;
    if (!containerForSave) {
      return null;
    }
    dispatch({ type: 'SAVE_START' });
    try {
      const result = await save({
        container: containerForSave,
        spectra: state.spectra,
        payloads,
        frontCurveIdx,
      }, { combineSpectraComparison: deps.combineSpectraComparison });
      const refreshedInfos = buildCompareInfos(sample, result.container);
      const refreshed = refreshedInfos.length > 0
        ? await load(refreshedInfos)
        : { spectra: [], failures: [] };

      previousInfosRef.current = refreshedInfos;
      cacheRef.current.invalidate();
      dispatch({
        type: 'SAVE_SUCCESS',
        container: result.container,
        spectra: refreshed.spectra,
        failures: refreshed.failures,
      });
      return { ...result, ...refreshed };
    } catch (error) {
      dispatch({ type: 'SAVE_FAIL', error });
      throw error;
    }
  }, [load, sample, save, state.container, state.spectra, deps.combineSpectraComparison]);

  const reset = useCallback(() => dispatch({ type: 'RESET' }), []);

  return {
    status: state.status,
    spectra: state.spectra,
    failures: state.failures,
    error: state.error,
    saveError: state.saveError,
    container: state.container,
    multiEntities,
    setContainer,
    persist,
    reset,
  };
};

export const COMPARE_STATUS = STATUS;
export default useCompareSpectra;
