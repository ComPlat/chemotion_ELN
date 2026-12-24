import { describe, it } from 'mocha';
import assert from 'assert';

import buildHierarchicalMaterialRows, {
  shouldClearHierarchicalComponents,
  carryOverHierarchicalValues,
  deriveComponentsFromMolfile,
  templateIdFromMolfileLabel,
  moleculeNameFromLabels,
} from '../../../app/javascript/src/utilities/sampleHierarchicalCompositions';

// A plain object that mirrors what ElementStore produces after spreading component_properties
// to the top level (const sampleData = { ...rest, ...component_properties }).
function makeHMComponent(overrides = {}) {
  return {
    id: 1,
    name: 'HierarchicalMaterial',
    position: 1,
    source: '1wt% PtPd',
    molar_mass: 300.0,
    weight_ratio_exp: 1.0,
    template_category: 'semantic',
    component_properties: {},
    ...overrides,
  };
}

describe('buildHierarchicalMaterialRows', () => {
  // TC1: happy path — component with correct name and percent-format source produces one row
  it('TC1: produces a row for a component with name=HierarchicalMaterial and percent-format source', () => {
    const components = [makeHMComponent({ source: '10% Al2O3', molar_mass: 102.0, weight_ratio_exp: 10.0 })];
    const { rowsData } = buildHierarchicalMaterialRows(components);

    assert.strictEqual(rowsData.length, 1);
    assert.ok(rowsData[0].sourceAlias, 'row.sourceAlias should be truthy');
  });

  // TC2: component with wrong name is filtered out — table stays empty
  it('TC2: filters out components whose name is not HierarchicalMaterial', () => {
    const components = [makeHMComponent({ name: 'Micromolecule' })];
    const { rowsData } = buildHierarchicalMaterialRows(components);

    assert.strictEqual(rowsData.length, 0, 'rows must be empty when name != HierarchicalMaterial');
  });

  // TC3: component with null source → parseComponentSource returns empty compContent → filtered
  it('TC3: filters out a component whose source is null — composition table stays empty', () => {
    const components = [makeHMComponent({ source: null })];
    const { rowsData } = buildHierarchicalMaterialRows(components);

    assert.strictEqual(rowsData.length, 0, 'rows must be empty when source is null');
  });

  // TC4: component with empty-string source → same filter
  it('TC4: filters out a component whose source is an empty string', () => {
    const components = [makeHMComponent({ source: '' })];
    const { rowsData } = buildHierarchicalMaterialRows(components);

    assert.strictEqual(rowsData.length, 0);
  });

  // TC5: dash-format source (no %) → component and sourceAlias are both truthy → row produced
  it('TC5: produces a row for a dash-format source (e.g. "support-PtPd")', () => {
    const components = [makeHMComponent({ source: 'support-PtPd', weight_ratio_exp: 5.0 })];
    const { rowsData } = buildHierarchicalMaterialRows(components);

    assert.strictEqual(rowsData.length, 1);
  });

  // TC6: percent-format source extracts the numeric weight ratio from the leading digits
  it('TC6: extracts weightRatioCalc from percent-format source (e.g. "5% Al2O3" → 5)', () => {
    const components = [makeHMComponent({ source: '5% Al2O3', molar_mass: 100.0, weight_ratio_exp: 5.0 })];
    const { rowsData } = buildHierarchicalMaterialRows(components);

    assert.strictEqual(rowsData.length, 1);
    assert.strictEqual(rowsData[0].weightRatioCalcProcessed, 5);
  });

  // TC7: multiple valid components all produce rows
  it('TC7: produces one row per valid component when multiple exist', () => {
    const components = [
      makeHMComponent({ id: 1, source: '10% PtPd', molar_mass: 300.0, weight_ratio_exp: 10.0 }),
      makeHMComponent({ id: 2, source: '5% Al2O3', molar_mass: 100.0, weight_ratio_exp: 5.0 }),
      makeHMComponent({ id: 3, source: '85% support', molar_mass: 60.0, weight_ratio_exp: 85.0 }),
    ];
    const { rowsData } = buildHierarchicalMaterialRows(components);

    assert.strictEqual(rowsData.length, 3);
  });

  // TC8: mixed valid/invalid — only valid ones appear
  it('TC8: skips invalid rows (wrong name, null source) and shows only valid ones', () => {
    const components = [
      makeHMComponent({ id: 1, source: '10% PtPd' }),
      makeHMComponent({ id: 2, name: 'Micromolecule' }),
      makeHMComponent({ id: 3, source: null }),
    ];
    const { rowsData } = buildHierarchicalMaterialRows(components);

    assert.strictEqual(rowsData.length, 1);
  });

  // TC9: rows are sorted by weightRatioCalcProcessed ascending (smallest on top)
  it('TC9: sorts rows by calculated weight ratio ascending', () => {
    const components = [
      makeHMComponent({ id: 1, source: '85% support', molar_mass: 60.0, weight_ratio_exp: 85.0 }),
      makeHMComponent({ id: 2, source: '5% Al2O3', molar_mass: 100.0, weight_ratio_exp: 5.0 }),
      makeHMComponent({ id: 3, source: '10% PtPd', molar_mass: 300.0, weight_ratio_exp: 10.0 }),
    ];
    const { rowsData } = buildHierarchicalMaterialRows(components);

    assert.strictEqual(rowsData.length, 3);
    const ratios = rowsData.map((r) => r.weightRatioCalcProcessed);
    assert.deepStrictEqual(ratios, [...ratios].sort((a, b) => a - b));
  });

  // TC10: empty components array produces empty rowsData — no crash
  it('TC10: returns empty rowsData without throwing when components array is empty', () => {
    assert.doesNotThrow(() => {
      const { rowsData } = buildHierarchicalMaterialRows([]);
      assert.strictEqual(rowsData.length, 0);
    });
  });
});

