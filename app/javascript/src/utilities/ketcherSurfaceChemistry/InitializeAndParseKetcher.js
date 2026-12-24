/* eslint-disable no-use-before-define */
/* eslint-disable no-underscore-dangle */
/* eslint-disable no-restricted-syntax */
import {
  fetchSurfaceChemistryImageData
} from 'src/utilities/ketcherSurfaceChemistry/KetcherSurfaceChemistryUtils';
import { KET_TAGS, ALIAS_PATTERNS } from 'src/utilities/ketcherSurfaceChemistry/constants';
import { parseTextNodeLine } from 'src/utilities/ketcherSurfaceChemistry/textNodeLine';
import {
  allTemplates,
  templateListSetter,
  allAtoms,
  allAtomsSetter,
  allNodesSetter,
  imagesListSetter,
  molsSetter,
  textList,
  textListSetter,
  textNodeStruct,
  textNodeStructSetter,
  ImagesToBeUpdatedSetter,
  setBase64TemplateHashSetter,
  storedPolymersListLineSetter,
} from 'src/utilities/ketcherSurfaceChemistry/stateManager';
import {
  latestDataSetter,
  imageUsedCounterSetter,
} from 'src/components/structureEditor/KetcherEditor';
import { addPolymerTags } from 'src/utilities/ketcherSurfaceChemistry/PolymersTemplates';
import {
  addTextNodes,
  getAtomsWithAliasInOrder,
} from 'src/utilities/ketcherSurfaceChemistry/TextNode';
import { generateUniqueTextKey } from 'src/utilities/ketcherSurfaceChemistry/AtomsAndMolManipulation';
import {
  centerPositionCanvas,
  saveMoveCanvas,
} from 'src/utilities/ketcherSurfaceChemistry/canvasOperations';
import {
  attachClickListeners
} from 'src/utilities/ketcherSurfaceChemistry/DomHandeling';
import { rootStore } from 'src/stores/mobx/RootStore';

const loadTemplates = async () => {
  try {
    const response = await fetch('/json/surfaceChemistryShapes.json');
    if (!response.ok) throw new Error('Network response was not ok');
    const data = await response.json();
    templateListSetter(data);
  } catch (error) {
    console.error('Error fetching the JSON data:', error);
  }
};

// prepare/load ket2 format data
// Identifies an atom across two getKet() snapshots of the same canvas. Atoms that were not
// touched keep their label and coordinates, so anything without a match is new.
const atomSnapshotKey = (atom) => `${atom?.label}@${(atom?.location || []).join(',')}`;

// The atoms on the canvas before a change, for removeStrayAtomsFromAliasMols.
const snapshotAtomKeys = (data, molRefs) => new Set(
  (molRefs || []).flatMap((ref) => (data?.[ref]?.atoms || []).map(atomSnapshotKey))
);

// Remove stray non-aliased atoms that Ketcher auto-inserts when a template is dropped
// (e.g. a lone carbon connected only to the aliased 'A' atom via a bond).
// A stray atom is: new in this change (not in previousAtomKeys), in a mol where this change also
// added an aliased atom (the template), without a three-part alias, and bonded only to aliased atoms.
// A substituent the user draws on a bead (-OH, -CH3) has the same shape, but it is added without a
// new template atom, and once on the canvas it is in previousAtomKeys, so it is never removed.
const removeStrayAtomsFromAliasMols = (data, molRefs, previousAtomKeys) => {
  if (!previousAtomKeys) return;
  const isNew = (atom) => !previousAtomKeys.has(atomSnapshotKey(atom));
  const isAliased = (atom) => ALIAS_PATTERNS.threeParts.test(atom?.alias);

  molRefs.forEach((ref) => {
    const mol = data[ref];
    if (!mol?.atoms) return;

    // Only a mol where this change placed a template can hold auto-inserted atoms.
    if (!mol.atoms.some((a) => isAliased(a) && isNew(a))) return;

    const bonds = mol.bonds || [];

    // For each new non-aliased atom, collect the set of atom indices it bonds to
    const removedIndices = [];
    mol.atoms.forEach((atom, idx) => {
      if (isAliased(atom) || !isNew(atom)) return; // aliased, or already on the canvas — keep
      // Check if every neighbour of this atom is aliased
      const neighbours = bonds
        .filter((b) => b.atoms.includes(idx))
        .flatMap((b) => b.atoms)
        .filter((i) => i !== idx);
      const allNeighboursAliased = neighbours.length > 0
        && neighbours.every((ni) => ALIAS_PATTERNS.threeParts.test(mol.atoms[ni]?.alias));
      if (allNeighboursAliased) removedIndices.push(idx);
    });

    if (!removedIndices.length) return;

    const keptAtoms = mol.atoms.filter((_, idx) => !removedIndices.includes(idx));
    const keptBonds = bonds
      .filter((bond) => !bond.atoms.some((i) => removedIndices.includes(i)))
      .map((bond) => ({
        ...bond,
        atoms: bond.atoms.map((i) => i - removedIndices.filter((r) => r < i).length),
      }));

    data[ref] = { ...mol, atoms: keptAtoms, bonds: keptBonds };
  });
};

