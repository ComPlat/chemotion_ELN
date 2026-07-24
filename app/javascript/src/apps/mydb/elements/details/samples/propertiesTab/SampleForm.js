/* eslint-disable max-len */
/* eslint-disable react/sort-comp */
/* eslint-disable react/forbid-prop-types */
import React, { useState, useEffect, useCallback } from 'react';
import PropTypes from 'prop-types';
import { pick } from 'lodash';
import {
  Alert, Button, Form, InputGroup,
  Overlay, OverlayTrigger, Tooltip, Popover, Row, Col,
  ButtonGroup, ButtonToolbar
} from 'react-bootstrap';
import { AgGridReact } from 'ag-grid-react';
import { Select, CreatableSelect } from 'src/components/common/Select';
import DetailActions from 'src/stores/alt/actions/DetailActions';
import NumeralInputWithUnitsCompo from 'src/apps/mydb/elements/details/NumeralInputWithUnitsCompo';
import NumericInputUnit from 'src/apps/mydb/elements/details/NumericInputUnit';
import TextRangeWithAddon from 'src/apps/mydb/elements/details/samples/propertiesTab/TextRangeWithAddon';
import { SampleTypesOptions } from 'src/components/staticDropdownOptions/options';
import SampleDetailsSolvents from 'src/apps/mydb/elements/details/samples/propertiesTab/SampleDetailsSolvents';
import { StoreContext } from 'src/stores/mobx/RootStore';
import InventoryFetcher from 'src/fetchers/InventoryFetcher';
import UIStore from 'src/stores/alt/stores/UIStore';
import MoleculeFetcher from 'src/fetchers/MoleculesFetcher';
import ButtonGroupToggleButton from 'src/components/common/ButtonGroupToggleButton';
import SampleDetailsComponents from 'src/apps/mydb/elements/details/samples/propertiesTab/SampleDetailsComponents';
import MofGenerator from 'src/components/mof/MofGenerator';
import MofDetails from 'src/components/mof/MofDetails';
import {
  attachMofCif, detachMofCif, mofResultFromAnalysis, pendingMofCif, resolveFragments, savedMofCif
} from 'src/components/mof/mofUtils';
import Sample from 'src/models/Sample';
import Utils from 'src/utilities/Functions';
import { isValidMoleculeName } from 'src/utilities/MoleculeNameValidation';
import { SAMPLE_TYPE_HIERARCHICAL_MATERIAL } from 'src/models/Sample';
import Component from 'src/models/Component';
import buildHierarchicalMaterialRows from 'src/utilities/sampleHierarchicalCompositions';
import { HIERARCHICAL_PROPERTY_OPTIONS } from 'src/utilities/hierarchicalPropertyConfig';
import HierarchicalMaterialSection from 'src/apps/mydb/elements/details/samples/propertiesTab/HierarchicalMaterialSection';


/**
 * Normalizes components that may be in API-format (with nested component_properties)
 * to a flat format where source, molar_mass, weight_ratio_exp etc. are top-level fields.
 * This handles the case where the backend returns components with nested component_properties
 * before the async initialComponents() call has had a chance to flatten them.
 */
const flattenApiFormatComponents = (components) => (components || []).map((comp) => {
  if (comp.component_properties && !comp.source) {
    const { component_properties, ...rest } = comp;
    return { ...rest, ...component_properties };
  }
  return comp;
});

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

const buildCompositionColumnDefs = (onFieldChange) => [
  {
    headerName: 'Components',
    field: 'sourceAlias',
    minWidth: 90,
    cellClass: ['lh-base', 'border-end'],
  },
  {
    headerName: 'Calc. wt. ratio',
    field: 'weightRatioCalcProcessed',
    minWidth: 110,
    cellClass: ['lh-base', 'border-end'],
  },
  {
    headerName: 'Exp. wt. ratio',
    field: 'weight_ratio_exp',
    editable: true,
    cellClass: ['editable-cell', 'border-end'],
    minWidth: 110,
    valueSetter: (params) => {
      if (params.newValue != null) onFieldChange(params.data.index, 'weight_ratio_exp', params.newValue);
    },
  },
  {
    headerName: 'Molar mass [g/mol]',
    field: 'molar_mass',
    editable: true,
    cellClass: ['editable-cell', 'border-end'],
    minWidth: 110,
    valueSetter: (params) => {
      if (params.newValue != null) onFieldChange(params.data.index, 'molar_mass', params.newValue);
    },
  },
  {
    headerName: 'Calc. mol. ratio',
    field: 'molarRatioCalcMM',
    minWidth: 110,
    valueGetter: (p) => (p.data?.molarRatioCalcMM ?? '-'),
    cellClass: ['lh-base', 'border-end'],
  },
  {
    headerName: 'Exp. mol. ratio',
    field: 'molarRatioExpPercent',
    minWidth: 110,
    valueGetter: (p) => (p.data?.molarRatioExpPercent !== '-' ? (p.data?.molarRatioExpPercent ?? '-') : '-'),
    cellClass: ['lh-base', 'border-end'],
  },
  {
    headerName: 'Calc. mol. percentage',
    field: 'molarRatioCalcPercent',
    minWidth: 120,
    valueGetter: (p) => (p.data?.molarRatioCalcPercent !== '-' ? (p.data?.molarRatioCalcPercent ?? '-') : '-'),
    cellClass: ['lh-base', 'border-end'],
  },
  {
    headerName: 'Exp. wt. ratio/MM',
    field: 'weightRatioCalcMM',
    minWidth: 120,
    valueGetter: (p) => (p.data?.weightRatioCalcMM ?? '-'),
    cellClass: ['lh-base', 'border-end'],
  },
];

/**
 * Renders the hierarchical material composition table using AG Grid.
 * Mounted deferred (one animation frame) to avoid ResizeObserver loop errors
 * when switching sample type during a heavy layout change.
 */
function HierarchicalCompositionTable({ components, onFieldChange }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  const columnDefs = useCallback(() => buildCompositionColumnDefs(onFieldChange), [onFieldChange])();
  const { rowsData } = buildHierarchicalMaterialRows(components);
  const gridRowData = Array.isArray(rowsData) ? rowsData : [];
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
          overlayNoRowsTemplate="Create sample to generate the table."
        />
      </div>
    </>
  );
}

HierarchicalCompositionTable.propTypes = {
  components: PropTypes.array.isRequired, // eslint-disable-line react/forbid-prop-types
  onFieldChange: PropTypes.func.isRequired,
};

export default class SampleForm extends React.Component {
  static contextType = StoreContext;
  constructor(props) {
    super(props);

    this.sampleTypeRef = React.createRef();

    const selectedOption = SampleTypesOptions.find(
      (option) => option.value === props.sample.sample_type
    );

    this.state = {
      molarityBlocked: (props.sample.molarity_value || 0) <= 0,
      isMolNameLoading: false,
      moleculeFormulaWas: props.sample.molecule_formula,
      sumFormula: null,
      densityMolarity: props.sample.molarity_value !== 0 ? 'molarity' : 'density',
      selectedSampleType: selectedOption || SampleTypesOptions[0],
      pendingTypeChange: null,
      enableComponentLabel: false,
      enableComponentPurity: false,
      mofMoleculeError: null,
      moleculeNameInputValue: props.sample.molecule_name?.label || props.sample.molecule_name?.value || '',
      components: flattenApiFormatComponents(props.sample.components),
    };

    this.handleFieldChanged = this.handleFieldChanged.bind(this);
    this.updateMolName = this.updateMolName.bind(this);
    this.updateStereoAbs = this.updateStereoAbs.bind(this);
    this.updateStereoRel = this.updateStereoRel.bind(this);
    this.addMolName = this.addMolName.bind(this);
    this.handleRangeChanged = this.handleRangeChanged.bind(this);
    this.handleMeltingPointDecomposedChanged = this.handleMeltingPointDecomposedChanged.bind(this);
    this.handleMetricsChange = this.handleMetricsChange.bind(this);
    this.fetchNextInventoryLabel = this.fetchNextInventoryLabel.bind(this);
    this.matchSelectedCollection = this.matchSelectedCollection.bind(this);
    this.markSumFormulaUndefined = this.markSumFormulaUndefined.bind(this);
    this.handleMassCalculation = this.handleMassCalculation.bind(this);
    this.calculateMolecularMass = this.calculateMolecularMass.bind(this);
    this.switchDensityMolarity = this.switchDensityMolarity.bind(this);
    this.handleMixtureComponentChanged = this.handleMixtureComponentChanged.bind(this);
    this.handleMofResult = this.handleMofResult.bind(this);
    this.handleMofDetailsChanged = this.handleMofDetailsChanged.bind(this);
    this.handleSampleTypeChanged = this.handleSampleTypeChanged.bind(this);
    this.handleComponentFieldChanged = this.handleComponentFieldChanged.bind(this);
  }

