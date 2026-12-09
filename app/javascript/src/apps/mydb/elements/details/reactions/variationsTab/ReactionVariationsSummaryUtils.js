// Pure helpers for the reaction-variations statistics summary.
//
// Kept free of React/model imports so they can be unit-tested in isolation
// (importing the summary component would pull in the Reaction model and its
// heavy dependency chain). See ReactionVariationsSummary.js for the rendering.

import ArrayUtils from 'src/utilities/ArrayUtils';

export const STATISTICAL_ANALYSIS_NAME = 'Statistical Analysis';
export const SUMMARY_FILENAME = 'variations_summary.json';

// Walk a reaction container tree and group the OpenStats results by analysis:
// one entry per "Statistical Analysis" analysis, with its dataset attachments
// split into the summary json and the .png plots. Groups with neither are dropped.
export function collectSummaryGroups(container) {
  if (!container) {
    return [];
  }
  const analysesContainers = (container.children ?? [])
    .filter((child) => child.container_type === 'analyses');
  const analyses = analysesContainers
    .flatMap((analysesContainer) => analysesContainer.children ?? [])
    .filter((child) => child.container_type === 'analysis' && child.name === STATISTICAL_ANALYSIS_NAME);
  return analyses
    .map((analysis) => {
      const allAttachments = (analysis.children ?? [])
        .filter((child) => child.container_type === 'dataset')
        .flatMap((dataset) => dataset.attachments ?? []);
      const attachments = allAttachments.filter((attachment) => attachment.filename === SUMMARY_FILENAME);
      const plots = allAttachments.filter((attachment) => attachment.filename.endsWith('.png'));
      return {
        analysisId: analysis.id, analysisName: analysis.name, attachments, plots,
      };
    })
    .filter((group) => group.attachments.length > 0 || group.plots.length > 0);
}

const statisticalAnalyses = (container) => (container?.children ?? [])
  .filter((child) => child.container_type === 'analyses')
  .flatMap((analysesContainer) => analysesContainer.children ?? [])
  .filter((child) => child.container_type === 'analysis' && child.name === STATISTICAL_ANALYSIS_NAME);

// The "Statistical Analysis" analyses of a freshly fetched container that the
// reaction's own container does not hold yet.
export function findNewStatisticalAnalyses(container, fetchedContainer) {
  const knownIds = new Set(statisticalAnalyses(container).map((analysis) => analysis.id));
  return statisticalAnalyses(fetchedContainer).filter((analysis) => !knownIds.has(analysis.id));
}

const isAnalysesNode = (child) => child.container_type === 'analyses';

// Hang the "Statistical Analysis" analyses that the server holds but `container` does not
// into `container`'s analyses node, and return them. A reaction loaded without a saved
// analyses node (none at all, or the unsaved one Element#analysesContainers builds) adopts
// the server's node, which the upload created, so the next save does not add a second one;
// analyses added locally in the meantime move along with it.
export function mergeFetchedStatisticalAnalyses(container, fetchedContainer) {
  // Checked against every local analysis, not only those still named "Statistical Analysis":
  // a result renamed but not yet saved is still in the reaction.
  const localIds = new Set((container?.children ?? [])
    .filter(isAnalysesNode)
    .flatMap((analysesNode) => analysesNode.children ?? [])
    .map((analysis) => analysis.id));
  const added = findNewStatisticalAnalyses(container, fetchedContainer)
    .filter((analysis) => !localIds.has(analysis.id));
  const fetchedAnalyses = (fetchedContainer?.children ?? []).find(isAnalysesNode);
  if (!container || added.length === 0 || !fetchedAnalyses) {
    return [];
  }
  if (!container.children) {
    container.children = [];
  }
  const index = container.children.findIndex(isAnalysesNode);
  const local = container.children[index];
  if (local && local.is_new !== true) {
    if (!local.children) {
      local.children = [];
    }
    local.children.push(...added);
    return added;
  }
  const adopted = { ...fetchedAnalyses, children: [...(fetchedAnalyses.children ?? []), ...(local?.children ?? [])] };
  if (local) {
    container.children[index] = adopted;
  } else {
    container.children.push(adopted);
  }
  return added;
}

// Order-preserving union of all keys across the given rows.
export function getColumns(items) {
  const columns = [];
  items.forEach((row) => Object.keys(row).forEach((key) => {
    if (!columns.includes(key)) {
      columns.push(key);
    }
  }));
  return columns;
}

// Render a cell value, showing a dash for blank values.
export function formatCell(value) {
  if (value === null || value === undefined || value === '') {
    return '-';
  }
  return String(value);
}

// The position of an analysis in the reaction's Analyses tab, which lists the analyses
// sorted by their extended_metadata index (see ReactionDetailsContainers), not in container
// order: an analysis stored by the server has no index yet. -1 if it is not there.
export function analysisAccordionIndex(analyses, analysisId) {
  return ArrayUtils.sortArrByIndex(analyses ?? []).findIndex((analysis) => analysis.id === analysisId);
}