// preserveImagesWhenEmpty: when true (from fetchKetcherData), keep imagesList if data has no images
// because getKet() often omits them. When false (default), always sync imagesList with data.
// strayAtomsBaseline: atom keys (snapshotAtomKeys) from before an add-atom change; when given,
// atoms Ketcher auto-inserted with a newly placed template are stripped. Omitted on every other load.
const loadKetcherData = async (data, options = {}) => {
  const { preserveImagesWhenEmpty = false, strayAtomsBaseline = null } = options;
  const nodes = data?.root?.nodes && Array.isArray(data.root.nodes) ? data.root.nodes : [];
  allAtomsSetter([]);
  allNodesSetter([...nodes]);
  const imageNodesFromData = nodes.filter((item) => item.type === 'image');

  if (imageNodesFromData.length > 0) {
    imagesListSetter(imageNodesFromData);
  } else if (!preserveImagesWhenEmpty) {
    imagesListSetter([]);
  }

  // Text nodes are non-standard Ketcher extensions managed entirely in local state.
  // The editor never returns them via getKet(), so we must never overwrite the local
  // textList from editor data — doing so would silently wipe user text on every fetch.
  // Only update textList when the incoming data actually contains text nodes (e.g. initial
  // load where we injected them into the ket payload before calling setMolecule).
  // Filter nodes with proper data.content to avoid evicting valid text nodes with malformed ones.
  const textNodesFromEditor = nodes.filter((item) => item.type === 'text' && item.data?.content);
  if (textNodesFromEditor.length > 0) {
    textListSetter(textNodesFromEditor);
  }

  // Mol refs are nodes with $ref; getKet() may omit images/text, so derive mols from structure
  const molRefs = (nodes || []).filter((n) => n?.$ref).map((n) => n.$ref);

  // Strip stray non-aliased atoms Ketcher auto-creates when placing a template (add-atom change only).
  // Mutates data in place so latestData (same reference) reflects stripped atoms immediately.
  removeStrayAtomsFromAliasMols(data, molRefs, strayAtomsBaseline);

  molsSetter(molRefs);
  molRefs.forEach((item) => (data[item]?.atoms || []).map((i) => allAtoms.push(i)));
};

const setupEditorIframe = ({
  iframeRef,
  editor,
  resetStore,
  loadContent,
  buttonEvents,
  onPasteWithKetcherData,
}) => {
  resetStore();
  const iframe = iframeRef.current;
  let pasteListener = null;

  const handleIframeLoad = () => {
    attachClickListeners(iframeRef, buttonEvents, editor);
    setBase64TemplateHashSetter(allTemplates);

    if (onPasteWithKetcherData && iframe?.contentDocument) {
      const iframeDoc = iframe.contentDocument;
      pasteListener = (e) => {
        const text = e.clipboardData?.getData?.('text/plain') || '';
        if (text.includes(KET_TAGS.polymerIdentifier)) {
          e.preventDefault();
          e.stopPropagation();
          onPasteWithKetcherData(text);
        }
      };
      iframeDoc.addEventListener('paste', pasteListener, true);
    }
  };

  if (editor?.structureDef) {
    if (iframe) {
      iframe.addEventListener('load', handleIframeLoad);
    }
    window.addEventListener('message', loadContent);
    loadTemplates();
  }

  return () => {
    if (iframe?.contentDocument && pasteListener) {
      iframe.contentDocument.removeEventListener('paste', pasteListener, true);
    }
    if (iframe) {
      iframe.removeEventListener('load', handleIframeLoad);
    }
    window.removeEventListener('message', loadContent);
  };
};