  componentDidUpdate(prevProps) {
    if (this.props.sample !== prevProps.sample && this.state.pendingTypeChange) {
      this.cancelSampleTypeChange();
    }
    const { isMolNameLoading } = this.state;
    if (this.props !== prevProps && isMolNameLoading) {
      this.setState({ isMolNameLoading: false });
    }

    // Sync moleculeNameInputValue when molecule_name changes
    const currentMoleculeName = this.props.sample?.molecule_name;
    const prevMoleculeName = prevProps.sample?.molecule_name;

    const prevComponents = prevProps.sample?.components || [];
    const nextComponents = this.props.sample?.components || [];
    // Sync component state when the sample object reference changes (e.g. after save returns
    // a fresh Sample from the API), or when the components data itself changes.
    // Using reference equality as the first check ensures that saves always refresh the list
    // even when the array was mutated in-place (same reference, same JSON).
    if (prevProps.sample !== this.props.sample
      || JSON.stringify(prevComponents) !== JSON.stringify(nextComponents)) {
      this.setState({ components: flattenApiFormatComponents(nextComponents) });
    }

    if (currentMoleculeName !== prevMoleculeName) {
      // Use the label for display if available, otherwise fall back to value
      const displayValue = currentMoleculeName?.label || currentMoleculeName?.value || '';
      this.setState({
        moleculeNameInputValue: String(displayValue)
      });
    }
  }

  componentWillUnmount() {
    this.mofAnalysisRequest = {};
    if (this.mofMoleculeRequest) this.props.setMoleculeLoading(false);
    this.mofMoleculeRequest = null;
  }

  handleToggle = (key) => {
    this.setState((prevState) => ({
      [key]: !prevState[key],
    }));
  };

  renderCheckbox = (key, label, className) => {
    const isChecked = this.state[key];
    const id = `checkbox-${key}`;

    return (
      <Form.Check
        className={className}
        style={{ margin: 0 }}
        type="checkbox"
        id={id}
        checked={isChecked}
        onChange={() => this.handleToggle(key)}
        label={<label htmlFor={id} style={{ cursor: 'pointer', marginBottom: 0 }}>{label}</label>}
      />
    );
  };

  formulaChanged() {
    return this.props.sample.molecule_formula !== this.state.moleculeFormulaWas;
  }

  handleAmountChanged(amount) {
    const { sample } = this.props;
    sample.setAmountAndNormalizeToGram(amount);
  }

  handleMolarityChanged(molarity) {
    const { sample, handleSampleChanged } = this.props;
    sample.setMolarity(molarity);
    sample.changed = true;
    this.setState({ molarityBlocked: false });
    handleSampleChanged(sample);
  }

  handleSampleTypeChanged(sampleType) {
    const { sample } = this.props;
    if (sample.isMof() !== (sampleType.value === 'MOF')) {
      this.setState({ pendingTypeChange: { sample, sampleType } });
      return;
    }
    this.applySampleTypeChange(sampleType);
  }

  confirmSampleTypeChange = () => {
    const { pendingTypeChange } = this.state;
    this.setState({ pendingTypeChange: null }, () => {
      if (pendingTypeChange?.sample === this.props.sample && this.props.sample.can_update) {
        this.applySampleTypeChange(pendingTypeChange.sampleType);
      }
    });
  };

  cancelSampleTypeChange = () => {
    this.setState({ pendingTypeChange: null });
  };

  applySampleTypeChange(sampleType) {
    const { sample, handleSampleChanged } = this.props;

    const wasMof = sample.isMof();
    const changingMofType = wasMof !== (sampleType.value === 'MOF');
    // Clear while still a MOF so its molecule ID, name, and SVG are reset too.
    if (changingMofType && wasMof) sample.clearMoleculeData();

    // selectedSampleType = {label: 'Single molecule', value: 'Micromolecule'}
    sample.updateSampleType(sampleType.value);
    this.setState({ selectedSampleType: sampleType, pendingTypeChange: null });

    if (changingMofType) {
      this.mofAnalysisRequest = {};
      this.mofMoleculeRequest = null;
      this.props.setMoleculeLoading(false);
      this.setState({ mofMoleculeError: null, moleculeNameInputValue: '' });
      sample.components = [];
      if (sample.isMof()) {
        sample.decoupled = false;
        sample.sum_formula = '';
        sample.molecular_mass = 0;
        sample.clearMoleculeData();
      }
    }

    // Leaving MOF: discard the CIF-derived identifiers and their CIF so they do
    // not linger on a Micromolecule/Mixture sample.
    if (wasMof && !sample.isMof() && sample.sample_details) {
      const details = { ...sample.sample_details };
      delete details.mof;
      sample.sample_details = details;
      detachMofCif(sample, true);
    }

    // Convert ordinary molecule structures to components, never the combined MOF molecule.
    if (!wasMof && sampleType.value === 'Mixture' && sample.molecule && sample.molfile) {
      this.createComponentsFromCurrentSample(sample);
    }

    handleSampleChanged(sample);
  }

  /**
   * Creates components from the current sample when switching to Mixture type.
   * Uses the new method from Sample model.
   * @param {Sample} sample - The sample to create components from
   */
  createComponentsFromCurrentSample(sample) {
    // Use the new method from Sample model
    sample.createComponentsFromCurrentSample('ketcher')
      .then((result) => {
        if (result) {
          this.props.handleSampleChanged(sample);
        }
      })
      .catch((errorMessage) => {
        // Show error notification
        this.context.notifications.add({
          title: 'Error Creating Components',
          message: `Failed to create components: ${errorMessage}`,
          level: 'error',
          position: 'tc',
          autoDismiss: 10
        });
      });
  }

  handleDensityChanged(density) {
    const { sample, handleSampleChanged } = this.props;
    sample.setDensity(density);
    sample.changed = true;
    this.setState({ molarityBlocked: true });
    handleSampleChanged(sample);
  }

  handleMolecularMassChanged(mass) {
    const { sample, handleSampleChanged } = this.props;
    sample.setMolecularMass(mass);
    sample.changed = true;
    handleSampleChanged(sample);
  }

  handleMixtureAmountLChanged(e, sample) {
    const { handleSampleChanged } = this.props;

    const totalVolume = e && (e.value || e.value === 0) ? e.value : e;
    sample.setTotalMixtureVolume(totalVolume);

    // Trigger React re-render by calling handleSampleChanged directly
    // This ensures the UI updates to show the new concentration values
    handleSampleChanged(sample);
  }

  handleMixtureComponentChanged(sample) {
    this.props.handleSampleChanged(sample);
  }

  /**
   * Handles a CIF analysis result from MofGenerator: structures it into the
   * (SUR)MOF configuration (Format ID / Format Key / Topology / Catenation and
   * fragments are retrieved from the CIF output) and persists it onto
   * sample_details.mof, preserving any user-entered configuration flags.
   * The CIF itself is kept for reference in the sample's MOF CIF container,
   * replacing the previous one. A null result removes the mof block and an
   * unsaved CIF; removeCif also marks the saved CIF for deletion on Save.
   * @param {{ result: Object|null, file: File|null, removeCif?: boolean }} payload
   */
  handleMofResult({ result, file, removeCif = false }) {
    const { sample, handleSampleChanged } = this.props;
    this.mofAnalysisRequest = {};
    this.mofMoleculeRequest = null;
    this.props.setMoleculeLoading(false);
    this.setState({ mofMoleculeError: null });
    const nextDetails = { ...(sample.sample_details || {}) };

    const prev = sample.sample_details?.mof || {};
    if (!result) {
      delete nextDetails.mof;
      detachMofCif(sample, removeCif);
    } else {
      if (file) attachMofCif(sample, file);
      nextDetails.mof = {
        ...mofResultFromAnalysis(result),
        // keep configuration the user set that the CIF cannot provide
        name: prev.name || '',
        surface_coated: prev.surface_coated,
        substrate: prev.substrate || '',
        coating: prev.coating || '',
        dimensions: prev.dimensions || '',
        format_comments: prev.format_comments || '',
        defects: prev.defects || [],
      };
    }

    sample.sample_details = nextDetails;
    sample.changed = true;
    handleSampleChanged(sample);

    if (result) {
      this.resolveMofFragments(sample);
      this.attachMofMolecule(sample);
    }
  }

  /**
   * Resolve each MOF fragment's SMILES into IUPAC / InChI / canonical SMILES /
   * molfile via the molecule service, then persist the enriched fragments.
   * @param {Sample} sample
   */
  resolveMofFragments(sample) {
    const { handleSampleChanged } = this.props;
    const mof = sample.sample_details?.mof;
    if (!mof?.fragments?.length) return;
    const request = this.mofAnalysisRequest;

    return resolveFragments(mof.fragments)
      .then((fragments) => {
        const currentMof = sample.sample_details?.mof;
        if (request !== this.mofAnalysisRequest || sample !== this.props.sample || !sample.isMof() || !currentMof) return;
        // Enrich matching structures without overwriting metadata edited during lookup.
        const currentFragments = currentMof.fragments.map((frag, index) => {
          if (!mof.fragments[index] || frag.smiles !== mof.fragments[index].smiles) return frag;
          return {
            ...frag,
            ...pick(fragments[index], [
              'molecule_id', 'iupac', 'sum_formula', 'inchikey', 'inchistring', 'cano_smiles', 'svg_file',
            ]),
          };
        });
        sample.sample_details = { ...sample.sample_details, mof: { ...currentMof, fragments: currentFragments } };
        sample.changed = true;
        handleSampleChanged(sample);
      })
      .catch(() => {});
  }