// Saved SSC molfiles: two beads, with and without the labels section the canvas writes.
const BEADS_CTAB = [
  '',
  '  Ketcher 12162610002D 1   1.00000     0.00000     0',
  '',
  '  2  0  0  0  0  0  0  0  0  0999 V2000',
  '   19.4625   -6.8500    0.0000 R#   0  0  0  0  0  0  0  0  0  0  0  0',
  '    2.5250   -2.0250    0.0000 R#   0  0  0  0  0  0  0  0  0  0  0  0',
  'M  END',
  '> <PolymersList>',
  '0/1/1.00-2.00 1/2/1.00-2.00',
];
const LABELLED_MOLFILE = [
  ...BEADS_CTAB,
  '> <TextNode>',
  '0#5lzbxn#t_1_0#{"blocks":[{"key":"5lzbxn","text":"Pt"}],"entityMap":{}}',
  '> </TextNode>',
  '$$$$',
].join('\n');
const UNLABELLED_MOLFILE = [...BEADS_CTAB, '$$$$'].join('\n');
const NO_BEADS_MOLFILE = [
  '',
  '  Ketcher 12162610002D 1   1.00000     0.00000     0',
  '',
  '  0  0  0  0  0  0  0  0  0  0999 V2000',
  'M  END',
  '$$$$',
].join('\n');

describe('shouldClearHierarchicalComponents', () => {
  it('clears when the last label was removed from the structure', () => {
    assert.strictEqual(shouldClearHierarchicalComponents(LABELLED_MOLFILE, UNLABELLED_MOLFILE), true);
  });

  it('clears when the labelled beads were deleted altogether', () => {
    assert.strictEqual(shouldClearHierarchicalComponents(LABELLED_MOLFILE, NO_BEADS_MOLFILE), true);
  });

  it('keeps components of a structure that never had labels', () => {
    assert.strictEqual(shouldClearHierarchicalComponents(UNLABELLED_MOLFILE, UNLABELLED_MOLFILE), false);
  });

  it('keeps components while labels are still present', () => {
    assert.strictEqual(shouldClearHierarchicalComponents(LABELLED_MOLFILE, LABELLED_MOLFILE), false);
  });

  it('keeps components when the canvas save failed and returned no molfile', () => {
    assert.strictEqual(shouldClearHierarchicalComponents(LABELLED_MOLFILE, ''), false);
  });

  it('keeps components for missing molfiles', () => {
    assert.strictEqual(shouldClearHierarchicalComponents(null, UNLABELLED_MOLFILE), false);
    assert.strictEqual(shouldClearHierarchicalComponents(LABELLED_MOLFILE, undefined), false);
  });
});