// Helper to initialize Ketcher data
const initializeKetcherData = async (data) => {
  try {
    await loadKetcherData(data);
  } catch (err) {
    throw new Error(`Failed to initialize Ketcher data: ${err.message}`);
  }
};

// helper function to examine the file coming from ketcher/rails
// Use the *first* PolymersList block so shape order is preserved on import (matches atom index order).
const hasKetcherData = async (molfile) => {
  if (!molfile) {
    console.error('Invalid molfile source.');
    return null;
  }

  try {
    const lines = molfile.trim().split('\n');
    const firstIndex = lines.findIndex((line) => line.includes(KET_TAGS.polymerIdentifier));
    if (firstIndex === -1) return null;
    // Collect content lines after "> <PolymersList>" until next block tag (preserve order for shapes)
    const contentLines = [];
    for (let i = firstIndex + 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line.startsWith('> <')) break;
      if (line.length > 0) contentLines.push(line);
    }
    return contentLines.length > 0 ? contentLines.join(' ') : null;
  } catch (err) {
    console.error('Error processing molfile');
    return null;
  }
};

// helper function to examine the file coming ketcher rails
const hasTextNodes = async (molfile) => {
  if (!molfile) {
    console.error('Invalid molfile source.');
    return null;
  }
  try {
    const lines = molfile.trim().split('\n');
    const start = lines.indexOf(KET_TAGS.textNodeIdentifier);
    const end = lines.indexOf(KET_TAGS.textNodeIdentifierClose);
    if (start === -1 || end === -1) return [];
    const sliceOfTextNodes = lines.slice(start + 1, end);
    return sliceOfTextNodes;
  } catch (err) {
    console.error('Error processing molfile');
    return null;
  }
};

// Strip stereoLabel / stereoFlagPosition that Indigo auto-generates from wedge bonds.
// V2000 MOL cannot store stereogroup data so these fields are always Indigo inventions, never
// user-set values. Removing them prevents "ABS" from reappearing on every reopen while leaving
// wedge bond geometry intact. Users may still add stereo labels in-session; they just won't
// persist (V2000 limitation).
//
// Also converts bare rg-label atoms (R# without M RGP / no R-group definition) to plain label
// atoms. Indigo produces rg-label type when converting a bare R# atom, but its own JSON loader
// rejects rg-label without a complete R-group definition — causing "invalid atom type: rg-label"
// errors when the user tries to save.
const stripAutoEnhancedStereo = (ketJson) => {
  if (!ketJson) return ketJson;
  const result = { ...ketJson };

  // Collect all R-group keys actually defined in the KET root nodes
  const definedRGroups = new Set(
    (result.root?.nodes || [])
      .map((n) => n.$ref)
      .filter((ref) => typeof ref === 'string' && ref.startsWith('rg'))
  );

  for (const key of Object.keys(result)) {
    if (key === 'root') continue;
    const mol = result[key];
    if (!mol || typeof mol !== 'object') continue;
    if (mol.atoms) {
      mol.atoms = mol.atoms.map((atom) => {
        // eslint-disable-next-line no-unused-vars
        const { stereoLabel, ...rest } = atom;
        // Convert rg-label atoms whose R-group definitions are absent — Indigo's JSON loader
        // rejects them and the user cannot save. Keep the label so the atom still displays as R#.
        if (rest.type === 'rg-label') {
          const refs = Array.isArray(rest.$refs) ? rest.$refs : [];
          const hasDefinition = refs.some((ref) => definedRGroups.has(ref));
          if (!hasDefinition) {
            // eslint-disable-next-line no-unused-vars
            const { type, $refs, ...atomRest } = rest;
            return { ...atomRest, label: atomRest.label || 'R#' };
          }
        }
        return rest;
      });
    }
    if ('stereoFlagPosition' in mol) {
      // eslint-disable-next-line no-unused-vars
      const { stereoFlagPosition, ...rest } = mol;
      result[key] = rest;
    }
  }
  return result;
};