  /**
   * Build a single combined molecule from the MOF fragment SMILES (the same way
   * a mixture builds its combined molecule) and attach it as sample.molecule.
   * This gives the MOF real chemical identifiers (InChI / SMILES / molfile) and
   * lets it save, since the backend requires a molecule. Repeated requests for
   * the same submitted building-block SMILES within an analysis are ignored.
   * @param {Sample} sample
   */
  async attachMofMolecule(sample) {
    const { handleSampleChanged, setMoleculeLoading } = this.props;
    const analysisRequest = this.mofAnalysisRequest;
    const fragments = sample.sample_details?.mof?.fragments || [];
    const combinedSmiles = [...new Set(
      fragments
        .flatMap((frag) => `${frag.smiles ?? ''}`.split('.'))
        .map((s) => s.trim())
        .filter(Boolean)
    )].join('.');

    // Compare submitted input, not the server's canonical SMILES. Keep failed
    // attempts too: metadata edits must not retry or invalidate a pending lookup.
    const previous = this.mofMoleculeLookup;
    if (previous?.sample === sample && previous.analysisRequest === analysisRequest
      && previous.smiles === combinedSmiles) return;
    this.mofMoleculeLookup = { sample, analysisRequest, smiles: combinedSmiles };
    this.setState({ mofMoleculeError: null });

    // Reuse a resolved molecule only when it represents the current building blocks.
    if (combinedSmiles && sample.isValid && Sample.sameSmilesSet(combinedSmiles, sample.molecule_cano_smiles)) {
      this.mofMoleculeRequest = null;
      setMoleculeLoading(false);
      return;
    }

    const request = {};
    this.mofMoleculeRequest = request;
    // Apply results and errors only to the sample and analysis that started the lookup.
    const isCurrent = () => request === this.mofMoleculeRequest && analysisRequest === this.mofAnalysisRequest
      && sample === this.props.sample && sample.isMof() && sample.sample_details?.mof;
    sample.clearMoleculeData();
    sample.changed = true;
    setMoleculeLoading(true);
    handleSampleChanged(sample);

    try {
      if (!combinedSmiles) throw new Error('The CIF analysis returned no building-block SMILES.');
      const molecule = await MoleculeFetcher.fetchBySmi(combinedSmiles, null, null, 'ketcher');
      if (!isCurrent()) return;
      if (!molecule?.id || !molecule.molfile || !molecule.inchikey
        || ['DUMMY', 'DECOUPLED'].includes(molecule.inchikey)) {
        throw new Error('The molecule service could not resolve the MOF building blocks.');
      }
      sample.molecule = molecule;
      sample.molecule_id = molecule.id;
      sample.molfile = molecule.molfile;
      sample.changed = true;
      handleSampleChanged(sample);
    } catch (error) {
      if (isCurrent()) {
        const message = `${error?.message || 'Molecule lookup failed.'} The sample cannot be saved until its molecule is resolved.`;
        this.setState({ mofMoleculeError: { sample, analysisRequest, message } });
        this.context.notifications.add({
          title: 'MOF molecule lookup failed',
          message,
          level: 'error',
        });
      }
    } finally {
      if (request === this.mofMoleculeRequest) {
        this.mofMoleculeRequest = null;
        setMoleculeLoading(false);
      }
    }
  }

  retryMofMolecule = () => {
    const { sample } = this.props;
    const error = this.state.mofMoleculeError;
    if (!sample.can_update || !sample.isMof() || this.mofMoleculeRequest
      || error?.sample !== sample || error.analysisRequest !== this.mofAnalysisRequest) return;
    this.mofMoleculeLookup = null;
    return this.attachMofMolecule(sample);
  };

  /**
   * Persists edits made in the (SUR)MOF details editor onto sample_details.mof.
   * @param {Object} mof - the updated mof configuration
   */
  handleMofDetailsChanged(mof) {
    const { sample, handleSampleChanged } = this.props;
    const structureChanged = !Sample.sameSmilesSet(
      (sample.sample_details?.mof?.fragments || []).map((frag) => frag.smiles || '').join('.'),
      (mof.fragments || []).map((frag) => frag.smiles || '').join('.'),
    );
    sample.sample_details = { ...(sample.sample_details || {}), mof };
    sample.changed = true;
    handleSampleChanged(sample);
    // Metadata edits must preserve the molecule even when raw and canonical SMILES differ.
    if (structureChanged) this.attachMofMolecule(sample);
  }

  /**
   * Shared name / label fields used by Mixture and MOF sample types
   * (no molecule structure editor).
   */
  simplifiedIdentityFields(sample) {
    if (sample.isMof()) {
      const mof = sample.sample_details?.mof || {};
      const purityLabel = (
        <span className="d-inline-flex align-items-center gap-1">
          Purity
          <OverlayTrigger
            trigger={['hover', 'focus']}
            placement="top"
            overlay={<Tooltip id="mof-purity-range">Enter a value from 0 to 1 (e.g. 0.95 = 95%).</Tooltip>}
          >
            <i className="fa fa-info-circle" role="button" tabIndex={0} aria-label="Purity range" />
          </OverlayTrigger>
        </span>
      );
      return (
        <>
          <Row className="align-items-end mb-4">
            <Col md={6}>{this.mofNameInput()}</Col>
            <Col md={6}>{this.textInput(sample, 'name', 'Name (MOF class)')}</Col>
          </Row>
          <Row className="align-items-end mb-4">
            <Col md={3}>{this.textInput(sample, 'short_label', 'Short label', true)}</Col>
            <Col md={3}>{this.textInput(sample, 'external_label', 'External label')}</Col>
            <Col md={3} className="d-flex align-items-end">
              {this.inventoryLabelSection(sample)}
              {this.nextInventoryLabel(sample)}
            </Col>
            <Col md={3}>{this.textInput(sample, 'location', 'Location')}</Col>
          </Row>
          <Row className="align-items-end mb-4">
            <Col md={3}>{this.textInput(sample, 'xref_color', 'Color')}</Col>
            <Col md={3}>
              {this.numInputWithoutTable(sample, 'purity', 'n', ['n'], 5, purityLabel, '', !sample.can_update)}
            </Col>
            <Col md={3} className="pb-2">
              <Form.Check
                type="checkbox"
                id="mof-surface-coated"
                name="mofSurfaceCoated"
                label="surface-coated MOF"
                checked={mof.surface_coated ?? Boolean(mof.substrate || mof.coating || mof.dimensions)}
                disabled={!sample.can_update}
                onChange={(e) => {
                  if (!sample.can_update) return;
                  this.handleMofDetailsChanged({ ...mof, surface_coated: e.target.checked });
                }}
              />
            </Col>
          </Row>
        </>
      );
    }

    return (
      <>
        <Row className="align-items-end mb-4">
          <Col md={4}>
            {this.textInput(sample, 'name', 'Name')}
          </Col>
          <Col md={4}>
            {this.textInput(sample, 'external_label', 'External label')}
          </Col>
          <Col md={4} className="d-flex align-items-end">
            {this.inventoryLabelSection(sample)}
            {this.nextInventoryLabel(sample)}
          </Col>
        </Row>
        <Row className="align-items-end mb-4">
          <Col md={4}>
            {this.textInput(sample, 'short_label', 'Short label', true)}
          </Col>
          <Col md={4}>
            {this.textInput(sample, 'location', 'Location')}
          </Col>
          {sample.isHierarchicalMaterial() ? (
            <Col md={4}>
              {this.textInput(sample, 'color', 'Color')}
            </Col>
          ) : (
            <Col md={4}>
              {this.drySolventCheckbox(sample)}
            </Col>
          )}
        </Row>
        {sample.isHierarchicalMaterial() && (
          <Row className="align-items-end mb-4">
            <Col md={4}>
              {this.drySolventCheckbox(sample)}
            </Col>
          </Row>
        )}
      </>
    );
  }

  structureEditorButton(isDisabled) {
    return (
      <Button
        onClick={this.props.showStructureEditor}
        disabled={isDisabled}
        variant="light"
      >
        <i className="fa fa-pencil" />
      </Button>
    );
  }

  // Info button display info message when one hover over it
  infoButton() {
    return (
      <OverlayTrigger
        placement="top"
        overlay={(
          <Tooltip id="assignButton">
            Information mirrored to the reaction table describing the content of pure
            compound or amount of pure compound in a given solution
          </Tooltip>
        )}
      >
        <Button variant="light">
          <i className="fa fa-info" />
        </Button>
      </OverlayTrigger>
    );
  }

  drySolventCheckbox(sample) {
    if (sample.can_update) {
      return (
        <Form.Check
          id={`sample-dry-solvent-${sample.id}`}
          checked={sample.dry_solvent}
          onChange={(e) => this.handleFieldChanged('dry_solvent', e.target.checked)}
          label="Anhydrous"
          className="my-2"
        />
      );
    }

    return (<span />);
  }

  decoupledCheckbox(sample) {
    if (sample.can_update) {
      return (
        <Form.Check
          id={`sample-decoupled-${sample.id}`}
          checked={sample.decoupled}
          onChange={(e) => this.handleFieldChanged('decoupled', e.target.checked)}
          label="Decoupled"
          className="my-2"
        />
      );
    }

    return (<span />);
  }

  openMolName(sample) {
    if (!sample.molecule?.id || sample.molecule.id === '_none_') return;
    this.setState({ isMolNameLoading: true });
    DetailActions.updateMoleculeNames(sample);
  }