describe('buildHierarchicalMaterialRows — composition maths', () => {
  const rowFor = (rowsData, source) => rowsData.find((row) => row.sourceAlias === source);
  const calcWt = (rowsData, source) => rowFor(rowsData, source).weightRatioCalcProcessed;

  it('shows the smallest calc. mol ratio as 1 and the others relative to it', () => {
    const { rowsData } = buildHierarchicalMaterialRows([
      makeHMComponent({ id: 1, source: '10% PtPdCe', molar_mass: 610 }),
      makeHMComponent({ id: 2, source: 'support-SiO2', molar_mass: 60 }),
    ]);
    // raw: 10/610 = 0.016393 and 90/60 = 1.5, so SiO2 = 1.5 / 0.016393 = 91.5
    assert.strictEqual(rowFor(rowsData, '10% PtPdCe').molarRatioCalcMM, 1);
    assert.strictEqual(rowFor(rowsData, 'support-SiO2').molarRatioCalcMM, 91.5);
  });

  it('keeps mol% on the raw ratios, so normalising does not change it', () => {
    const { rowsData } = buildHierarchicalMaterialRows([
      makeHMComponent({ id: 1, source: '10% PtPdCe', molar_mass: 610 }),
      makeHMComponent({ id: 2, source: 'support-SiO2', molar_mass: 60 }),
    ]);
    // 0.016393 / (0.016393 + 1.5) × 100 = 1.08
    assert.strictEqual(rowFor(rowsData, '10% PtPdCe').molarPercentCalc, 1.08);
  });

  it('leaves a calc. mol ratio of 0 when the molar mass is missing', () => {
    const { rowsData } = buildHierarchicalMaterialRows([
      makeHMComponent({ id: 1, source: '10% Pt', molar_mass: 195 }),
      makeHMComponent({ id: 2, source: 'support-SiO2', molar_mass: 0 }),
    ]);
    assert.strictEqual(rowFor(rowsData, '10% Pt').molarRatioCalcMM, 1);
    assert.strictEqual(rowFor(rowsData, 'support-SiO2').molarRatioCalcMM, 0);
  });

  it('reads a decimal wt.% from the label', () => {
    const { rowsData } = buildHierarchicalMaterialRows([
      makeHMComponent({ id: 1, source: '0.5wt.% Pt' }),
      makeHMComponent({ id: 2, source: 'support-SiO2' }),
    ]);
    assert.strictEqual(calcWt(rowsData, '0.5wt.% Pt'), 0.5);
    assert.strictEqual(calcWt(rowsData, 'support-SiO2'), 99.5);
  });

  it('splits the remainder between the rows that have no wt.%, so the column adds up to 100', () => {
    const { rowsData } = buildHierarchicalMaterialRows([
      makeHMComponent({ id: 1, source: '20% Pt' }),
      makeHMComponent({ id: 2, source: 'support-Al2O3' }),
      makeHMComponent({ id: 3, source: 'support-SiO2' }),
    ]);
    assert.strictEqual(calcWt(rowsData, 'support-Al2O3'), 40);
    assert.strictEqual(calcWt(rowsData, 'support-SiO2'), 40);
  });

  it('gives no negative remainder when the explicit wt.% already exceed 100', () => {
    const { rowsData } = buildHierarchicalMaterialRows([
      makeHMComponent({ id: 1, source: '60% Pt' }),
      makeHMComponent({ id: 2, source: '50% Pd' }),
      makeHMComponent({ id: 3, source: 'support-SiO2' }),
    ]);
    assert.strictEqual(calcWt(rowsData, 'support-SiO2'), 0);
  });
});

// Values from the composition-table Excel (Tabelle1, rows 27-32).
describe('buildHierarchicalMaterialRows — mol columns match the Excel', () => {
  const excelRows = () => buildHierarchicalMaterialRows([
    makeHMComponent({ id: 1, source: '1% Rh', molar_mass: 102, weight_ratio_exp: 1.9 }),
    makeHMComponent({ id: 2, source: '1% Ga', molar_mass: 69, weight_ratio_exp: 6 }),
    makeHMComponent({ id: 3, source: '1% O', molar_mass: 16, weight_ratio_exp: 2.1 }),
    makeHMComponent({ id: 4, source: '97% SiO2', molar_mass: 60, weight_ratio_exp: 97 }),
  ]).rowsData;
  const column = (field) => ['1% Rh', '1% Ga', '1% O', '97% SiO2']
    .map((source) => excelRows().find((row) => row.sourceAlias === source)[field]);

  it('gives calc. mol% as a percentage', () => {
    assert.deepStrictEqual(column('molarPercentCalc'), [0.58, 0.85, 3.67, 94.9]);
  });

  it('gives exp. mol% as a percentage', () => {
    assert.deepStrictEqual(column('molarPercentExp'), [1, 4.69, 7.08, 87.22]);
  });

  it('gives exp. mol ratio as exp. wt. / molar mass, not relative to the smallest', () => {
    assert.deepStrictEqual(column('molarRatioExpMM'), [0.019, 0.087, 0.131, 1.617]);
  });

  it('shows "-" for mol% when no row has a molar mass', () => {
    const { rowsData } = buildHierarchicalMaterialRows([makeHMComponent({ source: '10% Pt', molar_mass: 0 })]);
    assert.strictEqual(rowsData[0].molarPercentCalc, '-');
    assert.strictEqual(rowsData[0].molarPercentExp, '-');
  });
});