// Unconditionally convert every rg-label atom to a plain label atom.
// Ketcher stores R# atoms as rg-label internally and always creates a matching
// definition node — so the hasDefinition guard in stripAutoEnhancedStereo never
// fires for them. This function is called on every getKet() result so that
// latestData and anything downstream (setMolecule, generateImage) never receive
// the rg-label type that Indigo's KET loader rejects.
const sanitizeRgLabelAtoms = (ketJson) => {
  if (!ketJson || typeof ketJson !== 'object') return ketJson;
  const result = { ...ketJson };
  for (const key of Object.keys(result)) {
    if (key === 'root') continue;
    const mol = result[key];
    if (!mol?.atoms) continue;
    if (!mol.atoms.some((a) => a.type === 'rg-label')) continue;
    result[key] = {
      ...mol,
      atoms: mol.atoms.map((atom) => {
        if (atom.type !== 'rg-label') return atom;
        // eslint-disable-next-line no-unused-vars
        const { type, $refs, ...rest } = atom;
        return { ...rest, label: rest.label || 'R#' };
      }),
    };
  }
  return result;
};

// Parse TextNodeMeta block and return a map of { [blockKey]: rawContentString }.
// Returns an empty object when no TextNodeMeta section is present (backward compat).
const hasTextNodeMeta = (molfile) => {
  if (!molfile) return {};
  const lines = molfile.trim().split('\n');
  const start = lines.indexOf(KET_TAGS.textNodeMeta);
  const end = lines.indexOf(KET_TAGS.textNodeMetaClose);
  if (start === -1 || end === -1) return {};

  const metaMap = {};
  lines.slice(start + 1, end).forEach((line) => {
    try {
      const parsed = JSON.parse(line);
      const key = parsed?.blocks?.[0]?.key;
      if (key) metaMap[key] = line;
    } catch (e) {
      // skip malformed lines
    }
  });
  return metaMap;
};

// Return molfile string up to and including M  END so Indigo only sees standard CTAB.
const getStandardMolfileForIndigo = (molfile) => {
  if (!molfile || typeof molfile !== 'string') return molfile;
  const normalized = molfile.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  let lines = normalized.split('\n');

  // V2000 requires exactly 4 header lines before the atom block:
  //   line 0: molecule name (may be empty)
  //   line 1: program/timestamp ("  Ketcher  MMDDYYHHmm2D ...")
  //   line 2: comment (may be empty)
  //   line 3: counts ("aaabbb... V2000")
  //
  // Molfiles saved while ctabLinesOnly() still trimmed the leading empty molecule-name
  // line have a 3-line header, so every subsequent line is shifted down by 1. Additionally,
  // when Ketcher exports V2000 from a KET-loaded canvas, the program line omits the
  // standard two-space II prefix and appears without leading spaces. In both cases
  // Indigo reads the atom record at position 3 as the counts line and fails with
  // readIntFix(3): "   " (atom coordinates start with spaces).
  //
  // Detect: if lines[0] contains the Ketcher program/timestamp marker ("Ketcher" or
  // a numeric timestamp followed by 2D/3D), the molecule-name line is missing.
  // Prepend an empty molecule name to restore the canonical 4-line header.
  if (/Ketcher|\d{8,10}[23]D/.test(lines[0])) {
    lines = ['', ...lines];
  }

  const endIndex = lines.findIndex((line) => /^M\s+END/.test(line));
  if (endIndex === -1) return molfile;

  // Additionally patch the counts line if it is all-whitespace (image-only canvas,
  // 0 atoms). After the header fix above the counts line is always at index 3.
  const isV3000 = lines.some((l) => /V3000/.test(l));
  if (!isV3000 && lines.length > 3 && /^\s*$/.test(lines[3])) {
    lines[3] = '  0  0  0  0  0  0  0  0  0  0999 V2000';
  }

  return lines.slice(0, endIndex + 1).join('\n');
};

