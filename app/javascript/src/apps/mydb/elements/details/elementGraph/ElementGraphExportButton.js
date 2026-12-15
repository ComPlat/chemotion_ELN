import React, { useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Dropdown, Spinner } from 'react-bootstrap';
import { useReactFlow } from 'reactflow';
import { rootStore } from 'src/stores/mobx/RootStore';
import * as graphExport from 'src/apps/mydb/elements/details/elementGraph/elementGraphExport';

const FORMATS = [
  { format: 'png', label: 'PNG image' },
  { format: 'svg', label: 'SVG image' },
  { format: 'pdf', label: 'PDF' },
];

const ElementGraphExportButton = ({ fileLabel }) => {
  const { getNodes } = useReactFlow();
  const rootRef = useRef(null);
  const [exporting, setExporting] = useState(false);

  const handleSelect = async (format) => {
    const flow = rootRef.current && rootRef.current.closest('.react-flow');
    const viewport = flow && flow.querySelector('.react-flow__viewport');
    setExporting(true);
    try {
      await graphExport.exportGraph(
        viewport, getNodes(), format, graphExport.exportFileName(fileLabel, format)
      );
    } catch (error) {
      rootStore.notificationsStore.add({
        title: 'Graph export',
        message: `Graph export failed: ${error && error.message ? error.message : error}`,
        level: 'error',
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <span ref={rootRef}>
      <Dropdown onSelect={handleSelect}>
        <Dropdown.Toggle size="sm" variant="light" title="Export" disabled={exporting}>
          {exporting ? <Spinner animation="border" size="sm" /> : <i className="fa fa-download" />}
        </Dropdown.Toggle>
        <Dropdown.Menu>
          {FORMATS.map(({ format, label }) => (
            <Dropdown.Item key={format} eventKey={format}>{label}</Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown>
    </span>
  );
};

ElementGraphExportButton.propTypes = {
  fileLabel: PropTypes.string,
};

ElementGraphExportButton.defaultProps = {
  fileLabel: '',
};

export default ElementGraphExportButton;