  addMolName(moleculeName) {
    const { sample } = this.props;
    if (!sample.molecule?.id || sample.molecule.id === '_none_') return;
    this.setState({ isMolNameLoading: true });
    DetailActions.updateMoleculeNames(sample, moleculeName);
  }

  updateMolName(e) {
    const { sample } = this.props;
    sample.molecule_name = e;
    this.props.handleSampleChanged(sample);
  }

  updateStereoAbs(e) {
    const { sample } = this.props;
    if (!sample.stereo) sample.stereo = {};
    sample.stereo.abs = e.value;
    this.props.handleSampleChanged(sample);
  }

  updateStereoRel(e) {
    const { sample } = this.props;
    if (!sample.stereo) sample.stereo = {};
    sample.stereo.rel = e.value;
    this.props.handleSampleChanged(sample);
  }

  switchDensityMolarity(e) {
    this.setState({ densityMolarity: e });
  }

  stereoAbsInput() {
    const { sample } = this.props;
    const absValue = sample.stereo ? sample.stereo.abs : 'any';

    const absOptions = [
      { label: 'any', value: 'any' },
      { label: 'rac', value: 'rac' },
      { label: 'meso', value: 'meso' },
      { label: 'delta', value: 'delta' },
      { label: 'lambda', value: 'lambda' },
      { label: '(S)', value: '(S)' },
      { label: '(R)', value: '(R)' },
      { label: '(Sp)', value: '(Sp)' },
      { label: '(Rp)', value: '(Rp)' },
      { label: '(Sa)', value: '(Sa)' },
      { label: '(Ra)', value: '(Ra)' },
    ];

    return (
      <Form.Group>
        <Form.Label>Stereo abs</Form.Label>
        <Select
          name="stereoAbs"
          isDisabled={!sample.can_update}
          options={absOptions}
          onChange={this.updateStereoAbs}
          value={absOptions.find(({ value }) => value === absValue)}
        />
      </Form.Group>
    );
  }

  stereoRelInput() {
    const { sample } = this.props;
    const relValue = sample.stereo ? sample.stereo.rel : 'any';

    const relOptions = [
      { label: 'any', value: 'any' },
      { label: 'syn', value: 'syn' },
      { label: 'anti', value: 'anti' },
      { label: 'p-geminal', value: 'p-geminal' },
      { label: 'p-ortho', value: 'p-ortho' },
      { label: 'p-meta', value: 'p-meta' },
      { label: 'p-para', value: 'p-para' },
      { label: 'cis', value: 'cis' },
      { label: 'trans', value: 'trans' },
      { label: 'fac', value: 'fac' },
      { label: 'mer', value: 'mer' },
    ];

    return (
      <Form.Group>
        <Form.Label>Stereo rel</Form.Label>
        <Select
          name="stereoRel"
          isDisabled={!sample.can_update}
          options={relOptions}
          onChange={this.updateStereoRel}
          value={relOptions.find(({ value }) => value === relValue)}
        />
      </Form.Group>
    );
  }

  moleculeInput() {
    const { sample } = this.props;
    const { isMolNameLoading, moleculeNameInputValue } = this.state;
    const isMoleculeNameDisabled = !sample.can_update || sample.isHierarchicalMaterial();
    const moleculeId = sample.molecule?.id;
    const mnos = moleculeId && moleculeId !== '_none_' ? sample.molecule_names : [];
    const mno = sample.molecule_name;
    const newMolecule = !mno || sample._molecule?.id !== mno.mid;
    let moleculeNames = newMolecule ? [] : [mno];
    if (sample && mnos) { moleculeNames = moleculeNames.concat(mnos); }

    const formattedOptions = moleculeNames.filter((name) => name).map((name) => {
      if (typeof name === 'string') {
        return { label: name, value: name, type: '' };
      }
      return {
        label: name.label || name.value || name.name || String(name),
        value: name.value || name.label || name.name || String(name),
        type: name.desc || ''
      };
    }).filter((name, _, names) => {
      if (name.type === 'alternate' || name.type?.startsWith('defined by user')) {
        const hasMainVersion = names.some(
          (other) => other.label === name.label
            && !(other.type === 'alternate' || other.type?.toLowerCase().startsWith('defined by user'))
        );
        return !hasMainVersion;
      }
      return true;
    });

    const molNameInvalid = moleculeNameInputValue !== '' && !isValidMoleculeName(moleculeNameInputValue);
    // Bail out on a structure redraw: mno still holds the previous molecule's name,
    // which must not be shown as selected for the new one. Only a name that carries a
    // `mid` for a *different* molecule is stale -- a name just picked from the dropdown
    // is stored raw by updateMolName and has no `mid` at all, and must stay selected.
    const staleMoleculeName = !mno || (mno.mid != null && sample._molecule?.id !== mno.mid);
    const selectedMoleculeName = !staleMoleculeName && mno.label
      ? { value: mno.value, label: mno.label, type: mno.desc || mno.type || '' }
      : null;
    const labelText = sample.isHierarchicalMaterial() ? 'Material' : 'Molecule name';

    return (
      <Form.Group>
        <Form.Label>{labelText}</Form.Label>
        <InputGroup>
          <CreatableSelect
            name="moleculeName"
            isClearable
            isInputEditable={!isMoleculeNameDisabled}
            inputValue={isMoleculeNameDisabled ? undefined : moleculeNameInputValue}
            isDisabled={isMoleculeNameDisabled}
            options={formattedOptions}
            onMenuOpen={() => this.openMolName(sample)}
            onChange={(selectedOption) => {
              const value = selectedOption ? selectedOption.label : '';
              this.setState({ moleculeNameInputValue: value });
              this.updateMolName(selectedOption);
            }}
            formatOptionLabel={(option, { context }) => {
              if (context === 'menu') {
                return option.type ? `${option.label}(${option.type})` : option.label;
              }
              return option.label;
            }}
            onInputChange={(inputValue, { action }) => {
              if (action === 'input-change') {
                this.setState({ moleculeNameInputValue: inputValue });
              }
            }}
            isLoading={isMolNameLoading}
            value={selectedMoleculeName}
            onCreateOption={(inputValue) => {
              if (!isValidMoleculeName(inputValue)) return;
              this.setState({ moleculeNameInputValue: inputValue });
              this.addMolName(inputValue);
            }}
            placeholder="Enter or select a molecule name"
            allowCreateWhileLoading
            formatCreateLabel={(inputValue) => `Create "${inputValue}"`}
            className={`flex-grow-1${molNameInvalid ? ' is-invalid' : ''} ${isMoleculeNameDisabled ? 'molecule-name-select--disabled' : ''}`}
          />
          {this.structureEditorButton(!sample.can_update)}
          {molNameInvalid && (
            <Form.Control.Feedback type="invalid" style={{ display: 'block' }}>
              Name contains invalid characters (control or invisible characters are not allowed).
            </Form.Control.Feedback>
          )}
        </InputGroup>
      </Form.Group>
    );
  }

  /**
   * Plain molecule-name input for MOF samples. Unlike the micromolecule selector,
   * the MOF name is user-given (not generated from the structure) and stored as a
   * plain string on sample_details.mof.name so it is always kept.
   */
  mofNameInput() {
    const { sample, handleSampleChanged } = this.props;
    const value = sample.sample_details?.mof?.name || '';

    return (
      <Form.Group className="w-100">
        <Form.Label>Molecule name</Form.Label>
        <Form.Control
          id="txinput_mof_name"
          type="text"
          value={value}
          placeholder="Enter a molecule name"
          disabled={!sample.can_update}
          onChange={(e) => {
            const mof = { ...(sample.sample_details?.mof || {}), name: e.target.value };
            sample.sample_details = { ...(sample.sample_details || {}), mof };
            sample.changed = true;
            handleSampleChanged(sample);
          }}
        />
      </Form.Group>
    );
  }

  handleRangeChanged(field, lower, upper, label) {
    const { sample, handleSampleChanged } = this.props;
    sample.updateRange(field, lower, upper, label);
    handleSampleChanged(sample);
  }

  // Toggle the "Decomposed" state for melting point. When checked, the numeric
  // range is cleared because the substance decomposes before melting and no
  // temperature can be measured.
  handleMeltingPointDecomposedChanged(checked) {
    const { sample, handleSampleChanged } = this.props;
    sample.xref = { ...(sample.xref || {}), melting_point_decomposed: !!checked };
    if (checked) {
      sample.updateRange('melting_point', '', '', '');
    }
    handleSampleChanged(sample);
  }

  /* eslint-disable camelcase */
  matchSelectedCollection(currentCollection) {
    const { sample } = this.props;
    const { collection_labels } = sample.tag?.taggable_data || [];
    const result = collection_labels?.filter((object) => object.id === currentCollection.id).length > 0;
    return result;
  }