describe('carryOverHierarchicalValues — keeps entered values when the editor rebuilds the rows', () => {
  // A molfile with one TextNode line per label: position#key#alias#Draft JSON.
  const molfileWithLabels = (labels) => {
    const lines = labels.map(([alias, text], i) => {
      const draft = { blocks: [{ key: `k${i}`, text }], entityMap: {} };
      return `${i}#k${i}#${alias}#${JSON.stringify(draft)}`;
    });
    return `\n  Ketcher\n\n  0  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n> <TextNode>\n${lines.join('\n')}\n> </TextNode>\n$$$$\n`;
  };
  const saved = (source, molarMass, weightRatioExp) => ({
    name: 'HierarchicalMaterial', component_properties: { source, molar_mass: molarMass, weight_ratio_exp: weightRatioExp },
  });
  const fresh = (source) => ({ name: 'HierarchicalMaterial', source, molar_mass: 0, weight_ratio_exp: 0 });
  const values = (rows) => rows.map((r) => [r.source, r.molar_mass, r.weight_ratio_exp]);

  it('keeps the values of a label whose text did not change', () => {
    const rows = carryOverHierarchicalValues(
      [saved('Pt', 195.08, 5)],
      [fresh('Pt')],
      molfileWithLabels([['t_1_0', 'Pt']]),
      molfileWithLabels([['t_1_0', 'Pt']]),
    );
    assert.deepStrictEqual(values(rows), [['Pt', 195.08, 5]]);
  });

  it('keeps the values of a renamed label, found through its bead', () => {
    const rows = carryOverHierarchicalValues(
      [saved('Pt', 195.08, 5), saved('SiO2', 60, 95)],
      [fresh('Pd'), fresh('SiO2')],
      molfileWithLabels([['t_1_0', 'Pt'], ['t_2_1', 'SiO2']]),
      molfileWithLabels([['t_1_0', 'Pd'], ['t_2_1', 'SiO2']]),
    );
    assert.deepStrictEqual(values(rows), [['Pd', 195.08, 5], ['SiO2', 60, 95]]);
  });

  it('gives each of two identical labels its own saved values', () => {
    const rows = carryOverHierarchicalValues(
      [saved('Pt', 195.08, 5), saved('Pt', 195.08, 7)],
      [fresh('Pt'), fresh('Pt')],
      molfileWithLabels([['t_1_0', 'Pt'], ['t_1_1', 'Pt']]),
      molfileWithLabels([['t_1_0', 'Pt'], ['t_1_1', 'Pt']]),
    );
    assert.deepStrictEqual(values(rows), [['Pt', 195.08, 5], ['Pt', 195.08, 7]]);
  });

  it('copies the values to a pasted copy of a label', () => {
    const rows = carryOverHierarchicalValues(
      [saved('Pt', 195.08, 5)],
      [fresh('Pt'), fresh('Pt')],
      molfileWithLabels([['t_1_0', 'Pt']]),
      molfileWithLabels([['t_1_0', 'Pt'], ['t_1_1', 'Pt']]),
    );
    assert.deepStrictEqual(values(rows), [['Pt', 195.08, 5], ['Pt', 195.08, 5]]);
  });

  it('leaves a new label on a new bead empty', () => {
    const rows = carryOverHierarchicalValues(
      [saved('Pt', 195.08, 5)],
      [fresh('Pt'), fresh('Au')],
      molfileWithLabels([['t_1_0', 'Pt']]),
      molfileWithLabels([['t_1_0', 'Pt'], ['t_1_1', 'Au']]),
    );
    assert.deepStrictEqual(values(rows), [['Pt', 195.08, 5], ['Au', 0, 0]]);
  });

  it('does not hand a renamed label the values of a row whose text is still in use', () => {
    const rows = carryOverHierarchicalValues(
      [saved('Pt', 195.08, 5)],
      [fresh('Pt'), fresh('Pd')],
      molfileWithLabels([['t_1_0', 'Pt'], ['t_1_1', 'Pt']]),
      molfileWithLabels([['t_1_0', 'Pt'], ['t_1_1', 'Pd']]),
    );
    assert.deepStrictEqual(values(rows), [['Pt', 195.08, 5], ['Pd', 0, 0]]);
  });

  it('keeps the values of one of two identical labels when it is renamed', () => {
    const rows = carryOverHierarchicalValues(
      [saved('Pt', 195.08, 5), saved('Pt', 195.08, 7)],
      [fresh('Pd'), fresh('Pt')],
      molfileWithLabels([['t_2_5', 'Pt'], ['t_2_2', 'Pt']]),
      molfileWithLabels([['t_2_5', 'Pd'], ['t_2_2', 'Pt']]),
    );
    assert.deepStrictEqual(values(rows), [['Pd', 195.08, 7], ['Pt', 195.08, 5]]);
  });

  it('keeps the values of a renamed label written in the KET 2.0 line format', () => {
    const ket2Molfile = (labels) => {
      const lines = labels.map(([alias, text], i) => (
        `${i}#${alias}#${JSON.stringify({ paragraphs: [{ parts: [{ text }] }], indent: 0 })}`
      ));
      return `\n  Ketcher\n\nM  END\n> <TextNode>\n${lines.join('\n')}\n> </TextNode>\n$$$$\n`;
    };
    const rows = carryOverHierarchicalValues(
      [saved('Pt', 195.08, 5), saved('SiO2', 60, 95)],
      [fresh('Pd'), fresh('SiO2')],
      ket2Molfile([['t_1_0', 'Pt'], ['t_70_1', 'SiO2']]),
      ket2Molfile([['t_1_0', 'Pd'], ['t_70_1', 'SiO2']]),
    );
    assert.deepStrictEqual(values(rows), [['Pd', 195.08, 5], ['SiO2', 60, 95]]);
  });

  it('falls back to matching by text when the previous molfile has no labels', () => {
    const rows = carryOverHierarchicalValues([saved('Pt', 195.08, 5)], [fresh('Pt')], '', molfileWithLabels([['t_1_0', 'Pt']]));
    assert.deepStrictEqual(values(rows), [['Pt', 195.08, 5]]);
  });
});

