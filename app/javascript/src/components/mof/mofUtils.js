// Helpers for the (SUR)MOF configuration: turning a CIF-analysis result into the
// structured sample_details.mof shape. Preserve the converter's full identifiers;
// derive a new MOFid only when the user changes its structural inputs.

import MoleculesFetcher from 'src/fetchers/MoleculesFetcher';
import Container from 'src/models/Container';
import Attachment from 'src/models/Attachment';

// The uploaded CIF is kept for reference in its own container under the
// sample's root, next to (not inside) the analyses, so it does not appear in the
// Analyses tab but is saved and exported with the sample's containers.
export const MOF_CIF_CONTAINER_TYPE = 'mof_cif';
export const MOF_CIF_CONTAINER_NAME = 'MOF structure (CIF)';

/**
 * Resolve a fragment's building-block SMILES into display identifiers using the
 * app's molecule service (the same call mixtures use to resolve components).
 * @param {string} smiles
 * @returns {Promise<Object>} fields to merge onto the fragment, or {} on failure
 */
export const resolveFragmentIdentifiers = async (smiles) => {
  const smi = `${smiles ?? ''}`.trim();
  if (!smi) return {};
  try {
    const molecule = await MoleculesFetcher.fetchBySmi(smi, null, null, 'ketcher');
    if (!molecule || !molecule.id) return {};
    return {
      molecule_id: molecule.id,
      iupac: molecule.iupac_name || '',
      sum_formula: molecule.sum_formular || molecule.sum_formula || '',
      inchikey: molecule.inchikey || '',
      inchistring: molecule.inchistring || '',
      cano_smiles: molecule.cano_smiles || '',
      // no molfile: it is unused here and sample_details ships with every list row
      svg_file: molecule.molecule_svg_file || '',
    };
  } catch (e) {
    return {};
  }
};

/**
 * Resolve every fragment that has a SMILES, returning a new fragments array with
 * IUPAC / InChI / canonical SMILES / molfile / SVG populated. Fragments without
 * a SMILES (or that fail to resolve) are left unchanged.
 * @param {Array<Object>} fragments
 * @returns {Promise<Array<Object>>}
 */
export const resolveFragments = async (fragments = []) => Promise.all(
  fragments.map(async (frag) => {
    if (!frag || !`${frag.smiles ?? ''}`.trim()) return frag;
    const patch = await resolveFragmentIdentifiers(frag.smiles);
    return { ...frag, ...patch };
  }),
);

/**
 * Assemble the MOFid string from the structured mof fields.
 * @param {Object} mof - sample_details.mof
 * @returns {string} the MOFid, or '' when there is nothing to assemble
 */
export const buildMofid = (mof = {}) => {
  const smiles = (mof.fragments || [])
    .map((frag) => `${frag.smiles ?? ''}`.trim())
    .filter(Boolean)
    .join('.');
  const suffix = [mof.format_id, mof.topology, mof.cat]
    .map((part) => `${part ?? ''}`.trim())
    .filter(Boolean)
    .join('.');
  return [smiles, suffix].filter(Boolean).join(' ');
};

// Metadata edits preserve both identifiers. Topology edits update the MOFkey's
// topology token; catenation is only in MOFid. Other structural edits invalidate the key.
export const patchMofDetails = (mof = {}, patch = {}) => {
  const next = { ...mof, ...patch };
  const identifier = buildMofid(next);
  if (identifier !== buildMofid(mof)) {
    const originalId = mof.mofid || '';
    const nameIndex = originalId.indexOf(';');
    next.mofid = identifier + (nameIndex === -1 ? '' : originalId.slice(nameIndex));
    next.mofkey = '';
    const onlyTopologyOrCat = identifier === buildMofid({ ...mof, topology: next.topology, cat: next.cat });
    const topology = `${next.topology ?? ''}`.trim();
    const keyParts = `${mof.mofkey || ''}`.split('.');
    const formatIndex = keyParts.findIndex((part) => /^MOFkey-v\d+$/i.test(part));
    if (onlyTopologyOrCat && next.topology === mof.topology) {
      next.mofkey = mof.mofkey || '';
    } else if (onlyTopologyOrCat && /^[a-z0-9_-]+$/i.test(topology) && formatIndex > 0 && keyParts[formatIndex + 1]) {
      keyParts[formatIndex + 1] = topology;
      next.mofkey = keyParts.join('.');
    }
  }
  return next;
};