  fetchNextInventoryLabel() {
    const { currentCollection } = UIStore.getState();
    const message = (
      <div className="text-start">
        <p className="mb-1">Could not find next inventory label.</p>
        <p className="mb-1">
          Please define an inventory label for this collection in the Account &amp; Profile page.
          Select the collection and assign a name, prefix, and starting counter.
        </p>
      </div>
    );
    if (this.matchSelectedCollection(currentCollection)) {
      InventoryFetcher.fetchInventoryOfCollection(currentCollection.id)
        .then((result) => {
          if (result && result.prefix && result.counter !== undefined) {
            const { prefix, counter } = result;
            const value = `${prefix}-${counter + 1}`;
            this.handleFieldChanged('xref_inventory_label', value);
          } else {
            this.context.notifications.add({
              message,
              level: 'error'
            });
          }
        })
        .catch((error) => {
          console.error(error);
        });
    } else {
      this.context.notifications.add({
        message: 'Please select the collection to which sample belongs first',
        level: 'error'
      });
    }
  }

  handleFieldChanged(field, e, unit = null) {
    const {
      sample, handleSampleChanged, onDecoupleChanged, decoupleMolecule
    } = this.props;

    // Check if field is a hierarchical property (should go to sample_details)
    const isHierarchicalProperty = HIERARCHICAL_PROPERTY_OPTIONS.some((opt) => opt.value === field);

    if (field === 'purity' && (e.value < 0 || e.value > 1)) {
      e.value = 1;
      sample[field] = e.value;
      sample.changed = true;
      this.context.notifications.add({
        message: 'Purity value should be >= 0 and <=1',
        level: 'error'
      });
    } else if (/amount/.test(field)) {
      this.handleAmountChanged(e);
    } else if (/molarity/.test(field)) {
      this.handleMolarityChanged(e);
    } else if (/density/.test(field)) {
      this.handleDensityChanged(e);
    } else if (/molecular_mass/.test(field)) {
      this.handleMolecularMassChanged(e);
    } else if (field === 'xref_flash_point') {
      const object = { value: e, unit };
      sample.xref = { ...sample.xref, flash_point: object };
    } else if (/^xref_/.test(field)) {
      sample.xref ||= {};
      const key = field.split('xref_')[1];
      sample.xref[key] = e;
    } else if (isHierarchicalProperty) {
      // Store hierarchical properties as direct attributes (DB columns) AND in sample_details for backward compatibility
      const value = e && (e.value || e.value === 0) ? e.value : e;
      sample[field] = value;
      sample.sample_details = {
        ...(sample.sample_details || {}),
        [field]: value,
      };
    } else if (field === 'state') {
      // State is stored as a DB column (not as hierarchical property)
      sample[field] = e && (e.value || e.value === 0) ? e.value : e;
    } else if (e && (e.value || e.value === 0)) {
      // for numeric inputs (e.g. purity) — mark dirty since Element.checksum
      // strips numeric values and would not otherwise detect the edit.
      sample[field] = e.value;
      sample.changed = true;
    } else {
      sample[field] = e;
    }

    sample.formulaChanged = this.formulaChanged();

    if (field === 'decoupled') {
      if (onDecoupleChanged) {
        onDecoupleChanged(e);
      } else {
        sample[field] = e;
        if (!sample[field]) {
          sample.sum_formula = '';
        } else {
          if (!sample.sum_formula || sample.sum_formula.trim() === '') sample.sum_formula = 'undefined structure';
          if (sample.residues && sample.residues[0] && sample.residues[0].custom_info) {
            delete sample.residues[0].custom_info.surface_type;
          }
        }
        if (!sample[field] && ((sample.molfile || '') === '')) {
          handleSampleChanged(sample);
        } else {
          handleSampleChanged(sample, decoupleMolecule);
        }
      }
    } else { handleSampleChanged(sample); }
  }

  btnCalculateMolecularMass() {
    const { sumFormula } = this.state;

    return (
      <OverlayTrigger
        placement="top"
        overlay={
          <Tooltip id="molMass">calculate the molecular mass</Tooltip>
        }
      >
        <Button
          onClick={() => this.handleMassCalculation(sumFormula)}
          variant="light"
        >
          <i className="fa fa-cog" />
        </Button>
      </OverlayTrigger>
    );
  }

  markUndefinedButton() {
    const resetTooltip = 'click to mark as undefined structure - it will reset the Molecular mass';

    return (
      <OverlayTrigger
        placement="top"
        overlay={
          <Tooltip id="markUndefined">{resetTooltip}</Tooltip>
        }
      >
        <Button
          onClick={this.markSumFormulaUndefined}
          variant="light"
        >
          <i className="fa fa-tag" />
        </Button>
      </OverlayTrigger>
    );
  }

  handleMassCalculation(sumFormula) {
    if (sumFormula === 'undefined structure') {
      this.handleError();
    } else {
      this.calculateMolecularMass(sumFormula);
    }
  }

  handleError() {
    this.clearMolecularMass();
    this.context.notifications.add({
      message: 'Could not calculate the molecular mass for this sum formula',
      level: 'error'
    });
  }

  markSumFormulaUndefined() {
    this.setState({ sumFormula: 'undefined structure' });
    this.handleFieldChanged('sum_formula', 'undefined structure');
    this.clearMolecularMass();
  }

  calculateMolecularMass(sumFormula) {
    MoleculeFetcher.calculateMolecularMassFromSumFormula(sumFormula)
      .then((result) => {
        if (result !== undefined) {
          this.handleFieldChanged('molecular_mass', { value: result });
        } else {
          this.context.notifications.add({
            message: 'Could not calculate the molecular mass for this sum formula',
            level: 'error'
          });
        }
      })
      .catch((error) => {
        console.log(error);

        this.context.notifications.add({
          message: 'An error occurred while calculating the molecular mass',
          level: 'error'
        });
      });
  }

  clearMolecularMass() {
    this.handleFieldChanged('molecular_mass', { value: null });
  }

  textInput(sample, field, label, disabled = false, readOnly = false, placeholder = '') {
    const isHierarchicalProperty = HIERARCHICAL_PROPERTY_OPTIONS.some((opt) => opt.value === field);
    const updateValue = (/^xref_/.test(field) && sample.xref
      ? sample.xref[field.split('xref_')[1]]
      : isHierarchicalProperty
        ? sample[field] || sample.sample_details?.[field]
        : sample[field]) || '';

    return (
      <Form.Group className="w-100">
        <Form.Label>{label}</Form.Label>
        <Form.Control
          id={`txinput_${field}`}
          type="text"
          value={updateValue}
          placeholder={placeholder}
          onChange={(e) => {
            const newValue = e.target.value;
            this.setState({ sumFormula: newValue });
            this.handleFieldChanged(field, newValue);
          }}
          disabled={disabled || !sample.can_update}
          readOnly={disabled || !sample.can_update || readOnly}
        />
      </Form.Group>
    );
  }

  nextInventoryLabel(sample) {
    const overlayMessage = sample.isNew
      ? 'Inventory label will be auto generated on sample create,'
      + ' if sample belongs to a collection with a predefined label'
      : 'click to assign next inventory label';
    return (
      <OverlayTrigger
        placement="top"
        overlay={
          <Tooltip id="FetchNextInventoryLabel">{overlayMessage}</Tooltip>
        }
      >
        <Button
          onClick={this.fetchNextInventoryLabel}
          disabled={sample.isNew}
          variant="light"
        >
          <i className="fa fa-tag" />
        </Button>
      </OverlayTrigger>
    );
  }

  /**
   * Renders the info button for inventory label with tooltip explanation.
   * @returns {JSX.Element} The rendered info button
   */
  inventoryLabelInfoButton() {
    const infoPopover = (
      <Popover id="inventoryLabelInfoPopover">
        <Popover.Header as="h6">How to define a sample inventory label for a collection</Popover.Header>
        <Popover.Body className="text-start">
          <ul className="ps-3 mb-3">
            <li>
              Configure the Inventory Label settings by navigating to
              <strong> the Sample Inventory Label section in the Account &amp; Profile page</strong>
              .
            </li>
            <li>
              Select one or multiple collections to assign a name, prefix, and starting counter.
            </li>
            <li>
              New samples will automatically generate a label with the next available counter number.
            </li>
            <li>
              For existing samples, click the
              <strong> Auto-Generate Inventory Label button </strong>
              next to this field.
            </li>
          </ul>
          <a
            href="https://chemotion.net/docs/eln/ui/first_steps#define-a-sample-inventory-label-and-adjust-the-counter-inventory-label-for-a-collection"
            target="_blank"
            rel="noopener noreferrer"
            className="d-block mt-2"
          >
            Learn more in the documentation
          </a>
        </Popover.Body>
      </Popover>
    );

    return (
      <OverlayTrigger
        trigger={["hover", "focus"]}
        placement="top"
        overlay={infoPopover}
        delay={{ show: 250, hide: 650 }}
        rootClose
      >
        <span
          tabIndex={0}
          role="button"
          aria-label="Information about sample inventory label configuration"
        >
          <i className="ms-1 fa fa-info-circle" />
        </span>
      </OverlayTrigger>
    );
  }

  /**
   * Renders the inventory label input section with the text input and next label button.
   * @param {Object} sample - The sample object
   * @returns {JSX.Element} The rendered inventory label section
   */
  inventoryLabelSection(sample) {
    const updateValue = (sample.xref ? sample.xref.inventory_label : '') || '';

    return (
      <Form.Group className="w-100">
        <Form.Label>
          Inventory label
          {this.inventoryLabelInfoButton()}
        </Form.Label>
        <Form.Control
          id="txinput_xref_inventory_label"
          type="text"
          value={updateValue}
          onChange={(e) => {
            const newValue = e.target.value;
            this.handleFieldChanged('xref_inventory_label', newValue);
          }}
          disabled={!sample.can_update}
          readOnly={!sample.can_update}
        />
      </Form.Group>
    );
  }

