/* eslint-disable no-undef */
import assert from 'assert';
import {
  describe, it, beforeEach, afterEach
} from 'mocha';
import {
  arrangePolymers,
  onTemplateMove,
  replaceAtomSymbolAWithRHashInAtomBlock,
  prepareSvg,
} from 'src/utilities/ketcherSurfaceChemistry/canvasOperations';
import { resetStore, latestData, latestDataSetter } from 'src/components/structureEditor/KetcherEditor';
import {
  imagesListSetter,
  molsSetter,
  reloadCanvas,
  reloadCanvasSetter,
  imageListCopyContainer,
  imageListCopyContainerSetter,
} from 'src/utilities/ketcherSurfaceChemistry/stateManager';
import { KET_TAGS } from 'src/utilities/ketcherSurfaceChemistry/constants';

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

const alias = (templateId, imageCounter) => `t_${templateId}_${imageCounter}`;

const makeImageEntry = (h = 1.0, w = 1.0) => ({ boundingBox: { height: h, width: w } });

// Minimal editor mock: getKet() returns KET JSON with mol0 having the given atoms.
const makeEditor = (molAtoms) => ({
  structureDef: {
    editor: {
      getKet: async () => JSON.stringify({ mol0: { atoms: molAtoms } }),
    },
  },
});

const CANVAS_DATA = 'molfile-header\natom-block\nM  END';

