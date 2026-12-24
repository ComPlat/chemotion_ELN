/* eslint-disable no-use-before-define */
/* eslint-disable no-underscore-dangle */
/* eslint-disable no-restricted-syntax */
import {
  fetchSurfaceChemistryImageData,
  templateKeepsProportions
} from 'src/utilities/ketcherSurfaceChemistry/KetcherSurfaceChemistryUtils';
import { KET_TAGS, ALIAS_PATTERNS } from 'src/utilities/ketcherSurfaceChemistry/constants';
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
  storedPolymersListLine,
  storedPolymersListLineSetter,
} from 'src/utilities/ketcherSurfaceChemistry/stateManager';
import {
  imageUsedCounterSetter,
  latestDataSetter,
} from 'src/components/structureEditor/KetcherEditor';
import { addPolymerTags } from 'src/utilities/ketcherSurfaceChemistry/PolymersTemplates';
import { findEntryAtoms, matchKetAtomOrder } from 'src/utilities/ketcherSurfaceChemistry/atomOrder';
import {
  addTextNodes
} from 'src/utilities/ketcherSurfaceChemistry/TextNode';
import {
  centerPositionCanvas,
  saveMoveCanvas,
} from 'src/utilities/ketcherSurfaceChemistry/canvasOperations';
import {
  attachClickListeners
} from 'src/utilities/ketcherSurfaceChemistry/DomHandeling';
import { rootStore } from 'src/stores/mobx/RootStore';

const loadTemplates = async () => {
  fetch('/json/surfaceChemistryShapes.json').then((response) => {
    if (!response.ok) {
      throw new Error('Network response was not ok');
    }
    return response.json();
  }).then((data) => {
    templateListSetter(data);
  }).catch((error) => {
    console.error('Error fetching the JSON data:', error);
  });
};

