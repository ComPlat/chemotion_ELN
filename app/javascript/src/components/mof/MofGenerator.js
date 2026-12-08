import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import {
  Alert, Button, OverlayTrigger, Spinner, Tooltip
} from 'react-bootstrap';
import Dropzone from 'src/components/common/Dropzone';
import MofFetcher from 'src/fetchers/MofFetcher';
import UIStore from 'src/stores/alt/stores/UIStore';
import Utils from 'src/utilities/Functions';

const CIF_ACCEPT = { 'chemical/x-cif': ['.cif'], 'text/plain': ['.cif'] };

const readFileText = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsText(file);
});

/**
 * MOF CIF panel: analyze on drop, with immediate download and removal controls.
 */
const MofGenerator = ({ onResult, initialResult, initialFile, disabled, storedCif }) => {
  const { hasMof } = UIStore.getState();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(initialResult);
  const [selectedFile, setSelectedFile] = useState(initialFile);
  const activeRequest = useRef(null);
  const downloadUrl = useRef(null);

  useLayoutEffect(() => () => { activeRequest.current = null; }, []);

  // Follow a new result from the sample (e.g. after Save) without an effect.
  const [shownInitialResult, setShownInitialResult] = useState(initialResult);
  if (initialResult !== shownInitialResult) {
    setShownInitialResult(initialResult);
    setResult(initialResult || null);
  }

  useEffect(() => () => {
    if (downloadUrl.current) {
      URL.revokeObjectURL(downloadUrl.current);
      downloadUrl.current = null;
    }
  }, [selectedFile]);

  const persist = useCallback((payload, file = null) => {
    setResult(payload);
    if (onResult) onResult({ result: payload, file });
  }, [onResult]);

  const handleRemove = useCallback(() => {
    activeRequest.current = null;
    setSubmitting(false);
    setSelectedFile(null);
    setError(null);
    setResult(null);
    if (onResult) onResult({ result: null, file: null, removeCif: true });
  }, [onResult]);

  const downloadSelectedFile = useCallback(() => {
    if (!selectedFile) return;
    if (!downloadUrl.current) downloadUrl.current = URL.createObjectURL(selectedFile);
    Utils.downloadFile({ contents: downloadUrl.current, name: selectedFile.name });
  }, [selectedFile]);

  // A failed analysis leaves the sample unchanged, so show its current CIF and
  // result again; otherwise Remove next to the failed file would clear them.
  const restoreCurrent = useCallback(() => {
    setSelectedFile(initialFile || null);
    setResult(initialResult || null);
  }, [initialFile, initialResult]);

  const analyzeFile = useCallback(async (file) => {
    if (!file || activeRequest.current || disabled || !hasMof) return;
    const request = {};
    activeRequest.current = request;

    setSubmitting(true);
    setSelectedFile(file);
    setError(null);
    setResult(null);

    try {
      const cif = await readFileText(file);
      if (activeRequest.current !== request) return;
      const response = await MofFetcher.analyze(cif, file.name);
      if (activeRequest.current !== request) return;
      if (!response?.mofid) {
        restoreCurrent();
        setError(response?.error || 'The MOF service could not analyze this CIF file.');
        return;
      }
      persist({ ...response, filename: file.name }, file);
    } catch (e) {
      if (activeRequest.current === request) {
        restoreCurrent();
        setError(e?.message || 'MOFid conversion failed');
      }
    } finally {
      if (activeRequest.current === request) {
        activeRequest.current = null;
        setSubmitting(false);
      }
    }
  }, [disabled, hasMof, persist, restoreCurrent]);

  const onDropAccepted = useCallback((acceptedFiles) => {
    const file = acceptedFiles?.[0];
    if (!file) return;
    if (!/\.cif$/i.test(file.name)) {
      setError('Only .cif files are accepted');
      return;
    }
    return analyzeFile(file);
  }, [analyzeFile]);

  const onDropRejected = useCallback(() => {
    setError('Only .cif files are accepted');
  }, []);

  const dropDisabled = disabled || !hasMof;
  const filename = selectedFile?.name || result?.filename;
  const hasCif = !!(selectedFile || result?.filename || storedCif);
  const savedDownload = !submitting && storedCif;

  return (
    <div className="mof-generator position-relative">
      {!hasCif && !submitting && (
        <div className="text-muted small mb-3 pe-5 d-flex align-items-center gap-1">
          <span>Upload a CIF to generate a MOFid and MOFkey.</span>
          <OverlayTrigger
            placement="top"
            overlay={(
              <Tooltip id="mof-upload-hint">
                Building-block SMILES and topology are included. Structures should be 3D
                frameworks without disorder; remove non-framework solvent when possible.
              </Tooltip>
            )}
          >
            <i className="fa fa-info-circle" role="button" tabIndex={0} aria-label="MOF upload guidance" />
          </OverlayTrigger>
        </div>
      )}

      {!hasMof && (
        <Alert variant="warning" className="py-2">
          The MOF service is not configured on this instance. CIF analysis is unavailable.
        </Alert>
      )}

      {!dropDisabled && !hasCif && !submitting && (
        <Dropzone
          multiple={false}
          accept={CIF_ACCEPT}
          onDropAccepted={onDropAccepted}
          onDropRejected={onDropRejected}
          className="attachment-dropzone rounded mb-3"
        >
          <span>
            Drop a .cif file here, or click to upload
          </span>
        </Dropzone>
      )}

      {(submitting || hasCif) && (
        <div className="border rounded p-3 mb-3 surface-lighten4" role="group" aria-label="CIF file">
          {submitting && (
            <div role="status" aria-live="polite">
              <div className="d-flex align-items-center gap-2">
                <Spinner animation="border" size="sm" className="text-primary" aria-hidden="true" />
                <span className="fw-semibold">Analyzing CIF</span>
              </div>
            </div>
          )}
          {hasCif && (
            <div className={`d-flex align-items-center gap-2${submitting ? ' mt-3' : ''}`}>
              <div className="min-w-0 text-break">
                {savedDownload || (selectedFile && (
                  <Button variant="link" className="p-0 text-start text-break text-wrap" onClick={downloadSelectedFile}>
                    <i className="fa fa-download me-1" aria-hidden="true" />
                    {filename}
                  </Button>
                ))}
              </div>
              {!disabled && (
                <Button
                  variant={submitting ? 'outline-secondary' : 'outline-danger'}
                  size="sm"
                  className="flex-shrink-0"
                  onClick={handleRemove}
                  aria-label={submitting ? 'Cancel CIF analysis' : 'Remove CIF'}
                  title={submitting ? 'Cancel analysis and remove CIF' : 'Remove CIF'}
                >
                  <i className={`fa ${submitting ? 'fa-times' : 'fa-trash-o'}`} aria-hidden="true" />
                  {submitting && <span className="ms-1">Cancel</span>}
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      {error && (
        <Alert variant="danger" className="py-2" onClose={() => setError(null)} dismissible>
          {error}
        </Alert>
      )}
    </div>
  );
};

MofGenerator.propTypes = {
  onResult: PropTypes.func,
  initialResult: PropTypes.shape({
    mofid: PropTypes.string,
    mofkey: PropTypes.string,
    topology: PropTypes.string,
    smiles: PropTypes.string,
    filename: PropTypes.string,
  }),
  disabled: PropTypes.bool,
  initialFile: PropTypes.instanceOf(File),
  storedCif: PropTypes.node,
};

MofGenerator.defaultProps = {
  onResult: null,
  initialResult: null,
  disabled: false,
  initialFile: null,
  storedCif: null,
};

export default MofGenerator;