// Build a synthetic PolymersList (indexed format) from V2000 atom alias blocks for files that
// predate the explicit PolymersList tag. The alias block format is:
//   A    <atom_number_1indexed>
//   t_<templateType>_<imageIndex>
// We default size to 1.00-1.00 since older files were created before size support was added.
const extractPolymerTagFromAliases = (molfile) => {
  if (!molfile || typeof molfile !== 'string') return null;
  // Normalize both \r\n (Windows) and bare \r (classic Mac) to \n.
  const lines = molfile.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const entries = [];
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(/^A\s+(\d+)$/);
    if (match && i + 1 < lines.length) {
      const aliasText = lines[i + 1].trim();
      // Anchored regex avoids false positives from aliases with extra underscores.
      const aliasMatch = aliasText.match(/^t_(\d+)_(\d+)$/);
      if (aliasMatch) {
        const templateType = parseInt(aliasMatch[1], 10);
        const atomIndex = parseInt(match[1], 10) - 1; // V2000 is 1-indexed
        if (!Number.isNaN(templateType) && atomIndex >= 0) {
          entries.push(`${atomIndex}/${templateType}/1.00-1.00`);
        }
      }
    }
  }
  return entries.length > 0 ? entries.join(' ') : null;
};

// Reindex alias third part (image index) so pasted atoms point into merged image list.
// Puts `key` into a Draft.js content string; other content is returned unchanged.
const withDraftKey = (content, key) => {
  try {
    const parsed = JSON.parse(content);
    if (parsed?.blocks?.[0]) {
      parsed.blocks[0].key = key;
      return JSON.stringify(parsed);
    }
  } catch (_e) { /* not Draft content */ }
  return content;
};

// TextNode lines of a pasted molfile ("position#key#alias#content") refer to the pasted beads
// from 0. Once merged, those beads follow the `offset` beads already on the canvas, so both the
// position and the alias index move by `offset`. Each pasted label also gets a fresh key: the
// pasted copy of a canvas label would otherwise share its key and Ketcher would show only one.
const reindexPastedTextNodes = (lines, meta = {}, offset = 0, newKey = generateUniqueTextKey) => {
  const sep = KET_TAGS.textIdentifier;
  const shift = (value) => {
    const index = parseInt(value, 10);
    return Number.isNaN(index) ? value : String(index + offset);
  };
  const newMeta = { ...meta };
  const newLines = (lines || []).map((line) => {
    const parsed = parseTextNodeLine(line);
    if (!parsed) return line;
    const { position, key: oldKey, alias, format } = parsed;
    if (format === 'ket2') {
      let movedAlias = alias;
      if (ALIAS_PATTERNS.threeParts.test(alias)) {
        const aliasParts = alias.split('_');
        aliasParts[2] = shift(aliasParts[2]);
        movedAlias = aliasParts.join('_');
      }
      return [shift(position), movedAlias, parsed.content].join(sep);
    }
    const key = newKey();
    let movedAlias = alias;
    if (ALIAS_PATTERNS.threeParts.test(alias)) {
      const aliasParts = alias.split('_');
      aliasParts[2] = shift(aliasParts[2]);
      movedAlias = aliasParts.join('_');
    }
    if (meta?.[oldKey]) newMeta[key] = withDraftKey(meta[oldKey], key);
    return [shift(position), key, movedAlias, withDraftKey(parsed.content, key)].join(sep);
  });
  return { lines: newLines, meta: newMeta };
};

