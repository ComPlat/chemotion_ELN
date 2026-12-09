import React, { useState } from 'react';
import PropTypes from 'prop-types';
import {
  Form, Button, ButtonGroup, Badge, DropdownButton, Dropdown
} from 'react-bootstrap';
import cloneDeep from 'lodash/cloneDeep';
import Reaction from 'src/models/Reaction';
import UIActions from 'src/stores/alt/actions/UIActions';
import AppModal from 'src/components/common/AppModal';
import {
  getVariationsRowName,
  REACTION_VARIATIONS_TAB_KEY,
} from 'src/apps/mydb/elements/details/reactions/variationsTab/ReactionVariationsUtils';
import AttachmentFetcher from 'src/fetchers/AttachmentFetcher';
import { analysisAccordionIndex }
  from 'src/apps/mydb/elements/details/reactions/variationsTab/ReactionVariationsSummaryUtils';
import { rootStore } from 'src/stores/mobx/RootStore';

function getReactionAnalyses(reaction) {
  const analyses = reaction.analysisContainers?.() ?? [];
  return cloneDeep(analyses).filter((analysis) => !analysis.is_new);
}

const SINGLE_HEADER = {
  products: 'Product',
  startingMaterials: 'Starting material',
  solvents: 'Solvent',
  reactants: 'Reactant'
};

function updateAnalyses(variations, allReactionAnalyses) {
  const analysesIDs = allReactionAnalyses.filter((analysis) => !analysis.is_deleted).map((child) => child.id);
  return cloneDeep(variations).map((row) => {
    const analyses = row.metadata.analyses || [];

    return {
      ...row,
      metadata: {
        ...row.metadata,
        analyses: analyses.filter((id) => analysesIDs.includes(id)),
      },
    };
  });
}

/*
Turn the `samples` of a `reaction_variation.json` into autofill proposals.
Each entry is `[sampleIdentifier, value, unit]`. The converter writes `null` for an identifier
it could not resolve from the file; such an entry names no material, and matching it against
material labels would pick any material whose label is empty, so it is skipped.
*/
function collectAutofillSamples(samples, findMaterial, variationRow) {
  return samples.flatMap((sample) => {
    const [sampleIdentifier, value, unit] = Array.isArray(sample) ? sample : [];
    if (sampleIdentifier == null || sampleIdentifier === '') return [];
    const foundMat = findMaterial({ sampleIdentifier });
    return foundMat ? [{ foundMat, sampleIdentifier, value, unit, variationRow }] : [];
  });
}

function getAnalysesOverlay({ data: row, context }) {
  const { analyses: analysesIDs = [] } = row.metadata;
  const { allReactionAnalyses } = context;

  return allReactionAnalyses.filter((analysis) => analysesIDs.includes(analysis.id));
}

const AnalysisOverlay = ({ value: analyses }) => {
  if (analyses.length === 0) {
    return ''; // Don't return null, it breaks AG's logic to determine if component is rendered.
  }
  return (
    <div className="tooltip show">
      <div className="tooltip-inner text-start">
        Linked analyses:
        <ul className="ps-3">
          {analyses.map((analysis) => (
            <li key={analysis.id}>{analysis.name}</li>
          ))}
        </ul>
      </div>
    </div>
  );
};

AnalysisOverlay.propTypes = {
  value: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.number.isRequired,
    name: PropTypes.string.isRequired,
  })).isRequired,
};

const AnalysisVariationLink = ({ reaction, analysisID }) => {
  const { variations } = cloneDeep(reaction);
  const linkedVariations = variations.filter(
    (row) => row.metadata.analyses && row.metadata.analyses.includes(analysisID)
  ) ?? [];

  const count = linkedVariations.length;

  if (count === 0) {
    return null;
  }
  return (
    <Badge
      bg="info"
      onClick={() => UIActions.selectTab({ type: 'reaction', tabKey: REACTION_VARIATIONS_TAB_KEY })}
    >
      {`Linked to ${count} variation${count > 1 ? 's' : ''}`}
      {' '}
      <i className="fa fa-external-link" />
    </Badge>
  );
};

AnalysisVariationLink.propTypes = {
  reaction: PropTypes.instanceOf(Reaction).isRequired,
  analysisID: PropTypes.string.isRequired,
};

const AnalysesCellRenderer = ({ value: analysesIDs }) => (
  <div>{`${analysesIDs.length} link(s)`}</div>
);