// prepare/load ket2 format data
// preserveImagesWhenEmpty: when true (from fetchKetcherData), keep imagesList if data has no images
// because getKet() often omits them. When false (default), always sync imagesList with data.
const loadKetcherData = async (data, options = {}) => {
  const { preserveImagesWhenEmpty = false } = options;
  const nodes = data?.root?.nodes && Array.isArray(data.root.nodes) ? data.root.nodes : [];
  allAtomsSetter([]);
  allNodesSetter([...nodes]);

  const imageNodesFromData = nodes.filter((item) => item.type === 'image');

  if (imageNodesFromData.length > 0) {
    imagesListSetter(imageNodesFromData);
  } else if (!preserveImagesWhenEmpty) {
    imagesListSetter([]);
  }

  // Text nodes are managed in local state; getKet() may return text-like nodes without
  // proper data.content (Ketcher internal format). Only sync textList when nodes are valid,
  // otherwise preserve existing textList so newly created text nodes aren't discarded.
  const textNodesFromData = nodes.filter((item) => item.type === 'text' && item.data?.content);
  if (textNodesFromData.length > 0) {
    textListSetter(textNodesFromData);
  } else if (!preserveImagesWhenEmpty) {
    textListSetter([]);
  }

  // Derive mol refs by $ref presence — more robust than index slicing when node order varies.
  const molRefs = (nodes || []).filter((n) => n?.$ref).map((n) => n.$ref);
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
    // Collect content lines after "> <PolymersList>" until the next block tag or the end of the
    // file (preserve order for shapes)
    const contentLines = [];
    for (let i = firstIndex + 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line.startsWith('> <') || line === KET_TAGS.fileEndIdentifier) break;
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

// Ketcher keeps an R# with a group number (M  RGP) as an rg-label atom whose $refs name the group
// (e.g. ['rg-1']), without a definition node; Indigo's KET loader accepts that, and the number is
// written back as M  RGP. An rg-label without $refs (a bare R#) is refused: "invalid atom type: rg-label".
const hasRGroupNumber = (atom) => Array.isArray(atom.$refs) && atom.$refs.length > 0;

// Strip the "abs" labels and the stereoFlagPosition that Indigo generates from wedge bonds. A stereo
// center without a label is absolute, so this prevents "ABS" from reappearing on every reopen while
// leaving the structure as it is. Other labels are kept: "&1" is how Indigo reads a V2000 file with
// chiral flag 0 (racemic), and without it the structure would be saved with flag 1 (absolute).
//
// Also converts bare rg-label atoms (R# without M RGP) to plain label atoms, see hasRGroupNumber.
const stripAutoEnhancedStereo = (ketJson) => {
  if (!ketJson) return ketJson;
  const result = { ...ketJson };

  for (const key of Object.keys(result)) {
    if (key === 'root') continue;
    const mol = result[key];
    if (!mol || typeof mol !== 'object') continue;
    if (mol.atoms) {
      mol.atoms = mol.atoms.map((atom) => {
        const rest = { ...atom };
        if (rest.stereoLabel === 'abs') delete rest.stereoLabel;
        // Keep the label so the atom still displays as R#.
        if (rest.type === 'rg-label' && !hasRGroupNumber(rest)) {
          // eslint-disable-next-line no-unused-vars
          const { type, $refs, ...atomRest } = rest;
          return { ...atomRest, label: atomRest.label || 'R#' };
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

// Convert every rg-label atom without a group number to a plain label atom (see hasRGroupNumber).
// Called on every getKet() result, so latestData and anything downstream (setMolecule,
// generateImage) never receive an rg-label that Indigo's KET loader rejects.
const sanitizeRgLabelAtoms = (ketJson) => {
  if (!ketJson || typeof ketJson !== 'object') return ketJson;
  const result = { ...ketJson };
  for (const key of Object.keys(result)) {
    if (key === 'root') continue;
    const mol = result[key];
    if (!mol?.atoms) continue;
    if (!mol.atoms.some((a) => a.type === 'rg-label' && !hasRGroupNumber(a))) continue;
    result[key] = {
      ...mol,
      atoms: mol.atoms.map((atom) => {
        if (atom.type !== 'rg-label' || hasRGroupNumber(atom)) return atom;
        // eslint-disable-next-line no-unused-vars
        const { type, $refs, ...rest } = atom;
        return { ...rest, label: rest.label || 'R#' };
      }),
    };
  }
  return result;
};

// Return molfile string up to and including M  END so Indigo only sees standard CTAB.
const getStandardMolfileForIndigo = (molfile) => {
  if (!molfile || typeof molfile !== 'string') return molfile;
  const normalized = molfile.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const endIndex = lines.findIndex((line) => /^M\s+END/.test(line));
  if (endIndex === -1) return molfile;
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
const reindexPastedAliases = (pastedMolData, imageIndexOffset) => {
  if (!pastedMolData?.atoms || imageIndexOffset <= 0) return;
  pastedMolData.atoms.forEach((atom) => {
    if (atom?.alias && ALIAS_PATTERNS.threeParts.test(atom.alias)) {
      const parts = atom.alias.split('_');
      const oldIndex = parseInt(parts[2], 10);
      if (!Number.isNaN(oldIndex)) {
        parts[2] = String(imageIndexOffset + oldIndex);
        atom.alias = parts.join('_');
      }
    }
  });
};

const countImages = (ket) => (ket?.root?.nodes || []).filter((n) => n?.type === 'image').length;

// Move the labels of a pasted structure to the aliases its shapes get from reindexPastedAliases. They also
// get new keys, because pasting a copy of a drawing would otherwise give two labels the same key.
const reindexPastedTextNodes = (textNodes, imageIndexOffset) => (textNodes || []).map((line) => {
  const parts = line.split(KET_TAGS.textIdentifier);
  const [, template, imageIndex] = /^t_(\d+)_(\d+)$/.exec(parts[2]) || [];
  if (!template) return line;
  parts[1] = Math.random().toString(36).substring(2, 8);
  parts[2] = `t_${template}_${Number(imageIndex) + imageIndexOffset}`;
  return parts.join(KET_TAGS.textIdentifier);
});

// The links between labels and shapes whose shape is still on the canvas.
const labelLinksOf = (ket) => {
  const aliases = new Set(Object.values(ket).flatMap((mol) => mol?.atoms || []).map((atom) => atom.alias));
  return Object.fromEntries(Object.entries(textNodeStruct).filter(([alias]) => aliases.has(alias)));
};

// getKet() returns labels without the key that links them to their shape, so use the known ones instead.
const withKnownLabels = (ket, labels) => {
  if (!labels.length || !ket?.root?.nodes) return ket;
  const nodes = [...ket.root.nodes.filter((n) => n?.type !== 'text'), ...labels];
  return { ...ket, root: { ...ket.root, nodes } };
};

// Merge current canvas ket with pasted ket, which already has the images of its shapes.
const mergeKetWithPasted = (currentKet, pastedKet) => {
  if (!currentKet?.root?.nodes?.length) return pastedKet;
  if (!pastedKet?.root?.nodes?.length) return currentKet;
  const currentMolRefs = currentKet.root.nodes.filter((n) => n && n.$ref);
  const currentImageCount = countImages(currentKet);
  const nextMolIndex = currentMolRefs.length;
  const pastedMolRefs = pastedKet.root.nodes.filter((n) => n && n.$ref);
  const merged = JSON.parse(JSON.stringify(currentKet));
  const insertIndex = currentMolRefs.length;
  for (let i = 0; i < pastedMolRefs.length; i++) {
    const newKey = `mol${nextMolIndex + i}`;
    const oldKey = pastedMolRefs[i].$ref;
    if (!pastedKet[oldKey]) continue;
    merged[newKey] = JSON.parse(JSON.stringify(pastedKet[oldKey]));
    reindexPastedAliases(merged[newKey], currentImageCount);
    merged.root.nodes.splice(insertIndex + i, 0, { $ref: newKey });
  }
  // The pasted images go after the current ones, where the reindexed aliases point. Text nodes are not added.
  merged.root.nodes.push(...pastedKet.root.nodes.filter((n) => n && n.type === 'image'));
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

// Parse polymer entry as atomIndex/templateId/size when present (e.g. "2/10/1.00-1.00"), or as
// atomIndex + "s" + /size for the surface (e.g. "1s/1.00-2.00", as a Ketcher save writes it).
// Returns { atomIndex, type, size } or null when format is legacy (e.g. "0", "0s", "3/95/1.00-1.00" without leading index).
const parsePolymerEntryByAtomIndex = (polymerValue) => {
  const trimmed = (polymerValue || '').trim();
  const surface = /^(\d+)s\/(\S+)$/.exec(trimmed);
  if (surface) {
    return { atomIndex: parseInt(surface[1], 10), type: String(KET_TAGS.templateSurface), size: surface[2] };
  }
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

// Rewrite short PolymersList entries ("0", "1s/1.00-1.00") as atomIndex/templateId/size, because
// addingPolymersToKetcher skips them when the list also has entries in that format.
// A list that does not fit the shape atoms is returned unchanged.
const toIndexedPolymerTag = (polymerTag, ket) => {
  const entries = polymerTag.trim().split(/\s+/);
  const atomIndices = findEntryAtoms(entries, ket);
  if (!atomIndices) return polymerTag;
  return entries.map((entry, i) => {
    const { type, size } = getTemplateType(entry);
    return `${atomIndices[i]}/${type}/${size}`;
  }).join(' ');
};

// Ketcher stretches a picture to its box. A shape saved before its picture was cropped keeps an older box with other
// proportions, so for templates that keep their proportions the box is fitted to the picture inside the saved one
// (sizes are saved rounded to two decimals, so a difference below 1 % is left alone). The next save stores it.
const fitToTemplateProportions = ([defaultHeight, defaultWidth], [height, width]) => {
  const pictureRatio = defaultWidth / defaultHeight;
  if (!(pictureRatio > 0 && height > 0 && width > 0)) return [height, width];
  if (Math.abs((width / height) / pictureRatio - 1) < 0.01) return [height, width];

  const scale = Math.min(width / defaultWidth, height / defaultHeight);
  return [Number((defaultHeight * scale).toFixed(2)), Number((defaultWidth * scale).toFixed(2))];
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
  const savedSize = (templateSize?.split('-') || defaultSize).map(parseFloat);
  const [height, width] = templateKeepsProportions(templateType)
    ? fitToTemplateProportions(defaultSize.map(parseFloat), savedSize)
    : savedSize;
  template.boundingBox.x = atomLocation[0];
  template.boundingBox.y = atomLocation[1];
  template.boundingBox.z = 0;
  template.boundingBox.height = height;
  template.boundingBox.width = width;
  return template;
};

/* istanbul ignore next */
// helper function to rebase with the ketcher canvas data
const fetchKetcherData = async (editor) => {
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
    await loadKetcherData(data, { preserveImagesWhenEmpty: true });
  } catch (err) {
    console.error('fetchKetcherData', err.message);
  }
};

const prepareKetcherData = async (editor, initMol, options = {}) => {
  const { isPaste = false } = options;
  try {
    let polymerTagFromPasted = await hasKetcherData(initMol)
      || extractPolymerTagFromAliases(initMol);
    let textNodes = await hasTextNodes(initMol);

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
    ({ polymerTag: polymerTagFromPasted, textNodes } = matchKetAtomOrder(
      molfileForIndigo,
      fileContent,
      polymerTagFromPasted,
      textNodes
    ));
    let polymerTagToUse = polymerTagFromPasted;
    let labelLinks = {};

    if (isPaste && (storedPolymersListLine || polymerTagFromPasted)) {
      const labelsOnCanvas = textList; // addPolymerTags resets textList
      // Only the pasted structure gets its shapes here. The shapes on the canvas already have their
      // aliases and images, and the list they were opened with may no longer match them.
      if (polymerTagFromPasted) {
        imageUsedCounterSetter(-1);
        ({ molfileData: fileContent } = await addPolymerTags(
          toIndexedPolymerTag(polymerTagFromPasted, fileContent),
          fileContent
        ));
      }
      polymerTagToUse = null;
      // Not used as a list any more, but it tells the next paste that there is something to merge with.
      storedPolymersListLineSetter([storedPolymersListLine, polymerTagFromPasted].filter(Boolean).join(' '));
      try {
        const currentKetString = await editor.structureDef.editor.getKet();
        const currentKet = withKnownLabels(JSON.parse(currentKetString), labelsOnCanvas);
        fileContent = mergeKetWithPasted(currentKet, fileContent);
        textNodes = reindexPastedTextNodes(textNodes, countImages(currentKet));
        labelLinks = labelLinksOf(currentKet);
      } catch (e) {
        console.warn('Could not merge with current canvas, applying pasted only.', e);
      }
      await initializeKetcherData(fileContent);
      imageUsedCounterSetter(countImages(fileContent) - 1);
    }

    if (!isPaste && polymerTagFromPasted) {
      storedPolymersListLineSetter(polymerTagFromPasted);
    }

    textNodeStructSetter(labelLinks);
    await applyKetcherData(polymerTagToUse, fileContent, textNodes, editor);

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

const applyKetcherData = async (polymerTag, fileContent, textNodes, editor) => {
  try {
    let molfileContent = fileContent;
    if (polymerTag) {
      const { molfileData } = await addPolymerTags(polymerTag, fileContent);
      molfileContent = molfileData;
    }
    // Add text nodes when available (with or without polymer tag, so labels aren't lost on open)
    if (textNodes && textNodes.length > 0) {
      const textNodeList = await addTextNodes(textNodes);
      const validNodes = (textNodeList || []).filter(Boolean);
      if (validNodes.length) {
        molfileContent.root.nodes.push(...validNodes);
      }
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
  getTemplateType,
  parsePolymerEntryByAtomIndex,
  templateWithBoundingBox,
  fitToTemplateProportions,
  fetchKetcherData,
  loadKetcherData,
  prepareKetcherData,
  loadTemplates,
  sanitizeRgLabelAtoms,
};