// Adds an already tagged pasted structure to the current canvas without touching the canvas:
// its molecules and images stay as they are, and the pasted molecules and images follow them.
// Pasted beads are numbered `beadOffset`, `beadOffset + 1`, ... in molecule order, which is the
// order their images were created in, so bead k still matches image k.
const mergeKetWithPasted = (currentKet, pastedKet, beadOffset = 0) => {
  if (!pastedKet?.root?.nodes?.length) return currentKet;
  const merged = currentKet?.root?.nodes
    ? JSON.parse(JSON.stringify(currentKet))
    : { ...JSON.parse(JSON.stringify(pastedKet)), root: { ...pastedKet.root, nodes: [] } };
  const currentMolCount = merged.root.nodes.filter((n) => n && n.$ref).length;
  let nextMolIndex = currentMolCount;
  let nextBead = beadOffset;
  const pastedMolNodes = [];

  pastedKet.root.nodes.filter((n) => n && n.$ref).forEach(({ $ref }) => {
    if (!pastedKet[$ref]) return;
    while (merged[`mol${nextMolIndex}`]) nextMolIndex += 1;
    const molKey = `mol${nextMolIndex}`;
    const mol = JSON.parse(JSON.stringify(pastedKet[$ref]));
    (mol.atoms || []).forEach((atom) => {
      if (atom?.alias && ALIAS_PATTERNS.threeParts.test(atom.alias)) {
        const templateId = atom.alias.split('_')[1];
        atom.alias = `t_${templateId}_${nextBead}`;
        nextBead += 1;
      }
    });
    merged[molKey] = mol;
    pastedMolNodes.push({ $ref: molKey });
    nextMolIndex += 1;
  });

  merged.root.nodes.splice(currentMolCount, 0, ...pastedMolNodes);
  const pastedImages = pastedKet.root.nodes.filter((n) => n && n.type === 'image');
  merged.root.nodes.push(...JSON.parse(JSON.stringify(pastedImages)));
  return merged;
};

function findTemplateById(id) {
  return allTemplates
    ?.flatMap((category) => category?.subTabs || [])
    .flatMap((subTab) => subTab?.shapes || [])
    .find((shape) => shape.template_id === id) || null;
}

// Helper to determine template type based on polymer value
// Formats: "0" / "0s" (single part) -> bead/surface; "3/95/1.00-1.00" (index/templateId/size) -> template 95; "6/7/1.00-2.00" -> template 7
const getTemplateType = (polymerValue) => {
  const trimmed = (polymerValue || '').trim();
  if (!trimmed) {
    const template = findTemplateById(KET_TAGS.templateBead);
    return { type: KET_TAGS.templateBead, size: template ? `${template.height}-${template.width}` : '1-1' };
  }
  const hasSurface = trimmed.includes('s');
  const binaryTemplates = hasSurface ? KET_TAGS.templateSurface : KET_TAGS.templateBead;
  const templateSplits = trimmed.split('/');
  if (templateSplits.length === 1) {
    const template = findTemplateById(binaryTemplates);
    return { type: binaryTemplates, size: template ? `${template.height}-${template.width}` : '1-1' };
  }
  if (!hasSurface && templateSplits.length >= 2) {
    return { type: templateSplits[1], size: templateSplits[2] || '1-1' };
  }
  return { type: binaryTemplates, size: templateSplits[1] || '1-1' };
};

// Parse polymer entry as atomIndex/templateId/size when present (e.g. "2/10/1.00-1.00").
// Returns { atomIndex, type, size } or null when format is legacy (e.g. "0", "0s", "3/95/1.00-1.00" without leading index).
const parsePolymerEntryByAtomIndex = (polymerValue) => {
  const trimmed = (polymerValue || '').trim();
  if (!trimmed || trimmed.includes('s')) return null;
  const parts = trimmed.split('/');
  if (parts.length < 3) return null;
  const atomIndex = parseInt(parts[0], 10);
  const templateId = parts[1];
  if (Number.isNaN(atomIndex) || templateId === undefined) return null;
  const templateIdNum = parseInt(templateId, 10);
  if (Number.isNaN(templateIdNum)) return null;
  return { atomIndex, type: templateId, size: parts[2] || '1-1' };
};

// Helper to create a bounding box for a template with atom location
const templateWithBoundingBox = async (templateType, atomLocation, templateSize) => {
  let template = await fetchSurfaceChemistryImageData(templateType);
  if (!template) {
    template = await fetchSurfaceChemistryImageData(KET_TAGS.templateBead);
    if (template) {
      console.warn(`Template id ${templateType} not found, using bead (${KET_TAGS.templateBead}).`);
    }
  }
  if (!template) return null;
  const defaultSize = [template.boundingBox.height, template.boundingBox.width];
  const [height, width] = templateSize?.split('-') || defaultSize;
  return {
    ...template,
    boundingBox: {
      ...template.boundingBox,
      x: atomLocation[0],
      y: atomLocation[1],
      z: atomLocation[2] ?? 0,
      height: parseFloat(height) || template.boundingBox.height,
      width: parseFloat(width) || template.boundingBox.width
    }
  };
};