  // store the value as typed; bounds are enforced on blur to avoid rewriting in-progress input
  handleNumericChange(field, value) {
    if (value === '') {
      this.handleFieldChanged(field, null);
      return;
    }
    // Preserve intermediate decimals (e.g. "12.") so the user can continue typing
    // without React rewriting the value to "12". Normalized to a number on blur.
    if (value.endsWith('.') && value !== '.') {
      this.handleFieldChanged(field, value);
      return;
    }
    const parsed = Number(value);
    // ignore intermediate/invalid states (e.g. "-") so we never store NaN/Infinity in xref
    if (!Number.isFinite(parsed)) return;
    this.handleFieldChanged(field, parsed);
  }

  // clamp to [min, max] on blur so the user can finish typing before correction
  handleNumericBlur(field, label, value, min, max) {
    if (value === '') return;

    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;

    let next = parsed;
    if (min != null && next < min) next = min;
    if (max != null && next > max) next = max;

    if (next !== parsed) {
      this.context.notifications.add({
        message: max != null
          ? `${label} must be between ${min} and ${max}`
          : `${label} must be at least ${min}`,
        level: 'error',
      });
    }

    // Normalize to a number on blur: stores the clamped value, and also converts
    // any in-progress string left by handleNumericChange (e.g. "12." -> 12).
    // Skip when the typed text is already the canonical number to avoid redundant writes.
    if (next !== parsed || String(next) !== value) {
      this.handleFieldChanged(field, next);
    }
  }

  numericInputWithAddon(sample, field, label, addonText, min = null, max = null) {
    const key = field.split('xref_')[1];
    const updateValue = (sample.xref && sample.xref[key] != null) ? sample.xref[key] : '';

    return (
      <Form.Group>
        <Form.Label>{label}</Form.Label>
        <InputGroup>
          <Form.Control
            type="number"
            step="any"
            min={min != null ? min : undefined}
            max={max != null ? max : undefined}
            value={updateValue}
            onChange={(e) => this.handleNumericChange(field, e.target.value)}
            onBlur={(e) => this.handleNumericBlur(field, label, e.target.value, min, max)}
            disabled={!sample.can_update}
            readOnly={!sample.can_update}
          />
          <InputGroup.Text>{addonText}</InputGroup.Text>
        </InputGroup>
      </Form.Group>
    );
  }

  physicalStateInput(sample) {
    const physicalStateOptions = [
      { label: 'Solid', value: 'solid' },
      { label: 'Liquid', value: 'liquid' },
      { label: 'Gas', value: 'gas' },
    ];

    const currentValue = sample.xref?.physical_state;
    const selectedOption = physicalStateOptions.find((o) => o.value === currentValue) || null;

    return (
      <Form.Group>
        <Form.Label>Physical state</Form.Label>
        <Select
          name="physicalState"
          isClearable
          isDisabled={!sample.can_update}
          options={physicalStateOptions}
          value={selectedOption}
          onChange={(option) => this.handleFieldChanged('xref_physical_state', option ? option.value : null)}
        />
      </Form.Group>
    );
  }

  inputWithUnit(sample, field, label) {
    const value = sample.xref && sample.xref[field.split('xref_')[1]] ? sample.xref[field.split('xref_')[1]].value : '';
    const unit = sample.xref && sample.xref[field.split('xref_')[1]] ? sample.xref[field.split('xref_')[1]].unit : '°C';
    return (
      <NumericInputUnit
        field="flash_point"
        inputDisabled={!sample.can_update}
        onInputChange={
          (newValue, newUnit) => this.handleFieldChanged(field, newValue, newUnit)
        }
        unit={unit}
        numericValue={value}
        label={label}
      />
    );
  }

  attachedAmountInput(sample) {
    if (!sample.contains_residues) return false;

    return this.numInput(
      sample,
      'defined_part_amount',
      'g',
      ['m', 'n'],
      4,
      'Attached',
      'attachedAmountMg',
      true,
      'Weight of the defined part'
    );
  }

  handleMetricsChange(e) {
    this.props.sample.setUnitMetrics(e.metricUnit, e.metricPrefix);
  }

  numInput(
    sample,
    field,
    unit,
    prefixes,
    precision,
    label,
    ref = '',
    disabled = false,
    title = '',
    block = false,
    notApplicable = false,
    showInfoTooltipTotalVol = false,
  ) {
    if (sample.contains_residues && unit === 'l') return false;
    const value = !isNaN(sample[field]) ? sample[field] : null;
    const metricPrefixes = ['m', 'n', 'u'];
    const disableFieldsForGasTypeSample = ['amount_l', 'amount_g', 'amount_mol'];
    const gasSample = sample.isGas() && disableFieldsForGasTypeSample.includes(field);
    const feedstockSample = sample.isFeedstock() && field === 'amount_g';
    const weightPercentageSample = sample.weight_percentage > 0;
    const overlayMessage = weightPercentageSample
      ? 'Amount field is disabled for samples that belong to reactions with weight percentage. '
      + 'To change the amount, please edit the material sample amount field using weight percentage field in the reaction scheme tab and save the reaction.'
      : null;
    let metric;
    if (unit === 'l') {
      metric = prefixes[1] || prefixes[0];
    } else if (unit === 'mol') {
      metric = prefixes[1] || prefixes[0];
    } else {
      metric = prefixes[0];
    }
    if (sample) {
      switch (field) {
        case 'amount_g': {
          const isAmountGValid = sample.metrics && sample.metrics.length > 2;
          const prefixAmountG = isAmountGValid ? sample.metrics[0] : 'm';
          metric = metricPrefixes.indexOf(prefixAmountG) > -1 ? prefixAmountG : 'm';
          break;
        }
        case 'amount_mol': {
          const isAmountMolValid = sample.metrics && sample.metrics.length > 2;
          const prefixAmountMol = isAmountMolValid ? sample.metrics[2] : 'm';
          metric = metricPrefixes.indexOf(prefixAmountMol) > -1 ? prefixAmountMol : 'm';
          break;
        }
        case 'amount_l': {
          const isAmountLValid = sample.metrics && sample.metrics.length > 3;
          const prefixAmountL = isAmountLValid ? sample.metrics[3] : 'm';
          metric = metricPrefixes.indexOf(prefixAmountL) > -1 ? prefixAmountL : 'm';
          break;
        }
        case 'defined_part_amount': {
          metric = 'm';
          break;
        }
        case 'molecular_mass': {
          metric = 'n';
          break;
        }
        case 'defined_part_amount': {
          const isDefinedPartValid = sample.metrics && sample.metrics.length > 2;
          const prefixDefinedPart = isDefinedPartValid ? sample.metrics[0] : 'm';
          metric = metricPrefixes.indexOf(prefixDefinedPart) > -1 ? prefixDefinedPart : 'm';
          break;
        }
        default:
          console.warn(`Unknown field: ${field}`);
          metric = 'm';
          break;
      }
    }

    return (
      <NumeralInputWithUnitsCompo
        value={notApplicable ? 'N/A' : value}
        unit={unit}
        label={label}
        ref={ref}
        metricPrefix={metric}
        metricPrefixes={prefixes}
        precision={precision}
        title={title}
        disabled={disabled || gasSample || feedstockSample}
        block={block}
        variant="light"
        active={Boolean(unit && sample.amount_unit === unit)}
        onChange={(e) => this.handleFieldChanged(field, e)}
        onMetricsChange={(e) => this.handleMetricsChange(e)}
        id={`numInput_${field}`}
        showInfoTooltipTotalVol={showInfoTooltipTotalVol}
        overlayMessage={overlayMessage}
      />
    );
  }

  numInputWithoutTable(
    sample,
    field,
    unit,
    prefixes,
    precision,
    label,
    ref = '',
    disabled = false,
    title = '',
    block = false,
    notApplicable = false
  ) {
    if (sample.contains_residues && unit === 'l') return false;
    const value = !isNaN(sample[field]) ? sample[field] : null;

    let mpx;
    if (unit === 'l') {
      mpx = prefixes[1];
    } else if (unit === 'mol') {
      mpx = prefixes[2];
    } else {
      mpx = prefixes[0];
    }
    return (
      <NumeralInputWithUnitsCompo
        key={field + sample.id.toString()}
        value={notApplicable ? 'N/A' : value}
        unit={unit}
        label={label}
        ref={ref}
        metricPrefix={mpx}
        metricPrefixes={prefixes}
        precision={precision}
        title={title}
        disabled={disabled}
        block={block}
        variant="light"
        active={Boolean(unit && sample.amount_unit === unit)}
        onChange={(e) => this.handleFieldChanged(field, e)}
      />
    );
  }