// ─────────────────────────────────────────────────────────────────────────────
// arrangePolymers
// ─────────────────────────────────────────────────────────────────────────────
describe('canvasOperations — arrangePolymers', () => {
  beforeEach(() => {
    molsSetter(['mol0']);
  });

  it('returns split lines unchanged when imagesList is empty', async () => {
    imagesListSetter([]);
    const result = await arrangePolymers(CANVAS_DATA, makeEditor([]));
    assert.deepStrictEqual(result, CANVAS_DATA.split('\n'));
  });

  // Ball drawn FIRST: atom 0 is the polymer ball → atomIndex stored as 0
  it('ball-first: stores atom index 0 for ball at position 0', async () => {
    imagesListSetter([makeImageEntry()]);
    const atoms = [
      { alias: alias(95, 0) }, // ball at KET index 0
    ];
    const result = await arrangePolymers(CANVAS_DATA, makeEditor(atoms));

    assert.ok(result.includes(KET_TAGS.polymerIdentifier), 'PolymersList header appended');
    const polymerLine = result[result.length - 1];
    assert.ok(polymerLine.startsWith('0/95/'), `expected index 0 but got: ${polymerLine}`);
  });

  // Bug A scenario: structure drawn FIRST (3 carbons, atoms 0-2), then ball at atom 3
  it('structure-first: stores actual atom index N for ball after N-atom structure', async () => {
    imagesListSetter([makeImageEntry()]);
    const atoms = [
      { alias: null },         // atom 0: C
      { alias: null },         // atom 1: C
      { alias: null },         // atom 2: C
      { alias: alias(95, 0) }, // atom 3: polymer ball (image counter still 0)
    ];
    const result = await arrangePolymers(CANVAS_DATA, makeEditor(atoms));

    const polymerLine = result[result.length - 1];
    assert.ok(polymerLine.startsWith('3/95/'), `expected index 3 but got: ${polymerLine}`);
  });

  // Two balls: each must carry the correct atom index
  it('two balls: each ball gets its own correct atom index', async () => {
    imagesListSetter([makeImageEntry(1.0, 1.0), makeImageEntry(2.0, 2.0)]);
    molsSetter(['mol0']);
    const atoms = [
      { alias: alias(95, 0) }, // atom 0: first ball
      { alias: null },         // atom 1: C
      { alias: alias(95, 1) }, // atom 2: second ball
    ];
    const result = await arrangePolymers(CANVAS_DATA, makeEditor(atoms));

    const polymerLine = result[result.length - 1];
    assert.ok(polymerLine.includes('0/95/'), `first ball index missing in: ${polymerLine}`);
    assert.ok(polymerLine.includes('2/95/'), `second ball index missing in: ${polymerLine}`);
  });

  // Multi-mol canvas: ball in mol1 after mol0 has its own atoms — global index = mol0 size + local index
  it('multi-mol: ball in mol1 uses global atom index (mol0 size + local index)', async () => {
    imagesListSetter([makeImageEntry()]);
    molsSetter(['mol0', 'mol1']);
    const editor = {
      structureDef: {
        editor: {
          getKet: async () => JSON.stringify({
            mol0: { atoms: [{ alias: null }, { alias: null }] }, // 2 carbons — global 0,1
            mol1: { atoms: [{ alias: null }, { alias: alias(95, 0) }] }, // C + ball at local 1 → global 3
          }),
        },
      },
    };
    const result = await arrangePolymers(CANVAS_DATA, editor);
    const polymerLine = result[result.length - 1];
    assert.ok(polymerLine.startsWith('3/95/'), `expected global index 3 but got: ${polymerLine}`);
  });

  // Bug 1 regression: 6 single-atom polymer mols — before fix all had local index 0 → collision
  it('Bug 1 regression: 6 single-atom polymer mols each get a distinct global atom index', async () => {
    imagesListSetter([
      makeImageEntry(), makeImageEntry(), makeImageEntry(),
      makeImageEntry(), makeImageEntry(), makeImageEntry(),
    ]);
    molsSetter(['mol0', 'mol1', 'mol2', 'mol3', 'mol4', 'mol5']);
    const editor = {
      structureDef: {
        editor: {
          getKet: async () => JSON.stringify({
            mol0: { atoms: [{ alias: alias(52, 0) }] },
            mol1: { atoms: [{ alias: alias(52, 1) }] },
            mol2: { atoms: [{ alias: alias(52, 2) }] },
            mol3: { atoms: [{ alias: alias(24, 3) }] },
            mol4: { atoms: [{ alias: alias(53, 4) }] },
            mol5: { atoms: [{ alias: alias(35, 5) }] },
          }),
        },
      },
    };
    const result = await arrangePolymers(CANVAS_DATA, editor);
    const polymerLine = result[result.length - 1];
    // All six entries must exist with distinct indices 0-5
    assert.ok(polymerLine.includes('0/52/'), `missing index 0: ${polymerLine}`);
    assert.ok(polymerLine.includes('1/52/'), `missing index 1: ${polymerLine}`);
    assert.ok(polymerLine.includes('2/52/'), `missing index 2: ${polymerLine}`);
    assert.ok(polymerLine.includes('3/24/'), `missing index 3: ${polymerLine}`);
    assert.ok(polymerLine.includes('4/53/'), `missing index 4: ${polymerLine}`);
    assert.ok(polymerLine.includes('5/35/'), `missing index 5: ${polymerLine}`);
    // None should be duplicate index 0 (the pre-fix bug)
    const entries = polymerLine.trim().split(/\s+/);
    const indices = entries.map((e) => e.split('/')[0]);
    assert.strictEqual(new Set(indices).size, 6, `expected 6 distinct indices, got: ${indices}`);
  });

  // Mixed mol: structure (7 atoms) + 2 single-atom R# mols → global indices 7 and 8
  it('mixed mol: structure (7 atoms) + 2 single-atom R# mols → indices 7 and 8', async () => {
    imagesListSetter([makeImageEntry(), makeImageEntry()]);
    molsSetter(['mol0', 'mol1', 'mol2']);
    const structureAtoms = Array(7).fill({ alias: null });
    const editor = {
      structureDef: {
        editor: {
          getKet: async () => JSON.stringify({
            mol0: { atoms: structureAtoms },
            mol1: { atoms: [{ alias: alias(52, 0) }] },
            mol2: { atoms: [{ alias: alias(24, 1) }] },
          }),
        },
      },
    };
    const result = await arrangePolymers(CANVAS_DATA, editor);
    const polymerLine = result[result.length - 1];
    assert.ok(polymerLine.includes('7/52/'), `expected index 7: ${polymerLine}`);
    assert.ok(polymerLine.includes('8/24/'), `expected index 8: ${polymerLine}`);
  });

  it('returns canvasData split into lines plus PolymersList header and data', async () => {
    imagesListSetter([makeImageEntry()]);
    const result = await arrangePolymers(CANVAS_DATA, makeEditor([{ alias: alias(95, 0) }]));
    assert.ok(Array.isArray(result));
    assert.ok(result.includes(KET_TAGS.polymerIdentifier));
  });

  // An image on the canvas is not enough to make the structure a polymer. When nothing resolves
  // to a template, the tag must be omitted entirely -- writing it with an empty payload leaves
  // "> <PolymersList>" in samples.molfile, which the backend then has to treat as "not a polymer"
  // and which survives collection export/import.
  describe('empty payload', () => {
    it('omits the tag when an image is present but no atom carries a polymer alias', async () => {
      imagesListSetter([makeImageEntry()]);
      const atoms = [{ alias: null }, { alias: 'not-a-polymer-alias' }];

      const result = await arrangePolymers(CANVAS_DATA, makeEditor(atoms));

      assert.deepStrictEqual(result, CANVAS_DATA.split('\n'));
      assert.ok(!result.includes(KET_TAGS.polymerIdentifier), 'PolymersList header must be absent');
    });

    it('omits the tag when every alias parses to a falsy templateId', async () => {
      imagesListSetter([makeImageEntry()]);
      // "t_0_0" matches the three-part pattern but parseInt('0') is falsy, so
      // templateAliasesPrepare skips it and returns ''.
      const result = await arrangePolymers(CANVAS_DATA, makeEditor([{ alias: alias(0, 0) }]));

      assert.deepStrictEqual(result, CANVAS_DATA.split('\n'));
      assert.ok(!result.includes(KET_TAGS.polymerIdentifier), 'PolymersList header must be absent');
    });

    it('still appends the tag when at least one alias resolves', async () => {
      imagesListSetter([makeImageEntry(), makeImageEntry()]);
      const atoms = [{ alias: alias(0, 0) }, { alias: alias(95, 1) }];

      const result = await arrangePolymers(CANVAS_DATA, makeEditor(atoms));

      assert.ok(result.includes(KET_TAGS.polymerIdentifier), 'PolymersList header appended');
      assert.ok(result[result.length - 1].includes('/95/'), `expected the resolved entry: ${result[result.length - 1]}`);
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// onTemplateMove — no canvas data available
// ─────────────────────────────────────────────────────────────────────────────
describe('canvasOperations — onTemplateMove with null latestData', () => {
  // Editor whose getKet() fails the given way; counts setMolecule calls so we can
  // tell whether the canvas was overwritten.
  const makeFailingEditor = (getKet) => {
    const calls = { setMolecule: 0 };
    const editor = {
      structureDef: {
        editor: {
          getKet,
          setMolecule: async () => { calls.setMolecule += 1; },
        },
      },
    };
    return { editor, calls };
  };

  // fetchKetcherData and the guard log on purpose here; keep the test output clean.
  const originalConsole = { error: console.error, warn: console.warn };

  beforeEach(() => {
    resetStore();
    molsSetter([]);
    imagesListSetter([]);
    console.error = () => {};
    console.warn = () => {};
  });

  afterEach(() => {
    console.error = originalConsole.error;
    console.warn = originalConsole.warn;
  });

  it('does not throw and leaves the canvas alone when getKet rejects on a fresh editor', async () => {
    const { editor, calls } = makeFailingEditor(async () => { throw new Error('Ketcher not ready'); });
    assert.strictEqual(latestData, null);

    await onTemplateMove(editor);

    assert.strictEqual(calls.setMolecule, 0, 'setMolecule must not be called without canvas data');
  });

  it('clears the pending move state so later events do not keep recentering', async () => {
    const { editor } = makeFailingEditor(async () => { throw new Error('Ketcher not ready'); });
    reloadCanvasSetter(true);
    imageListCopyContainerSetter([{ boundingBox: { x: 0, y: 0, width: 1, height: 1 } }]);

    await onTemplateMove(editor);

    assert.strictEqual(reloadCanvas, false, 'reloadCanvas should be reset');
    assert.strictEqual(imageListCopyContainer.length, 0, 'imageListCopyContainer should be emptied');
  });

  it('does not throw and leaves the canvas alone when getKet returns invalid JSON', async () => {
    const { editor, calls } = makeFailingEditor(async () => 'not-json');

    await onTemplateMove(editor, true, {});

    assert.strictEqual(calls.setMolecule, 0, 'setMolecule must not be called without canvas data');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// replaceAtomSymbolAWithRHashInAtomBlock
// ─────────────────────────────────────────────────────────────────────────────
// Only the shape atoms, which the PolymersList names, become R#. Other A atoms are query atoms ("any atom"),
// and A elsewhere in the file is text: both must be kept.
describe('canvasOperations — replaceAtomSymbolAWithRHashInAtomBlock', () => {
  const atomRow = (x, symbol) => `${x.toFixed(4).padStart(10)}    0.0000    0.0000 ${symbol.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`;
  const v2000 = (props) => [
    '', '  Ketcher', '',
    '  3  2  0  0  0  0  0  0  0  0999 V2000',
    atomRow(0, 'A'), atomRow(1, 'C'), atomRow(2, 'A'),
    '  1  2  1  0  0  0  0', '  2  3  1  0  0  0  0',
    ...props,
    'M  END', KET_TAGS.polymerIdentifier, '2/95/1.00-1.00',
  ];
  const symbols = (lines) => lines.slice(4, 7).map((line) => line.slice(31, 34).trim());

  it('turns only the shape atoms named in the PolymersList into R#', () => {
    const result = replaceAtomSymbolAWithRHashInAtomBlock(v2000([]));
    assert.deepStrictEqual(symbols(result), ['A', 'C', 'R#']);
  });

  it('keeps the columns of the atom row', () => {
    const result = replaceAtomSymbolAWithRHashInAtomBlock(v2000([]));
    assert.strictEqual(result[6], atomRow(2, 'R#'));
  });

  it('keeps alias lines and other property text that contain A', () => {
    const props = ['A    1', 'A', 'A    3', 't_95_0', 'M  STY  1   1 SUP', 'M  SMT   1 A'];
    const result = replaceAtomSymbolAWithRHashInAtomBlock(v2000(props));
    assert.deepStrictEqual(result.slice(9, 15), props);
  });

  it('changes nothing without a PolymersList', () => {
    const lines = v2000([]).slice(0, -2);
    assert.deepStrictEqual(replaceAtomSymbolAWithRHashInAtomBlock(lines), lines);
  });

  it('does the same in V3000', () => {
    const lines = [
      '', '  Ketcher', '', '  0  0  0     0  0            999 V3000',
      'M  V30 BEGIN CTAB', 'M  V30 COUNTS 3 2 0 0 0', 'M  V30 BEGIN ATOM',
      'M  V30 1 A 0 0 0 0', 'M  V30 2 C 1 0 0 0', 'M  V30 3 A 2 0 0 0', 'M  V30 END ATOM',
      'M  V30 BEGIN BOND', 'M  V30 1 1 1 2', 'M  V30 2 1 2 3', 'M  V30 END BOND',
      'M  V30 END CTAB', 'M  END', KET_TAGS.polymerIdentifier, '2/95/1.00-1.00',
    ];
    const result = replaceAtomSymbolAWithRHashInAtomBlock(lines);
    assert.deepStrictEqual(result.slice(7, 10), ['M  V30 1 A 0 0 0 0', 'M  V30 2 C 1 0 0 0', 'M  V30 3 R# 2 0 0 0']);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// prepareSvg: the picture drawn from the canvas data when there are no images
// ─────────────────────────────────────────────────────────────────────────────

describe('canvasOperations — prepareSvg', () => {
  // prepareSvg parses the picture with the browser's DOMParser; the test setup has jsdom's on window only.
  let saved;
  beforeEach(() => {
    saved = { DOMParser: global.DOMParser, XMLSerializer: global.XMLSerializer };
    global.DOMParser = window.DOMParser;
    global.XMLSerializer = window.XMLSerializer;
  });
  afterEach(() => Object.assign(global, saved));

  it('draws a shape as a plain R# and keeps a numbered R-group', async () => {
    let drawn;
    const editor = {
      structureDef: {
        editor: {
          generateImage: async (data) => { drawn = JSON.parse(data); return '<svg xmlns="http://www.w3.org/2000/svg"/>'; },
        },
      },
    };
    const numberedR = { type: 'rg-label', location: [2, 0, 0], $refs: ['rg-1'] };
    molsSetter(['mol0']);
    await latestDataSetter({
      root: { nodes: [{ $ref: 'mol0' }] },
      mol0: {
        type: 'molecule',
        atoms: [{ label: 'C', location: [0, 0, 0] }, { label: 'A', alias: alias(95, 0), location: [1, 0, 0] }, numberedR],
      },
    });

    const { message } = await prepareSvg(editor);

    assert.deepStrictEqual(drawn.mol0.atoms.slice(1), [{ label: 'R#', location: [1, 0, 0] }, numberedR]);
    assert.strictEqual(message, null);
  });
});