AnalysesCellRenderer.propTypes = {
  value: PropTypes.arrayOf(PropTypes.number).isRequired,
};

const AnalysesCellEditor = ({
  data: row,
  value: analysesIDs,
  onValueChange,
  stopEditing,
  context
}) => {
  const [selectedAnalysisIDs, setSelectedAnalysisIDs] = useState(analysesIDs);
  const {
    reactionShortLabel,
    allReactionAnalyses,
    requestAutofillConfirmation,
    findAutofillVariationSampleFromAnalysis
  } = context;
  const availableReactionAnalyses = allReactionAnalyses.filter((analysis) => !analysis.is_deleted);

  const onAnalysisSelectionReady = () => {
    onValueChange(selectedAnalysisIDs);
    stopEditing();
  };

  const onChange = (analysisID) => {
    if (selectedAnalysisIDs.includes(analysisID)) {
      setSelectedAnalysisIDs(selectedAnalysisIDs.filter((id) => id !== analysisID));
    } else {
      setSelectedAnalysisIDs([...selectedAnalysisIDs, analysisID]);
    }
  };

  const navigateToAnalysis = (analysisID) => {
    UIActions.selectActiveAnalysis({
      type: 'reaction',
      analysisIndex: analysisAccordionIndex(allReactionAnalyses, analysisID)
    });
    UIActions.selectActiveAnalysisTab(4.1);
    UIActions.selectTab({ type: 'reaction', tabKey: 'analyses' });
    stopEditing();
  };

  const notifyAutofillFailure = (message) => rootStore.notificationsStore.add({
    title: 'Populate samples from data file',
    message,
    level: 'error',
    position: 'tc',
  });

  const handleAutofill = async (dataset) => {
    const attVariation = dataset.attachments.find((att) => att.filename === 'reaction_variation.json');
    let samples;
    try {
      const res = await AttachmentFetcher.loadAttachmentContent(attVariation);
      const resText = await res.json();
      const jsonRes = typeof resText === 'string' ? JSON.parse(resText) : resText;
      samples = jsonRes?.samples;
    } catch {
      samples = undefined;
    }
    /*
    `reaction_variation.json` is user-supplied file content, so nothing about its shape is
    guaranteed. Bail out with a notification rather than throwing out of this click handler,
    which would leave the editor open with no indication that anything went wrong.
    */
    if (!Array.isArray(samples)) {
      notifyAutofillFailure(`Could not read the sample list from ${dataset.name}.`);
      return;
    }

    const autofilledSamples = collectAutofillSamples(samples, findAutofillVariationSampleFromAnalysis, row);

    /*
    Hand the confirmation to <ReactionVariations>, which renders it outside <AgGridReact>.
    Confirming bumps gridVersion, which re-keys and therefore re-mounts the grid; a modal
    rendered by this cell editor is part of that subtree and would be torn down along with
    it, before the user ever sees the result. Commit the analysis selection on the way out,
    otherwise the link the user ticked to enable this button is dropped when editing stops.
    */
    onValueChange(selectedAnalysisIDs);
    stopEditing();
    requestAutofillConfirmation({ variationRow: row, samples: autofilledSamples });
  };

  const analysesSelection = (
    <div className="overflow-y-auto pb-5">
      {availableReactionAnalyses.length === 0 ? (
        <div className="text-body-secondary">
          This reaction has no analyses. Add an analysis in the reaction&apos;s Analyses tab first.
        </div>
      ) : (
        <Form.Group>
          {availableReactionAnalyses.map((analysis) => {
            const isSelected = selectedAnalysisIDs.includes(analysis.id);
            const autofillDatasets = (analysis.children ?? [])
              .filter((ch) => ch.container_type === 'dataset')
              .filter((ch) => (ch.attachments ?? []).some((att) => att.filename === 'reaction_variation.json'));

            return (
              <div key={analysis.id} className="d-flex align-items-center">
                <Form.Check
                  type="checkbox"
                  onChange={() => onChange(analysis.id)}
                  label={analysis.name}
                  checked={isSelected}
                  className="me-2"
                />
                <ButtonGroup>
                  <Button size="sm" variant="light" onClick={() => navigateToAnalysis(analysis.id)}>
                    <i className="fa fa-external-link" />
                  </Button>
                  {autofillDatasets.length === 1 && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={!isSelected}
                      variant="info"
                      onClick={() => handleAutofill(autofillDatasets[0])}
                    >
                      Populate samples from data file
                      <i className="fa fa-share" />
                    </Button>
                  )}
                  {autofillDatasets.length > 1 && (
                    <DropdownButton size="sm" disabled={!isSelected} title="Populate samples from data file">
                      {autofillDatasets.map((ds) => (
                        <Dropdown.Item key={ds.id ?? ds.name} onClick={() => handleAutofill(ds)}>
                          Dataset:
                          {' '}
                          {ds.name}
                          <i className="fa fa-share" />
                        </Dropdown.Item>
                      ))}
                    </DropdownButton>
                  )}
                </ButtonGroup>
              </div>
            );
          })}
        </Form.Group>
      )}
    </div>);

  return (
    <AppModal
      size="lg"
      show
      onHide={() => stopEditing()}
      title={`Link analyses to ${getVariationsRowName(reactionShortLabel, row.id)}`}
      primaryActionLabel="Save"
      onPrimaryAction={onAnalysisSelectionReady}
      primaryActionDisabled={availableReactionAnalyses.length === 0}
    >
      {analysesSelection}
    </AppModal>
  );
};