// The MOF service may return string or array values (e.g. smiles_nodes can be a
// list of building blocks). Coerce to a single string for regex/splitting.
const asText = (value) => (Array.isArray(value) ? value.join(' ') : `${value ?? ''}`);

// Normalize a SMILES value (string with '.'-separated blocks, or an array of
// blocks) into a flat list of individual building-block SMILES.
const toSmilesList = (value) => (Array.isArray(value) ? value : [value])
  .flatMap((item) => `${item ?? ''}`.split('.'))
  .map((smiles) => smiles.trim())
  .filter(Boolean);

const matchToken = (text, regex, fallback) => {
  const found = asText(text).match(regex);
  return found ? found[0] : fallback;
};

const normalizeCatenation = (result) => {
  if (result.cat !== undefined && result.cat !== null && `${result.cat}` !== '') {
    return /^\d+$/.test(`${result.cat}`) ? `cat${result.cat}` : `${result.cat}`;
  }
  return matchToken(result.mofid, /cat\d+/, '');
};

const fragmentsFromResult = (result) => {
  const rows = [];
  // ratios is aligned index-for-index with toSmilesList(smiles) (the converter
  // splits smiles_nodes / smiles_linkers the same way). Unknown ratios stay null.
  const push = (smiles, typeFunction, ratios) => {
    toSmilesList(smiles).forEach((s, i) => rows.push({
      type_function: typeFunction,
      iupac: '',
      smiles: s,
      ratio: Array.isArray(ratios) && ratios[i] != null ? ratios[i] : null,
      comment: '',
    }));
  };
  if (result.smiles_nodes || result.smiles_linkers) {
    push(result.smiles_nodes, 'node', result.node_ratios);
    push(result.smiles_linkers, 'linker', result.linker_ratios);
  } else {
    push(result.smiles, '');
  }
  return rows;
};

/**
 * Split a MOFkey on '.', anchored on its "MOFkey-vN" token. For
 *   "Cu.QMKYBPDZANOJGF.MOFkey-v1.tbo.NO_REF"
 * returns { formatKey: 'MOFkey-v1', topology: 'tbo', reference: 'NO_REF' }.
 * @param {string} mofkey
 * @returns {{ formatKey: string, topology: string, reference: string }}
 */
export const splitMofkey = (mofkey) => {
  const parts = asText(mofkey).split('.').map((part) => part.trim());
  const idx = parts.findIndex((part) => /^MOFkey-v\d+$/i.test(part));
  if (idx === -1) return { formatKey: '', topology: '', reference: '' };
  return {
    formatKey: parts[idx] || '',
    topology: parts[idx + 1] || '',
    reference: parts[idx + 2] || '',
  };
};

/**
 * Map a raw MOF-service analysis result onto the structured sample_details.mof
 * fields, retrieving Format ID / Format Key / Topology / Catenation from the CIF
 * output. Format Key and Topology are split out of the MOFkey; Format ID and
 * Catenation come from the MOFid. Full identifiers are kept as returned.
 *
 * @param {Object} result - MofFetcher.analyze response
 * @returns {Object} structured mof details
 */
