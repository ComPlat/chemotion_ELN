import React from 'react';
import PropTypes from 'prop-types';
import { Badge } from 'react-bootstrap';

import { compareFileNames } from 'src/apps/mydb/elements/details/spectraCompare/utils/compareInfos';

export const titleFromContainer = (container) => container?.name || 'Compare spectra';

// Names of the compared spectra, in curve order: the compared files' names (as the editor labels
// its curves), else the names stored with the selection.
export const comparedSpectraNames = (container) => {
  const fileNames = (compareFileNames(container) || []).filter(Boolean);
  if (fileNames.length > 0) return fileNames;
  const entries = container?.extended_metadata?.analyses_compared;
  if (!Array.isArray(entries)) return [];
  return entries.map((entry) => entry?.file?.name).filter(Boolean);
};

// Read-only list of the compared spectra. The selection is changed in the analysis' inline
// editor: spectra can be added there, and removing one needs a Reset.
const CompareSpectraHeader = ({ container }) => {
  const names = comparedSpectraNames(container);

  return (
    <div className="d-flex flex-wrap gap-1 align-items-center mb-3">
      <span className="me-1">Compared spectra:</span>
      {names.length === 0
        ? <span className="text-muted">none</span>
        : names.map((name, idx) => (
          // eslint-disable-next-line react/no-array-index-key
          <Badge key={`${name}-${idx}`} bg="light" text="dark" className="border fw-normal">
            {name}
          </Badge>
        ))}
    </div>
  );
};

CompareSpectraHeader.propTypes = {
  container: PropTypes.object,
};

CompareSpectraHeader.defaultProps = {
  container: null,
};

export default CompareSpectraHeader;