describe('N21 TextNode template and dual-format derivation', () => {
  const draftMolfile = (alias, text) => {
    const draft = JSON.stringify({ blocks: [{ key: 'k1', text }], entityMap: {} });
    return `\nKetcher\nM  END\n> <TextNode>\n0#k1#${alias}#${draft}\n> </TextNode>\n$$$$\n`;
  };
  const ket2Molfile = (alias, text) => {
    const ket2 = JSON.stringify({ paragraphs: [{ parts: [{ text }] }], indent: 0 });
    return `\nKetcher\nM  END\n> <TextNode>\n0#${alias}#${ket2}\n> </TextNode>\n$$$$\n`;
  };

  it('derives template_id from a legacy Draft.js TextNode line', async () => {
    const components = await deriveComponentsFromMolfile(draftMolfile('t_70_2', 'SiO2'));
    assert.strictEqual(components[0].template_id, 70);
    assert.strictEqual(components[0].source, 'SiO2');
  });

  it('derives template_id from a KET 2.0 TextNode line', async () => {
    const components = await deriveComponentsFromMolfile(ket2Molfile('t_61_5', 'Pd'));
    assert.strictEqual(components[0].template_id, 61);
    assert.strictEqual(components[0].source, 'Pd');
  });

  it('falls back to template_id from the molfile for old component rows', () => {
    const molfile = draftMolfile('t_9_3', 'PtPd');
    assert.strictEqual(templateIdFromMolfileLabel(molfile, 'PtPd'), 9);
    const { rowsData } = buildHierarchicalMaterialRows([
      makeHMComponent({ source: 'PtPd', template_id: null }),
    ], molfile);
    assert.strictEqual(rowsData[0].template_id, 9);
  });
});

describe('moleculeNameFromLabels', () => {
  const sample = (hierarchical, currentName = '') => ({
    isHierarchicalMaterial: () => hierarchical,
    molecule_name_label: currentName,
  });

  it('returns the label formula as one line for a hierarchical material', () => {
    assert.strictEqual(moleculeNameFromLabels(sample(true), 'Pt\n  Rh '), 'Pt Rh');
  });

  it('returns null for any other sample type, so its molecule keeps its name', () => {
    assert.strictEqual(moleculeNameFromLabels(sample(false), 'Pt Rh'), null);
  });

  it('returns null when the molecule already has that name', () => {
    assert.strictEqual(moleculeNameFromLabels(sample(true, 'Pt Rh'), 'Pt\nRh'), null);
  });

  it('returns null without labels', () => {
    assert.strictEqual(moleculeNameFromLabels(sample(true), ''), null);
    assert.strictEqual(moleculeNameFromLabels(sample(true), undefined), null);
  });
});