  /**
   * Renders the total amount (volume) input for the sample if allowed.
   * @param {Object} sample - The sample object
   * @returns {JSX.Element|false} The rendered input or false if not applicable
   */
  totalMixtureVolume(sample) {
    const isDisabled = sample.isMethodDisabled('amount_value') || !sample.can_update;

    const metricPrefixes = ['m', 'u', 'n'];
    const prefix = sample.metrics?.[3] && metricPrefixes.includes(sample.metrics[3])
      ? sample.metrics[3]
      : 'm';

    return (
      <NumeralInputWithUnitsCompo
        value={sample.amount_l}
        unit="l"
        label="Total volume"
        metricPrefix={prefix}
        metricPrefixes={metricPrefixes}
        precision={5}
        title="Total volume"
        variant="light"
        id="numInput_total_mixture_volume_l"
        showInfoTooltipTotalVol
        disabled={isDisabled}
        onChange={(e) => this.handleMixtureAmountLChanged(e, sample)}
      />
    );
  }

  /**
   * Renders the mixture density display.
   * @param {Object} sample - The sample object
   * @returns {JSX.Element} The rendered density display
   */
  totalMixtureDensity(sample) {
    const isDisabled = !sample.can_update;

    if (isDisabled) return null;

    // Pass null/undefined when density is not set, so it displays as "n.d."
    // Only pass the actual value if density is set (including 0)
    const density = (sample.density != null && sample.density !== '') ? sample.density : null;

    return (
      <div>
        <NumeralInputWithUnitsCompo
          value={density}
          unit="g/ml"
          label="Mixture density"
          metricPrefix="n"
          metricPrefixes={['n']}
          precision={3}
          title="Mixture density"
          variant="light"
          id="numInput_total_mixture_density"
          disabled
        />
      </div>
    );
  }

  /**
   * Renders a disabled input showing the required total volume for the sample mixture.
   * @returns {JSX.Element} The rendered required volume input
   */
  totalRequiredAmount() {
    const { sample } = this.props;

    const requiredTotalVolume = sample.calculateRequiredTotalVolume();

    return (
      <NumeralInputWithUnitsCompo
        value={requiredTotalVolume}
        unit="l"
        label="Required volume"
        metricPrefix="m"
        metricPrefixes={['m', 'u', 'n']}
        precision={5}
        title="Required volume"
        disabled
        variant="light"
        id="numInput_amount_l"
        showInfoTooltipRequiredVol
      />
    );
  }

  /**
   * Renders the total mixture mass using NumeralInputWithUnitsCompo, similar to Required volume.
   * @returns {JSX.Element|null}
   */
  totalMixtureMass() {
    const { sample } = this.props;
    const massG = sample.amount_g || sample.total_mixture_mass_g || 0;

    return (
      <div>
        <NumeralInputWithUnitsCompo
          value={massG}
          unit="g"
          label="Total mixture mass"
          metricPrefix="m"
          metricPrefixes={['m', 'n', 'u']}
          precision={6}
          title="Total mixture mass"
          disabled
          variant="light"
          id="numInput_total_mixture_mass_g"
        />
      </div>
    );
  }

  sampleAmount(sample) {
    const belongsToWeightPercentageReaction = sample.weight_percentage > 0;
    const isDisabled = !sample.can_update || belongsToWeightPercentageReaction;
    const volumeBlocked = !sample.has_density && !sample.has_molarity;

    const mmolField = sample.isHierarchicalMaterial() ? (
      <InputGroup size="sm" className="flex-grow-1">
        <Form.Control
          type="text"
          disabled
          value={sample.amount_mol != null ? (sample.amount_mol * 1000).toFixed(3) : '-'}
          readOnly
        />
        <InputGroup.Text>mmol</InputGroup.Text>
      </InputGroup>
    ) : (
      this.numInput(sample, 'amount_mol', 'mol', ['m', 'n'], 4, null, 'amountInput', isDisabled, '')
    );

    return (
      <Form.Group className="flex-grow-1">
        <Form.Label>Amount</Form.Label>
        {sample.isMethodDisabled('amount_value') ? (
          <Form.Control type="text" disabled defaultValue="***" readOnly />
        ) : (
          <div className="d-flex gap-2">
            {this.numInput(sample, 'amount_g', 'g', ['m', 'n', 'u'], 4, null, 'massMgInput', isDisabled, '')}
            {this.numInput(sample, 'amount_l', 'l', ['m', 'u', 'n'], 5, null, 'l', isDisabled, '', volumeBlocked)}
            {mmolField}
          </div>
        )}
      </Form.Group>
    );
  }

  densityMolarityInput(sample) {
    const { densityMolarity } = this.state;
    const isPolymer = (sample.molfile || '').indexOf(' R# ') !== -1;
    const isDisabled = !sample.can_update;
    const polyDisabled = isPolymer || isDisabled;

    return (
      <>
        <ButtonGroup className="mb-2">
          <ButtonGroupToggleButton
            onClick={() => this.setState({ densityMolarity: 'density' })}
            active={densityMolarity === 'density'}
            size="xxsm"
          >
            Density
          </ButtonGroupToggleButton>
          <ButtonGroupToggleButton
            onClick={() => this.setState({ densityMolarity: 'molarity' })}
            active={densityMolarity === 'molarity'}
            size="xxsm"
          >
            Molarity
          </ButtonGroupToggleButton>
        </ButtonGroup>
        {densityMolarity === 'density' ? (
          this.numInputWithoutTable(sample, 'density', 'g/ml', ['n'], 5, '', '', polyDisabled, '', false, isPolymer)
        ) : (
          this.numInputWithoutTable(sample, 'molarity_value', 'M', ['n'], 5, '', '', polyDisabled, '', false, isPolymer)
        )}
      </>
    );
  }

  sampleDescription(sample) {
    return (
      <Form.Group className="my-4">
        <Form.Label>Description</Form.Label>
        <Form.Control
          as="textarea"
          className={sample.isMof() ? undefined : 'sample-description-auto'}
          placeholder={sample.description}
          value={sample.description || ''}
          onChange={(e) => this.handleFieldChanged('description', e.target.value)}
          rows={4}
          disabled={!sample.can_update}
        />
      </Form.Group>
    );
  }

  /**
   * Renders the sample type selection input.
   * Allows the user to select the type of sample (e.g., Mixture, Micromolecule).
   * MOF is only offered when the MOF service is enabled (unless the sample is already MOF).
   * @returns {JSX.Element} The rendered sample type selects input
   */
  sampleTypeInput() {
    const { sample } = this.props;
    const { selectedSampleType, pendingTypeChange } = this.state;
    const { hasMof } = UIStore.getState();
    const options = SampleTypesOptions.filter((option) => (
      option.value !== 'MOF' || hasMof || sample.sample_type === 'MOF'
    ));

    return (
      <Form.Group ref={this.sampleTypeRef}>
        <Form.Label>Sample type</Form.Label>
        <Select
          name="sampleType"
          isClearable={false}
          isDisabled={!sample.can_update}
          value={selectedSampleType}
          onChange={(value) => this.handleSampleTypeChanged(value)}
          options={options}
        />
        <Overlay
          target={() => this.sampleTypeRef.current}
          show={!!(pendingTypeChange?.sample === sample && sample.can_update)}
          placement="bottom-start"
          rootClose
          onHide={this.cancelSampleTypeChange}
        >
          <Tooltip placement="bottom" className="in" id="sample-type-change-confirm-tooltip">
            Changing to <strong>{pendingTypeChange?.sampleType.label || pendingTypeChange?.sampleType.value}</strong>
            {sample.isMof()
              ? ' will remove the CIF, MOF configuration, and current structure.'
              : ' will clear the current structure and any mixture components.'}
            <br />
            <ButtonToolbar className="justify-content-center mt-1">
              <Button variant="danger" size="xxsm" onClick={this.confirmSampleTypeChange}>
                Confirm
              </Button>
              <Button variant="warning" size="xxsm" onClick={this.cancelSampleTypeChange}>
                Discard
              </Button>
            </ButtonToolbar>
          </Tooltip>
        </Overlay>
      </Form.Group>
    );
  }

  /**
   * Renders the list of mixture components for the sample.
   * Passes state flags for component label and purity to the child component.
   * @param {Object} sample - The sample object
   * @returns {JSX.Element} The rendered mixture components list
   */
  mixtureComponentsList(sample) {
    const { enableComponentLabel, enableComponentPurity } = this.state;
    const { setComponentDeletionLoading, setMoleculeLoading } = this.props;

    return (
      <Row className="mb-4">
        <Col>
          <SampleDetailsComponents
            sample={sample}
            onChange={this.handleMixtureComponentChanged}
            enableComponentLabel={enableComponentLabel}
            enableComponentPurity={enableComponentPurity}
            setComponentDeletionLoading={setComponentDeletionLoading}
            setMoleculeLoading={setMoleculeLoading}
          />
        </Col>
      </Row>
    );
  }

  // Download link for the saved CIF the current MOF result was generated from.
  mofCifDownload(sample) {
    const cif = savedMofCif(sample, sample.sample_details?.mof?.filename);
    if (!cif) return null;

    return (
      <Button
        variant="link"
        className="p-0 text-start text-break"
        onClick={() => Utils.downloadFile({ contents: `/api/v1/attachments/${cif.id}`, name: cif.filename })}
      >
        <i className="fa fa-download me-1" aria-hidden="true" />
        {cif.filename}
      </Button>
    );
  }

  dimensionFieldGroup(sample) {
    return (
      <Row>
        <Col>{this.textInput(sample, 'height', 'Height')}</Col>
        <Col>{this.textInput(sample, 'width', 'Width')}</Col>
        <Col>{this.textInput(sample, 'length', 'Length')}</Col>
      </Row>
    );
  }