/* istanbul ignore next */
// helper function to rebase with the ketcher canvas data
const fetchKetcherData = async (editor, { strayAtomsBaseline = null } = {}) => {
  try {
    if (!editor) throw new Error('Editor instance is invalid');
    const ketString = await editor.structureDef.editor.getKet();
    // Ketcher stores R# atoms as rg-label internally. Strip them so latestData
    // never contains rg-label — Indigo's KET loader rejects that type in every
    // downstream call (setMolecule, generateImage, getMolfile).
    const raw = JSON.parse(ketString);
    const data = sanitizeRgLabelAtoms(raw);
    await latestDataSetter(data);
    // preserveImagesWhenEmpty: Ketcher's getKet() often omits image nodes from its output.
    // If data has no images, keep the existing imagesList rather than wiping it.
    await loadKetcherData(data, { preserveImagesWhenEmpty: true, strayAtomsBaseline });
  } catch (err) {
    console.error('fetchKetcherData', err.message);
  }
};

const prepareKetcherData = async (editor, initMol, options = {}) => {
  const { isPaste = false } = options;
  try {
    const polymerTagFromPasted = await hasKetcherData(initMol)
      || extractPolymerTagFromAliases(initMol);
    const textNodes = await hasTextNodes(initMol);
    const textNodeMeta = hasTextNodeMeta(initMol);

    // Fast path: no polymer or text data and not a paste-merge operation.
    // Pass the V2000 MOL directly to Ketcher (bypasses indigo.convert) so:
    //  - bare R# atoms (no M RGP) don't become invalid rg-label atoms in the KET loader
    //  - wedge bonds render without Indigo auto-generating ABS stereogroups
    if (!polymerTagFromPasted && !textNodes?.length && !isPaste) {
      const cleanMol = getStandardMolfileForIndigo(initMol);
      try {
        await editor.structureDef.editor.setMolecule(cleanMol);
      } catch (setErr) {
        NotificationActions.add({
          title: 'Structure Editor error',
          message: setErr?.message || String(setErr),
          level: 'error',
          position: 'tc',
          dismissible: 'button',
          autoDismiss: 12,
        });
        return;
      }
      // Clear polymer state from any previously loaded molecule so paste operations
      // on this structure don't inherit the prior molecule's polymer decorations.
      storedPolymersListLineSetter(null);
      await fetchKetcherData(editor);
      setTimeout(async () => { await centerPositionCanvas(editor); }, 100);
      return;
    }

    const molfileForIndigo = getStandardMolfileForIndigo(initMol);
    const formatError = (err) => {
      if (err?.message != null) return err.message;
      if (err && typeof err?.toString === 'function') return err.toString();
      return String(err);
    };
    const notifyMolfileError = (details, level = 'error') => {
      rootStore.notificationsStore.add({
        title: 'Structure Editor error',
        message: `${details}`,
        level,
        position: 'tc',
        autoDismiss: 12,
      });
    };
    const conversionErrors = [];

    let ketFile = await editor._structureDef.editor.indigo.convert(molfileForIndigo).catch((err) => {
      conversionErrors.push(`Ketcher/Indigo ${formatError(err)}`);
      return null;
    });

    if (conversionErrors.length > 0) {
      const uniqueErrors = [...new Set(conversionErrors)];
      notifyMolfileError(uniqueErrors.join(' | '), 'error');
    }

    if (!ketFile || !ketFile.struct) {
      console.error('Failed to convert molfile to ket format.');
      return;
    }

    let fileContent = stripAutoEnhancedStereo(JSON.parse(ketFile.struct));
    let polymerTagToUse = polymerTagFromPasted;

    // Taken before the pasted structure is tagged, which loads it into the shared state.
    const preserveTextList = isPaste ? [...textList] : [];
    const preserveTextNodeStruct = isPaste ? { ...textNodeStruct } : {};

    let textNodesToApply = textNodes;
    let textNodeMetaToApply = textNodeMeta;
    if (isPaste) {
      try {
        const currentKet = JSON.parse(await editor.structureDef.editor.getKet());
        // Tag only the pasted structure: re-tagging the whole canvas renamed the beads already on it.
        if (polymerTagFromPasted) {
          const { molfileData } = await addPolymerTags(polymerTagFromPasted, fileContent);
          fileContent = molfileData;
          polymerTagToUse = null;
        }
        const beadOffset = getAtomsWithAliasInOrder(currentKet).length;
        fileContent = mergeKetWithPasted(currentKet, fileContent, beadOffset);
        imageUsedCounterSetter(fileContent.root.nodes.filter((n) => n && n.type === 'image').length - 1);
        if (textNodes?.length > 0) {
          ({ lines: textNodesToApply, meta: textNodeMetaToApply } = reindexPastedTextNodes(
            textNodes,
            textNodeMeta,
            beadOffset
          ));
        }
      } catch (e) {
        console.warn('Could not merge with current canvas, applying pasted only.', e);
      }
    }

    if (!isPaste && polymerTagFromPasted) {
      storedPolymersListLineSetter(polymerTagFromPasted);
    }

    textNodeStructSetter({});
    await applyKetcherData(polymerTagToUse, fileContent, textNodesToApply, editor, {
      preserveTextList,
      preserveTextNodeStruct,
      isPaste,
      textNodeMeta: textNodeMetaToApply,
    });

    if (polymerTagToUse) {
      storedPolymersListLineSetter(polymerTagToUse);
    }

    // Increased timeout to ensure canvas is fully rendered before centering
    setTimeout(async () => {
      await centerPositionCanvas(editor);
    }, 100);
  } catch (err) {
    console.error('Error preparing Ketcher data:', err.message);
  }
};

