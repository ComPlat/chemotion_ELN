import React, {
  useState, useEffect, useCallback, useMemo,
} from 'react';
import PropTypes from 'prop-types';
import { AgGridReact } from 'ag-grid-react';
import buildHierarchicalMaterialRows from 'src/utilities/sampleHierarchicalCompositions';
import { getMaterialTypeSync } from 'src/utilities/hierarchicalFormulaParser';

const COMPOSITION_DEFAULT_COL_DEF = {
  editable: false,
  flex: 1,
  wrapHeaderText: true,
  autoHeaderHeight: true,
  autoHeight: true,
  sortable: false,
  resizable: false,
  suppressMovable: true,
  cellClass: ['border-end'],
  headerClass: ['border-end', 'px-2'],
};

// The components API takes these fields as numbers, so a cell edit is parsed here ("12,5" → 12.5,
// blank → null). Text that is not a number is ignored and the cell keeps its old value.
const parseCompositionNumber = (value) => {
  const text = String(value ?? '').trim();
  if (text === '') return null;
  const parsed = parseFloat(text.replace(',', '.'));
  return Number.isNaN(parsed) ? undefined : parsed;
};

const setNumericField = (onFieldChange, field) => (params) => {
  const value = parseCompositionNumber(params.newValue);
  if (value === undefined) return false;
  onFieldChange(params.data.index, field, value);
  return true;
};

// Edited as text: for numeric data ag-grid would pick its number editor, whose <input type="number">
// drops a decimal comma in an English browser ("8,5" → 85). setNumericField parses the text instead.
const NUMERIC_TEXT_CELL = { cellDataType: false, cellEditor: 'agTextCellEditor' };

export const buildCompositionColumnDefs = (onFieldChange) => [
  {
    headerName: 'Components',
    field: 'sourceAlias',
    minWidth: 90,
    cellClass: ['lh-base', 'border-end'],
  },
  {
    headerName: 'Type',
    field: 'materialType',
    minWidth: 100,
    maxWidth: 130,
    headerTooltip: 'Hierarchical material role',
    tooltipValueGetter: (params) => {
      const subType = params.data?.materialSubType;
      if (!subType || subType === params.data?.materialType || subType === 'Unknown') return null;
      return subType;
    },
    valueGetter: (params) => (params.data?.materialType ?? 'Unknown'),
    cellClass: ['lh-base', 'border-end'],
  },
  {
    headerName: 'Calc. wt.%',
    field: 'weightRatioCalcProcessed',
    minWidth: 110,
    cellClass: ['lh-base', 'border-end'],
  },
  {
    headerName: 'Exp. wt.%',
    field: 'weight_ratio_exp',
    editable: true,
    cellClass: ['editable-cell', 'border-end'],
    minWidth: 110,
    ...NUMERIC_TEXT_CELL,
    valueSetter: setNumericField(onFieldChange, 'weight_ratio_exp'),
  },
  {
    headerName: 'Molar mass [g/mol]',
    field: 'molar_mass',
    editable: true,
    cellClass: ['editable-cell', 'border-end'],
    minWidth: 110,
    ...NUMERIC_TEXT_CELL,
    valueSetter: setNumericField(onFieldChange, 'molar_mass'),
  },
  {
    headerName: 'Calc. mol ratio',
    field: 'molarRatioCalcMM',
    minWidth: 110,
    valueGetter: (p) => (p.data?.molarRatioCalcMM ?? '-'),
    cellClass: ['lh-base', 'border-end'],
  },
  {
    headerName: 'Calc. mol%',
    field: 'molarPercentCalc',
    minWidth: 100,
    valueGetter: (p) => (p.data?.molarPercentCalc ?? '-'),
    cellClass: ['lh-base', 'border-end'],
  },
  {
    headerName: 'Exp. mol ratio',
    field: 'molarRatioExpMM',
    minWidth: 110,
    valueGetter: (p) => (p.data?.molarRatioExpMM ?? '-'),
    cellClass: ['lh-base', 'border-end'],
  },
  {
    headerName: 'Exp. mol%',
    field: 'molarPercentExp',
    minWidth: 100,
    valueGetter: (p) => (p.data?.molarPercentExp ?? '-'),
    cellClass: ['lh-base', 'border-end'],
  },
];

/**
 * Renders the hierarchical material composition table using AG Grid.
 * Mounted deferred (one animation frame) to avoid ResizeObserver loop errors
 * when switching sample type during a heavy layout change.
 */
// A saved sample already exists, so asking to create it would be wrong; its table fills from the structure.
export const compositionNoRowsMessage = (isNew) => (isNew
  ? 'Create sample to generate the table.'
  : 'Draw the structure to generate the table.');

const HierarchicalCompositionTable = ({
  components, molfile, onFieldChange, isNew,
}) => {
  const [mounted, setMounted] = useState(false);
  const [shapesJson, setShapesJson] = useState(null);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    fetch('/json/surfaceChemistryShapes.json')
      .then((response) => response.json())
      .then(setShapesJson)
      .catch(() => setShapesJson(null));
  }, []);

  const columnDefs = useCallback(() => buildCompositionColumnDefs(onFieldChange), [onFieldChange])();
  const { rowsData } = buildHierarchicalMaterialRows(components, molfile);
  const gridRowData = useMemo(() => (
    (Array.isArray(rowsData) ? rowsData : []).map((row) => {
      const { type, subType } = getMaterialTypeSync(row.template_id, shapesJson);
      return { ...row, materialType: type, materialSubType: subType };
    })
  ), [rowsData, shapesJson]);
  const fitColumnsToGrid = useCallback((params) => {
    params.api.sizeColumnsToFit();
  }, []);

  const getRowId = useCallback((params) => {
    const id = params.data?.index;
    return id !== undefined && id !== null ? `component-${id}` : `row-${params.node?.rowIndex ?? 0}`;
  }, []);

  if (!mounted) return null;

  return (
    <>
      <h5 className="mt-3">Composition table:</h5>
      <div className="ag-theme-alpine sample-form-composition-grid mb-3">
        <AgGridReact
          columnDefs={columnDefs}
          defaultColDef={COMPOSITION_DEFAULT_COL_DEF}
          rowData={gridRowData}
          getRowId={getRowId}
          rowHeight={25}
          domLayout="autoHeight"
          onGridReady={fitColumnsToGrid}
          onGridSizeChanged={fitColumnsToGrid}
          onFirstDataRendered={fitColumnsToGrid}
          singleClickEdit
          stopEditingWhenCellsLoseFocus
          overlayNoRowsTemplate={compositionNoRowsMessage(isNew)}
        />
      </div>
    </>
  );
};

HierarchicalCompositionTable.propTypes = {
  // eslint-disable-next-line react/forbid-prop-types
  components: PropTypes.array.isRequired,
  molfile: PropTypes.string,
  onFieldChange: PropTypes.func.isRequired,
  isNew: PropTypes.bool,
};

HierarchicalCompositionTable.defaultProps = {
  molfile: null,
  isNew: false,
};

export default HierarchicalCompositionTable;
