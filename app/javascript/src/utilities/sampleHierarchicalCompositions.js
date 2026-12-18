/* eslint-disable no-use-before-define */
import Component from 'src/models/Component';
import { KET_TAGS } from 'src/utilities/ketcherSurfaceChemistry/constants';
import { findTemplateIdCategoryFromTemplates } from 'src/utilities/ketcherSurfaceChemistry/iconBaseProvider';
import { parseTextNodeLine } from 'src/utilities/ketcherSurfaceChemistry/textNodeLine';

const buildHierarchicalMaterialRows = (components, molfile = '') => {
  const rowsData = [];
  let totalMolarCalc = 0;
  let totalMolarExp = 0;

  components?.forEach((item, index) => {
    const {
      source,
      template_category,
      template_id,
      name,
      parseComponentSource,
      calcWeightRatioWithoutWeight,
    } = new Component(item);

    // Only process hierarchical materials
    if (name !== 'HierarchicalMaterial') return;

    // Safe numeric conversions
    const molar_mass = parseFloat(item.molar_mass, 10) || 0;
    const weight_ratio_exp = parseFloat(item.weight_ratio_exp, 10) || 0;
    const molarMassStateValue = parseFloat(components[index]?.molar_mass) || 0;
    const weightRatioExpStateValue = parseFloat(components[index]?.weight_ratio_exp) || 0;

    const { weightRatioCalc, component, source: sourceAlias } = parseComponentSource(source);

    // Ensure weightRatioCalc is a float
    const weightRatioCalcFloat = parseFloat(weightRatioCalc) || 0;
    const weightRatioCalcProcessed = weightRatioCalcFloat > 0
      ? weightRatioCalcFloat
      : parseFloat(calcWeightRatioWithoutWeight(components)) || 0;

    // Skip rows with no component data
    if (!component || !sourceAlias) return;

    // Calculate molar ratio (weight ratio / molar mass) for summing totals
    // This represents moles = weight / molar_mass
    // Ensure all calculations maintain float precision
    const molarRatioCalcMM = molarMassStateValue > 0
      ? parseFloat((weightRatioCalcProcessed / molarMassStateValue).toFixed(10))
      : 0.0;
    const molarRatioExpMM = molarMassStateValue > 0
      ? parseFloat((weightRatioExpStateValue / molarMassStateValue).toFixed(10))
      : 0.0;

    // Accumulate totals as floats
    totalMolarCalc = parseFloat((totalMolarCalc + (molarRatioCalcMM || 0.0)).toFixed(10));
    totalMolarExp = parseFloat((totalMolarExp + (molarRatioExpMM || 0.0)).toFixed(10));

    rowsData.push({
      index,
      template_category,
      template_id: template_id ?? templateIdFromMolfileLabel(molfile, sourceAlias),
      sourceAlias,
      molar_mass,
      weight_ratio_exp,
      weightRatioCalcProcessed,
      originalMolarRatioCalcMM: molarRatioCalcMM,
      originalMolarRatioExpMM: molarRatioExpMM,
      molarMassStateValue,
    });
  });

  // Calc. mol ratio is shown relative to the smallest one, which becomes 1 (PARO decision).
  // Mol% keeps using the raw ratios, so it is unaffected.
  const smallestMolarRatioCalc = Math.min(
    ...rowsData.map((row) => row.originalMolarRatioCalcMM).filter((ratio) => ratio > 0)
  );
  const relativeMolarRatioCalc = (ratio) => (
    ratio > 0 && Number.isFinite(smallestMolarRatioCalc)
      ? parseFloat((ratio / smallestMolarRatioCalc).toFixed(3))
      : 0.0
  );

  // Columns as in the composition-table Excel: mol% is each raw ratio's share of the total, × 100;
  // exp. mol ratio is exp. wt. / molar mass, kept raw like in the Excel.
  const molarPercent = (ratio, total) => (total > 0 ? parseFloat(((ratio / total) * 100).toFixed(2)) : '-');

  const rowsWithPercentages = rowsData.map((row) => ({
    ...row,
    molarRatioCalcMM: relativeMolarRatioCalc(row.originalMolarRatioCalcMM),
    molarPercentCalc: molarPercent(row.originalMolarRatioCalcMM, totalMolarCalc),
    molarRatioExpMM: row.molarMassStateValue > 0 ? parseFloat(row.originalMolarRatioExpMM.toFixed(3)) : null,
    molarPercentExp: molarPercent(row.originalMolarRatioExpMM, totalMolarExp),
  }));

  // Sort by Weight ratio calc./% (smallest on top)
  const sortedRows = rowsWithPercentages.sort((a, b) => {
    const aVal = parseFloat(a.weightRatioCalcProcessed) || 0;
    const bVal = parseFloat(b.weightRatioCalcProcessed) || 0;
    return aVal - bVal;
  });

  return {
    rowsData: sortedRows,
    totalMolarCalc: parseFloat(totalMolarCalc.toFixed(3)),
    totalMolarExp: parseFloat(totalMolarExp.toFixed(3)),
  };
};

// Composition rows are built from the bead labels written in the molfile's TextNode section.
// An empty component list from the editor is ambiguous: it also comes back for structures that
// never had labels (components imported from a sheet) and when the canvas save fails. Only a
// structure that had labels before the edit and is saved without them means the user removed
// the last label, so only then may the rows be cleared.
const hasLabelSection = (molfile) => molfile.includes(KET_TAGS.textNodeIdentifier);