  handleComponentFieldChanged(index, field, value) {
    const { sample } = this.props;

    this.setState(
      (prevState) => {
        const updated = [...prevState.components];
        updated[index] = { ...updated[index], [field]: value };
        return { components: updated };
      },
      () => {
        sample.components = this.state.components.map((comp) => new Component(comp));
        this.props.handleSampleChanged(sample);
      }
    );
  }

  hierarchicalMaterialTable() {
    const { components } = this.state;
    return (
      <HierarchicalCompositionTable
        components={components}
        onFieldChange={this.handleComponentFieldChanged}
      />
    );
  }

  render() {
    const { sample = {}, customizableField, handleSampleChanged } = this.props;
    const isPolymer = (sample.molfile || '').indexOf(' R# ') !== -1;
    const isDisabled = !sample.can_update;
    const isHierarchicalMaterial = sample.isHierarchicalMaterial();
    const polyDisabled = isPolymer || isDisabled;
    const { selectedSampleType } = this.state;
    const isMixture = selectedSampleType?.value === 'Mixture';
    const isMof = selectedSampleType?.value === 'MOF';
    const isMicromolecule = Sample.typeHasMoleculeStructure(selectedSampleType?.value);

    return (
      <Form>
        <Row className="align-items-end mb-4">
          {this.sampleTypeInput()}
        </Row>
        {
          isMicromolecule && selectedSampleType?.value !== SAMPLE_TYPE_HIERARCHICAL_MATERIAL ? (
            <>
              <Row className="align-items-end mb-4">
                <Col>{this.moleculeInput()}</Col>
              </Row>
              <Row className="align-items-end mb-4">
                <Col>{this.textInput(sample, 'name', 'Sample name')}</Col>
                <Col>{this.stereoAbsInput()}</Col>
                <Col>{this.stereoRelInput()}</Col>
                <Col xs={2}>{this.decoupledCheckbox(sample)}</Col>
              </Row>

              <Row className="align-items-end mb-4">
                <Col>{this.textInput(sample, 'short_label', 'Short label', true)}</Col>
                <Col>{this.textInput(sample, 'external_label', 'External label')}</Col>
                <Col className="d-flex align-items-end">
                  {this.inventoryLabelSection(sample)}
                  {this.nextInventoryLabel(sample)}
                </Col>
                <Col>{this.textInput(sample, 'location', 'Location')}</Col>
                <Col xs={2}>{this.drySolventCheckbox(sample)}</Col>
              </Row>

              {sample.decoupled && (
                <Row className="mb-4">
                  <Col>
                    {this.numInput(sample, 'molecular_mass', 'g/mol', ['m', 'n'], 5, 'Molecular mass', '', isDisabled)}
                  </Col>
                  <Col className="d-flex align-items-end">
                    {this.textInput(sample, 'sum_formula', 'Sum formula')}
                    {this.btnCalculateMolecularMass()}
                    {this.markUndefinedButton()}
                  </Col>
                </Row>
              )}

              <Row className="align-items-center g-2 mb-4">
                <Col xs={6} className="d-flex align-items-end gap-2">
                  {this.infoButton()}
                  {this.sampleAmount(sample)}
                </Col>
                {sample.contains_residues && (
                  <Col>{this.attachedAmountInput(sample)}</Col>
                )}
                <Col>
                  {this.densityMolarityInput(sample)}
                </Col>
                <Col className="gap-2">
                  {
                    this.numInputWithoutTable(sample, 'purity', 'n', ['n'], 5, 'Purity/Concentration', '', isDisabled)
                  }
                </Col>
              </Row>

              <Row className="mb-4">
                <Col>{this.textInput(sample, 'xref_form', 'Form')}</Col>
                <Col>{this.textInput(sample, 'color', 'Color')}</Col>
                <Col>{this.textInput(sample, 'xref_solubility', 'Soluble in')}</Col>
              </Row>
              <Row className="mb-4">
                <Col>{this.numericInputWithAddon(sample, 'xref_moisture', 'Moisture', '%', 0, 100)}</Col>
                <Col>{this.numericInputWithAddon(sample, 'xref_particle_size', 'Particle size', 'µm', 0)}</Col>
                <Col>{this.physicalStateInput(sample)}</Col>
              </Row>
              <Row className="align-items-start mb-4">
                <Col>
                  <TextRangeWithAddon
                    field="melting_point"
                    label="Melting point"
                    addon="°C"
                    value={sample.melting_point_display}
                    disabled={polyDisabled}
                    onChange={this.handleRangeChanged}
                    tipOnText='Examples: "65", "65-68", "65 68", ">300", "<200"'
                    alternativeActive={!!(sample.xref && sample.xref.melting_point_decomposed)}
                    alternativeLabel="Decomposed"
                    alternativeToggleLabel="Decomposed"
                    alternativeToggleTooltip="Substance decomposes before melting; no temperature can be measured"
                    onAlternativeToggle={this.handleMeltingPointDecomposedChanged}
                  />
                </Col>

                <Col>
                  <TextRangeWithAddon
                    field="boiling_point"
                    label="Boiling point"
                    addon="°C"
                    value={sample.boiling_point_display}
                    disabled={polyDisabled}
                    onChange={this.handleRangeChanged}
                    tipOnText='Examples: "65", "65-68", "65 68", ">300", "<200"'
                  />
                </Col>
                <Col>{this.inputWithUnit(sample, 'xref_flash_point', 'Flash point')}</Col>
                <Col>{this.textInput(sample, 'xref_refractive_index', 'Refractive index')}</Col>
              </Row>
            </>
          ) : (
            this.simplifiedIdentityFields(sample)
          )
        }

        {selectedSampleType?.value === SAMPLE_TYPE_HIERARCHICAL_MATERIAL && (
          <HierarchicalMaterialSection
            sample={sample}
            onSampleChanged={handleSampleChanged}
            moleculeInput={this.moleculeInput()}
            infoButton={this.infoButton()}
            sampleAmount={this.sampleAmount(sample)}
            compositionTable={this.hierarchicalMaterialTable()}
          />
        )}

        {isMixture && (
          <>
            <br />
            <h5>Mixture components:</h5>
            <Row className="mb-4 g-2">
              <Col xs={12} sm={6} lg={3}>
                {this.totalMixtureMass()}
              </Col>
              <Col xs={12} sm={6} lg={3}>
                {this.totalMixtureDensity(sample)}
              </Col>
              <Col xs={12} sm={6} lg={3}>
                {this.totalRequiredAmount()}
              </Col>
              <Col xs={12} sm={6} lg={3}>
                {this.totalMixtureVolume(sample)}
              </Col>
            </Row>

            {this.mixtureComponentsList(sample)}

            <Row className="mb-4">
              <Col>
                <div className="d-flex justify-content-center align-items-center gap-3">
                  {this.renderCheckbox('enableComponentPurity', 'Enable purity', 'enable-component-purity')}
                </div>
              </Col>
            </Row>
          </>
        )}

        {isMof && (
          <Row className="mb-4">
            <Col>
              <div className="mb-4">
                <MofGenerator
                  key={sample.id}
                  onResult={this.handleMofResult}
                  onDetailsChange={(patch) => this.handleMofDetailsChanged({
                    ...(sample.sample_details?.mof || {}), ...patch,
                  })}
                  initialResult={sample.sample_details?.mof}
                  initialFile={pendingMofCif(sample, sample.sample_details?.mof?.filename)?.file}
                  disabled={!sample.can_update}
                  storedCif={this.mofCifDownload(sample)}
                />
                {this.state.mofMoleculeError?.sample === sample
                  && this.state.mofMoleculeError.analysisRequest === this.mofAnalysisRequest && (
                  <Alert variant="danger" className="mt-3 mb-0">
                    <p className="mb-2">{this.state.mofMoleculeError.message}</p>
                    {sample.can_update && (
                      <Button variant="outline-danger" size="sm" onClick={this.retryMofMolecule}>
                        Retry molecule lookup
                      </Button>
                    )}
                  </Alert>
                )}
              </div>
              <MofDetails
                mof={sample.sample_details?.mof}
                onChange={this.handleMofDetailsChanged}
                disabled={!sample.can_update}
              />
            </Col>
          </Row>
        )}

        {!isMof && !isHierarchicalMaterial && (
          <Row>
            <SampleDetailsSolvents
              sample={sample}
              onChange={handleSampleChanged}
              isDisabled={!sample.can_update}
            />
          </Row>
        )}

        {this.sampleDescription(sample)}
        {customizableField()}
      </Form>
    );
  }
}

SampleForm.propTypes = {
  sample: PropTypes.object.isRequired,
  handleSampleChanged: PropTypes.func.isRequired,
  showStructureEditor: PropTypes.func.isRequired,
  customizableField: PropTypes.func.isRequired,
  decoupleMolecule: PropTypes.func.isRequired,
  onDecoupleChanged: PropTypes.func,
  setComponentDeletionLoading: PropTypes.func,
  setMoleculeLoading: PropTypes.func,
};

SampleForm.defaultProps = {
  onDecoupleChanged: null,
  setComponentDeletionLoading: () => {},
  setMoleculeLoading: () => {},
};