const applyKetcherData = async (polymerTag, fileContent, textNodes, editor, options = {}) => {
  try {
    const {
      preserveTextList = [], preserveTextNodeStruct = {}, isPaste = false, textNodeMeta = {}
    } = options;
    let molfileContent = fileContent;
    if (polymerTag) {
      const { molfileData } = await addPolymerTags(polymerTag, fileContent);
      molfileContent = molfileData;
    }
    if (textNodes && textNodes.length > 0) {
      // Add text nodes from the pasted molfile (already reindexed in prepareKetcherData)
      // Pass molfileContent for alias resolution when latestData is null (initial load)
      const textNodeList = await addTextNodes(textNodes, textNodeMeta, molfileContent);
      const validNodes = (textNodeList || []).filter(Boolean);
      if (validNodes.length) {
        molfileContent.root.nodes.push(...validNodes);
        // Merge with any preserved text nodes from the current canvas
        textListSetter([...preserveTextList, ...validNodes]);
        textNodeStructSetter({ ...preserveTextNodeStruct, ...textNodeStruct });
      } else if (isPaste) {
        // Pasted molfile had text node lines but none were valid; keep original
        textListSetter(preserveTextList);
        textNodeStructSetter(preserveTextNodeStruct);
      }
    } else if (isPaste) {
      // No text nodes in pasted molfile; keep original canvas text nodes
      textListSetter(preserveTextList);
      textNodeStructSetter(preserveTextNodeStruct);
    }
    saveMoveCanvas(editor, molfileContent, true, true, false, { syncImagesOnly: true });
    ImagesToBeUpdatedSetter(true);
    return { molfileContent, polymerTag };
  } catch (err) {
    console.error('Error applying Ketcher data:', err.message);
    return null;
  }
};

export {
  setupEditorIframe,
  initializeKetcherData,
  hasKetcherData,
  hasTextNodes,
  extractPolymerTagFromAliases,
  hasTextNodeMeta,
  getTemplateType,
  parsePolymerEntryByAtomIndex,
  templateWithBoundingBox,
  fetchKetcherData,
  loadKetcherData,
  snapshotAtomKeys,
  prepareKetcherData,
  loadTemplates,
  sanitizeRgLabelAtoms,
  mergeKetWithPasted,
  reindexPastedTextNodes,
};