export const mofResultFromAnalysis = (result = {}) => {
  const { formatKey, topology: topologyFromKey } = splitMofkey(result.mofkey);

  const details = {
    fragments: fragmentsFromResult(result),
    format_id: matchToken(result.mofid, /MOFid-v\d+/, 'MOFid-v1'),
    format_key: formatKey || 'MOFkey-v1',
    topology: asText(result.topology) || topologyFromKey || matchToken(result.mofid, /(?<=MOFid-v\d+\.)[^.\s]+/, ''),
    cat: normalizeCatenation(result),
    // CCDC number is extracted from the CIF by the converter; SURMOF thin-film
    // properties are user-entered.
    ccdc_no: asText(result.ccdc_number),
    substrate: '',
    coating: '',
    dimensions: '',
    mofid: asText(result.mofid),
    mofkey: asText(result.mofkey),
    // keep the raw analysis fields (coerced to strings) for reference / display
    smiles: asText(result.smiles),
    smiles_nodes: asText(result.smiles_nodes),
    smiles_linkers: asText(result.smiles_linkers),
    filename: result.filename || null,
  };
  return details;
};

const findMofCifContainer = (sample) => (sample.container?.children || [])
  .find((child) => child.container_type === MOF_CIF_CONTAINER_TYPE && !child.is_deleted);

// The container holds only the CIF behind the current MOF result. An unsaved
// CIF is dropped; a saved one is flagged so the save path destroys it.
const dropUnsavedCifs = (container) => {
  container.attachments = (container.attachments || []).filter((attachment) => !attachment.is_new);
};

const flagSavedCifs = (container, isDeleted) => {
  container.attachments.forEach((attachment) => { attachment.is_deleted = isDeleted; });
};

const removeContainerIfEmpty = (sample, container) => {
  if (!container.is_new || container.attachments.length > 0) return;
  sample.container.children = sample.container.children.filter((child) => child !== container);
};

/**
 * Keep the uploaded CIF on the sample, in the MOF CIF container (created on
 * first use). It replaces the previous CIF, saved or not, once the sample is saved.
 * @param {Sample} sample
 * @param {File} file
 */
export const attachMofCif = (sample, file) => {
  if (!sample.container) return;
  let container = findMofCifContainer(sample);
  if (!container) {
    container = Container.buildEmpty();
    container.container_type = MOF_CIF_CONTAINER_TYPE;
    container.name = MOF_CIF_CONTAINER_NAME;
    sample.container.children.push(container);
  }
  dropUnsavedCifs(container);
  flagSavedCifs(container, true);
  container.attachments.push(Attachment.fromFile(file));
};

/**
 * Undo an unsaved CIF upload (Clear), or mark the saved CIF for removal on Save.
 * @param {Sample} sample
 * @param {boolean} removeSaved - remove the saved CIF as well
 */
export const detachMofCif = (sample, removeSaved = false) => {
  const container = findMofCifContainer(sample);
  if (!container) return;
  dropUnsavedCifs(container);
  flagSavedCifs(container, removeSaved);
  removeContainerIfEmpty(sample, container);
};

// Retain access to the selected file when an unsaved sample's panel is reopened.
export const pendingMofCif = (sample, filename) => (findMofCifContainer(sample)?.attachments || [])
  .find((attachment) => attachment.is_new && !attachment.is_deleted && attachment.filename === filename);

/**
 * The saved CIF the current MOF result was generated from: the newest saved
 * attachment with that filename. None while a new CIF is waiting to be saved,
 * since the current result then belongs to that upload.
 * @param {Sample} sample
 * @param {string|null} filename
 * @returns {Attachment|undefined}
 */
export const savedMofCif = (sample, filename) => {
  const container = findMofCifContainer(sample);
  if (!container || !filename) return undefined;
  const attachments = container.attachments || [];
  if (attachments.some((attachment) => attachment.is_new && !attachment.is_deleted)) return undefined;
  return attachments
    .filter((attachment) => !attachment.is_deleted && attachment.filename === filename)
    .reduce((newest, attachment) => (
      !newest || Number(attachment.id) > Number(newest.id) ? attachment : newest
    ), undefined);
};