const shouldClearHierarchicalComponents = (previousMolfile, nextMolfile) => {
  if (typeof previousMolfile !== 'string' || typeof nextMolfile !== 'string') return false;
  if (!nextMolfile.includes('M  END')) return false;
  return hasLabelSection(previousMolfile) && !hasLabelSection(nextMolfile);
};

// Label text per bead alias, from both supported molfile TextNode formats.
const labelsByAlias = (molfile) => {
  const labels = {};
  if (typeof molfile !== 'string') return labels;
  const sections = molfile.matchAll(/> <TextNode>\n([\s\S]*?)> <\/TextNode>/g);
  Array.from(sections).forEach(([, body]) => {
    body.split('\n').forEach((line) => {
      const parsed = parseTextNodeLine(line);
      if (parsed?.alias && parsed.text) labels[parsed.alias] = parsed.text;
    });
  });
  return labels;
};

const templateIdFromMolfileLabel = (molfile, label) => {
  if (typeof molfile !== 'string' || !label) return null;
  const alias = Object.entries(labelsByAlias(molfile))
    .find(([, text]) => text === label)?.[0];
  if (!alias) return null;
  const match = alias.match(/^t_(\d+)_\d+$/);
  return match ? parseInt(match[1], 10) : null;
};

const sourceOf = (component) => component.source || component.component_properties?.source;

const copyEnteredValues = (from, to) => {
  const molarMass = from.molar_mass ?? from.component_properties?.molar_mass;
  const weightRatioExp = from.weight_ratio_exp ?? from.component_properties?.weight_ratio_exp;
  if (molarMass != null) to.molar_mass = molarMass;
  if (weightRatioExp != null) to.weight_ratio_exp = weightRatioExp;
};

// The editor rebuilds the composition rows from the labels with molar mass and exp. wt. at 0;
// this puts back what the user entered. Values follow the label text, so swapped labels keep their
// material's values, and each saved row is used once so identical labels keep their own values.
// A label whose text is new takes the values of the text its bead had before (a rename).
const carryOverHierarchicalValues = (existingComponents, newComponents, previousMolfile, nextMolfile) => {
  const unused = [...existingComponents];
  const takeUnused = (source) => {
    const index = unused.findIndex((c) => sourceOf(c) && sourceOf(c) === source);
    return index === -1 ? null : unused.splice(index, 1)[0];
  };
  const unmatched = [];

  newComponents.forEach((newComp) => {
    const existing = takeUnused(newComp.source);
    if (existing) copyEnteredValues(existing, newComp);
    else unmatched.push(newComp);
  });

  const previousLabels = labelsByAlias(previousMolfile);
  const nextLabels = labelsByAlias(nextMolfile);
  unmatched.forEach((newComp) => {
    const sameText = existingComponents.find((c) => sourceOf(c) === newComp.source);
    if (sameText) {
      // Another copy of a label that is already on the canvas, e.g. a pasted bead.
      copyEnteredValues(sameText, newComp);
      return;
    }
    // Only a saved row nothing else claimed can move to the renamed label.
    const existing = Object.entries(nextLabels)
      .filter(([, text]) => text === newComp.source)
      .map(([alias]) => previousLabels[alias])
      .filter((oldText) => oldText && oldText !== newComp.source)
      .reduce((found, oldText) => found || takeUnused(oldText), null);
    if (existing) copyEnteredValues(existing, newComp);
  });
  return newComponents;
};

// The molecule name to set from the editor's bead labels, or null to leave the name alone.
// Only a hierarchical material is named after its labels: other sample types share their
// molecule, so renaming it would change the name for every sample using it.
const moleculeNameFromLabels = (sample, labelsFormula) => {
  if (!sample.isHierarchicalMaterial() || !labelsFormula) return null;

  const name = labelsFormula.replace(/\s*\n\s*/g, ' ').trim();
  if (!name || name === sample.molecule_name_label) return null;
  return name;
};

export {
  moleculeNameFromLabels,
  shouldClearHierarchicalComponents,
  carryOverHierarchicalValues,
  templateIdFromMolfileLabel,
};
export const deriveComponentsFromMolfile = async (molfile) => {
  if (typeof molfile !== 'string') return [];
  const components = [];
  const sections = molfile.matchAll(/> <TextNode>\n([\s\S]*?)> <\/TextNode>/g);
  for (const [, body] of sections) {
    for (const line of body.split('\n').filter(Boolean)) {
      const parsed = parseTextNodeLine(line);
      if (!parsed?.text || !parsed.alias) continue; // eslint-disable-line no-continue
      const match = parsed.alias.match(/^t_(\d+)_\d+$/);
      if (!match) continue; // eslint-disable-line no-continue
      const templateId = parseInt(match[1], 10);
      // eslint-disable-next-line no-await-in-loop
      const templateCategory = await findTemplateIdCategoryFromTemplates(templateId);
      components.push({
        id: `hm_parsed_${components.length}`,
        name: 'HierarchicalMaterial',
        position: parsed.position ?? components.length,
        source: parsed.text,
        template_id: templateId,
        template_category: templateCategory,
        molar_mass: 0,
        weight_ratio_exp: 0,
      });
    }
  }
  return components;
};
export default buildHierarchicalMaterialRows;

