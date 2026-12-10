import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import {
  Alert, Button, Col, Form, InputGroup, OverlayTrigger, Row, Spinner, Tooltip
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
const MofGenerator = ({ onResult, onDetailsChange, initialResult, initialFile, disabled, storedCif }) => {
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

  // Failed or cancelled analyses leave the sample unchanged, so show its
  // current CIF and result again.
  const restoreCurrent = useCallback(() => {
    setSelectedFile(initialFile || null);
    setResult(initialResult || null);
  }, [initialFile, initialResult]);

  const handleCancel = useCallback(() => {
    activeRequest.current = null;
    setSubmitting(false);
    setError(null);
    restoreCurrent();
  }, [restoreCurrent]);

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
  const ccdcNo = result?.ccdc_no ?? result?.ccdc_number ?? '';
  const ccdcNumber = `${ccdcNo}`.trim().match(/^(?:CCDC[\s:-]*)?(\d+)$/i)?.[1];
  const ccdcLink = result?.ccdc_link ?? (ccdcNumber
    ? `https://www.ccdc.cam.ac.uk/structures/Search?pid=ccdc:${ccdcNumber}` : '');
  let ccdcHref;
  try {
    const url = new URL(ccdcLink);
    if (url.protocol === 'https:' || url.protocol === 'http:') ccdcHref = url.href;
  } catch {
    ccdcHref = undefined;
  }

  const updateDetails = (patch) => {
    if (disabled || submitting) return;
    setResult((current) => ({ ...current, ...patch }));
    onDetailsChange?.(patch);
  };

  return (
    <div className="mof-generator position-relative">
      {(!hasCif || submitting) && <h5>MOF structure (CIF)</h5>}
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
        <div role="group" aria-label="CIF file">
          {submitting && (
            <div role="status" aria-live="polite">
              <div className="d-flex align-items-center gap-2">
                <Spinner animation="border" size="sm" className="text-primary" aria-hidden="true" />
                <span className="fw-semibold">Analyzing CIF</span>
              </div>
            </div>
          )}
          {hasCif && (
            <Row className={`g-3 ${submitting ? 'align-items-end mt-0' : 'align-items-stretch'}`}>
              <Col xs={12} md={submitting ? 12 : 4} className={submitting ? undefined : 'd-flex flex-column'}>
                {!submitting && <Form.Label as="div">MOF structure (CIF)</Form.Label>}
                <div className={`d-flex align-items-center gap-2${submitting ? '' : ' flex-grow-1'}`}>
                  <div className="min-w-0 text-break">
                    {savedDownload || (selectedFile && (
                      <Button
                        variant="link"
                        className="p-0 text-start text-break text-wrap"
                        onClick={downloadSelectedFile}
                      >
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
                      onClick={submitting ? handleCancel : handleRemove}
                      aria-label={submitting ? 'Cancel CIF analysis' : 'Remove CIF'}
                      title={submitting ? 'Cancel analysis' : 'Remove CIF'}
                    >
                      <i className={`fa ${submitting ? 'fa-times' : 'fa-trash-o'}`} aria-hidden="true" />
                      {submitting && <span className="ms-1">Cancel</span>}
                    </Button>
                  )}
                </div>
              </Col>
              {!submitting && (
                <>
                  <Col xs={12} md={4}>
                    <Form.Group controlId="mof-ccdc-no">
                      <Form.Label>CCDC ref No</Form.Label>
                      <Form.Control
                        type="text"
                        value={ccdcNo}
                        disabled={disabled}
                        onChange={(e) => updateDetails({ ccdc_no: e.target.value })}
                      />
                    </Form.Group>
                  </Col>
                  <Col xs={12} md={4}>
                    <Form.Group controlId="mof-ccdc-link">
                      <Form.Label>CCDC link</Form.Label>
                      <InputGroup>
                        <Form.Control
                          type="url"
                          value={ccdcLink}
                          disabled={disabled}
                          onChange={(e) => updateDetails({ ccdc_link: e.target.value })}
                        />
                        <Button
                          as="a"
                          variant="light"
                          href={ccdcHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          disabled={!ccdcHref}
                          aria-label="Open CCDC record"
                          title="Open CCDC record"
                        >
                          <i className="fa fa-external-link" aria-hidden="true" />
                        </Button>
                      </InputGroup>
                    </Form.Group>
                  </Col>
                </>
              )}
            </Row>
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
  onDetailsChange: PropTypes.func,
  initialResult: PropTypes.shape({
    mofid: PropTypes.string,
    mofkey: PropTypes.string,
    topology: PropTypes.string,
    smiles: PropTypes.string,
    filename: PropTypes.string,
    ccdc_no: PropTypes.string,
    ccdc_link: PropTypes.string,
  }),
  disabled: PropTypes.bool,
  initialFile: PropTypes.instanceOf(File),
  storedCif: PropTypes.node,
};

MofGenerator.defaultProps = {
  onResult: null,
  onDetailsChange: null,
  initialResult: null,
  disabled: false,
  initialFile: null,
  storedCif: null,
};

export default MofGenerator;