AnalysesCellEditor.propTypes = {
  data: PropTypes.shape({
    id: PropTypes.number.isRequired,
  }).isRequired,
  value: PropTypes.arrayOf(PropTypes.number).isRequired,
  onValueChange: PropTypes.func.isRequired,
  stopEditing: PropTypes.func.isRequired,
  context: PropTypes.shape({
    reactionShortLabel: PropTypes.string.isRequired,
    allReactionAnalyses: PropTypes.arrayOf(PropTypes.shape({
      id: PropTypes.number.isRequired,
      is_deleted: PropTypes.bool,
      name: PropTypes.string,
    })).isRequired,
    requestAutofillConfirmation: PropTypes.func.isRequired,
    findAutofillVariationSampleFromAnalysis: PropTypes.func.isRequired
  }).isRequired,
};

/*
Confirmation step for "Populate samples from data file". Deliberately rendered by
<ReactionVariations> as a sibling of <AgGridReact> rather than by <AnalysesCellEditor>:
applying the values re-keys and re-mounts the grid, which destroys everything the grid
renders — a cell editor and its modal included.
*/
const AutofillVariationSamplesModal = ({ autofill, onConfirm, onCancel }) => {
  if (!autofill) { return null; }

  const { samples } = autofill;

  if (samples.length === 0) {
    return (<AppModal
      show
      onHide={onCancel}
      title="Populate samples from data file"
    >
      <p>None of the materials identified in the analysis were found in this reaction.</p>
    </AppModal>);
  }

  return (
    <AppModal
      show
      onHide={onCancel}
      title="Populate samples from data file"
      primaryActionLabel="Confirm"
      onPrimaryAction={onConfirm}
    >
      <p>
        Provided that the specified units are
        valid for the materials found in this reaction,
        we will attempt to assign the following values.
      </p>
      <p>Please confirm:</p>
      <ul>
        {samples.map(({
          sampleIdentifier, value, unit, foundMat: { matType }
        }) => (
          <li key={`${matType}-${sampleIdentifier}-${unit}-${value}`}>
            {'Set '}
            <b>{`${SINGLE_HEADER[matType] ?? matType}: ${sampleIdentifier}`}</b>
            {` to ${value} ${unit}`}
          </li>
        ))}
      </ul>
    </AppModal>
  );
};

AutofillVariationSamplesModal.propTypes = {
  // `null` while no autofill is pending, which is what keeps the modal closed.
  autofill: PropTypes.shape({
    samples: PropTypes.arrayOf(PropTypes.shape({
      sampleIdentifier: PropTypes.string.isRequired,
      value: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
      unit: PropTypes.string,
      foundMat: PropTypes.shape({ matType: PropTypes.string.isRequired }).isRequired,
    })).isRequired,
  }),
  onConfirm: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
};

AutofillVariationSamplesModal.defaultProps = {
  autofill: null,
};

export {
  AnalysesCellRenderer,
  AnalysesCellEditor,
  AutofillVariationSamplesModal,
  AnalysisVariationLink,
  AnalysisOverlay,
  getAnalysesOverlay,
  collectAutofillSamples,
  updateAnalyses,
  getReactionAnalyses
};
