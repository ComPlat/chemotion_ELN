/* eslint-disable no-undef */
import assert from 'assert';
import {
  afterEach, beforeEach, describe, it
} from 'mocha';
import sinon from 'sinon';
import {
  hasKetcherData,
  extractPolymerTagFromAliases,
  parsePolymerEntryByAtomIndex,
  prepareKetcherData,
  sanitizeRgLabelAtoms,
  templateWithBoundingBox,
} from 'src/utilities/ketcherSurfaceChemistry/InitializeAndParseKetcher';
import * as KetcherEditor from 'src/components/structureEditor/KetcherEditor';
import * as canvasOperations from 'src/utilities/ketcherSurfaceChemistry/canvasOperations';
import * as ShapeImages from 'src/utilities/ketcherSurfaceChemistry/KetcherSurfaceChemistryUtils';
import {
  allTemplates, imagesList, mols, storedPolymersListLineSetter, templateListSetter, textList,
  textListSetter, textNodeStruct, textNodeStructSetter,
} from 'src/utilities/ketcherSurfaceChemistry/stateManager';

// ─────────────────────────────────────────────────────────────────────────────
// Shared molfile fragments
// ─────────────────────────────────────────────────────────────────────────────

const POLYMERS_LINE = '> <PolymersList>';

const buildMolfileWithPolymersList = (polymerContent) => [
  '\n  -ISIS-  0400001505462D\n',
  '  1  0  0  0  0  0            999 V2000',
  '    0.0000    0.0000    0.0000 R#  0  0  0  0  0  0  0  0  0  0  0  0',
  'M  END',
  '$$$$',
  POLYMERS_LINE,
  polymerContent,
  '',
].join('\n');

// ─────────────────────────────────────────────────────────────────────────────
// hasKetcherData
// ─────────────────────────────────────────────────────────────────────────────

describe('InitializeAndParseKetcher — hasKetcherData', () => {
  it('ends the list at $$$$ when no other block follows', async () => {
    const molfile = ['', '', '', '  0  0  0  0  0  0            999 V2000', 'M  END',
      POLYMERS_LINE, '1/61/1.50-1.50 3/2/1.00-2.00', '$$$$', ''].join('\n');
    const result = await hasKetcherData(molfile);
    assert.strictEqual(result, '1/61/1.50-1.50 3/2/1.00-2.00');
  });

  it('returns null for null input', async () => {
    const result = await hasKetcherData(null);
    assert.strictEqual(result, null);
  });

  it('returns null for empty string', async () => {
    const result = await hasKetcherData('');
    assert.strictEqual(result, null);
  });

  it('returns null when no PolymersList block is present', async () => {
    const molfile = 'no polymer data here\nM  END\n$$$$\n';
    const result = await hasKetcherData(molfile);
    assert.strictEqual(result, null);
  });

  it('returns the polymer content line when a single entry is present', async () => {
    const molfile = buildMolfileWithPolymersList('0/95/1.00-1.00');
    const result = await hasKetcherData(molfile);
    assert.strictEqual(result, '0/95/1.00-1.00');
  });

  it('joins multiple content lines with a space', async () => {
    const molfile = buildMolfileWithPolymersList('0/95/1.00-1.00\n1/52/1.50-2.00');
    const result = await hasKetcherData(molfile);
    assert.strictEqual(result, '0/95/1.00-1.00 1/52/1.50-2.00');
  });

  it('ignores blank lines within the PolymersList block', async () => {
    const molfile = buildMolfileWithPolymersList('\n  \n0/95/1.00-1.00\n');
    const result = await hasKetcherData(molfile);
    assert.strictEqual(result, '0/95/1.00-1.00');
  });

  it('stops collecting at the next > <…> block header', async () => {
    const molfile = [
      'M  END',
      '$$$$',
      POLYMERS_LINE,
      '0/95/1.00-1.00',
      '> <MoleculesList>',
      'mol0',
      '',
    ].join('\n');
    const result = await hasKetcherData(molfile);
    assert.strictEqual(result, '0/95/1.00-1.00');
  });

  it('returns null when PolymersList block exists but has no content', async () => {
    const molfile = [
      'M  END',
      '$$$$',
      POLYMERS_LINE,
      '',
    ].join('\n');
    const result = await hasKetcherData(molfile);
    assert.strictEqual(result, null);
  });

  it('returns the first PolymersList block when two blocks present (plain-format first)', async () => {
    // Plain-format first, full-format second — confirms first-wins, not content-based preference
    const molfile = buildMolfileWithPolymersList('0 1 2') + '\n> <PolymersList>\n0/5/2.0-2.0 1/6/3.0-3.0\n';
    const result = await hasKetcherData(molfile);
    assert.strictEqual(result, '0 1 2', `expected first block content, got: "${result}"`);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// extractPolymerTagFromAliases
// ─────────────────────────────────────────────────────────────────────────────

describe('InitializeAndParseKetcher — extractPolymerTagFromAliases', () => {
  it('returns null for null input', () => {
    assert.strictEqual(extractPolymerTagFromAliases(null), null);
  });

  it('returns null for non-string input', () => {
    assert.strictEqual(extractPolymerTagFromAliases(42), null);
    assert.strictEqual(extractPolymerTagFromAliases({}), null);
  });

  it('returns null when no A-line alias blocks are present', () => {
    const molfile = 'M  END\n$$$$\n';
    assert.strictEqual(extractPolymerTagFromAliases(molfile), null);
  });

  it('returns null when A-lines exist but alias text does not match t_N_N pattern', () => {
    const molfile = 'A    1\nnot_a_match\nM  END\n';
    assert.strictEqual(extractPolymerTagFromAliases(molfile), null);
  });

  it('converts a single A-line alias to atomIndex/templateType/1.00-1.00 format', () => {
    // A    1 → atom index 0 (V2000 is 1-indexed)
    const molfile = 'A    1\nt_95_0\nM  END\n';
    assert.strictEqual(extractPolymerTagFromAliases(molfile), '0/95/1.00-1.00');
  });

  it('converts multiple A-line aliases and joins them with a space', () => {
    const molfile = 'A    1\nt_95_0\nA    4\nt_52_1\nM  END\n';
    assert.strictEqual(extractPolymerTagFromAliases(molfile), '0/95/1.00-1.00 3/52/1.00-1.00');
  });

  it('subtracts 1 from atom number to convert from 1-indexed to 0-indexed', () => {
    const molfile = 'A    5\nt_10_0\nM  END\n';
    const result = extractPolymerTagFromAliases(molfile);
    assert.ok(result.startsWith('4/'), `expected atom index 4, got: ${result}`);
  });

  it('normalises Windows line endings (\\r\\n)', () => {
    const molfile = 'A    1\r\nt_95_0\r\nM  END\r\n';
    const entries = extractPolymerTagFromAliases(molfile);
    assert.strictEqual(entries, '0/95/1.00-1.00');
    assert.ok(!entries[0].includes('\r'), `\\r artifact found in entry: "${entries[0]}"`);
  });

  it('normalises classic Mac line endings (\\r)', () => {
    const molfile = 'A    1\rt_95_0\rM  END\r';
    assert.strictEqual(extractPolymerTagFromAliases(molfile), '0/95/1.00-1.00');
  });

  it('returns 6 entries for a molfile with 6 aliases', () => {
    const molfile = [
      'A    1', 't_52_0',
      'A    2', 't_52_0',
      'A    3', 't_52_0',
      'A    4', 't_24_0',
      'A    5', 't_53_0',
      'A    6', 't_35_0',
      'M  END',
    ].join('\n');
    const result = extractPolymerTagFromAliases(molfile);
    const entryCount = result ? result.split(' ').length : 0;
    assert.strictEqual(entryCount, 6, `expected 6 entries, got ${entryCount}`);
  });

  it('ignores aliases with extra underscores that do not match anchored pattern', () => {
    // t_95_0_extra should NOT match the anchored /^t_(\d+)_(\d+)$/ pattern
    const molfile = 'A    1\nt_95_0_extra\nM  END\n';
    assert.strictEqual(extractPolymerTagFromAliases(molfile), null);
  });

  it('returns null for empty string', () => {
    assert.strictEqual(extractPolymerTagFromAliases(''), null);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// parsePolymerEntryByAtomIndex
// ─────────────────────────────────────────────────────────────────────────────

describe('InitializeAndParseKetcher — parsePolymerEntryByAtomIndex', () => {
  it('returns null for null input', () => {
    assert.strictEqual(parsePolymerEntryByAtomIndex(null), null);
  });

  it('returns null for empty string', () => {
    assert.strictEqual(parsePolymerEntryByAtomIndex(''), null);
  });

  it('returns null for legacy single-number format "0"', () => {
    assert.strictEqual(parsePolymerEntryByAtomIndex('0'), null);
  });

  it('returns null for legacy surface format "0s" (contains "s")', () => {
    assert.strictEqual(parsePolymerEntryByAtomIndex('0s'), null);
  });

  it('returns null for two-part format missing size (only two slashes worth)', () => {
    // Only one slash → parts.length < 3
    assert.strictEqual(parsePolymerEntryByAtomIndex('3/95'), null);
  });

  it('parses a valid three-part entry and returns correct atomIndex, type, size', () => {
    const result = parsePolymerEntryByAtomIndex('2/10/1.00-1.00');
    assert.deepStrictEqual(result, { atomIndex: 2, type: '10', size: '1.00-1.00' });
  });

  it('atomIndex is a number, type is a string', () => {
    const result = parsePolymerEntryByAtomIndex('5/52/1.50-2.00');
    assert.strictEqual(typeof result.atomIndex, 'number');
    assert.strictEqual(typeof result.type, 'string');
    assert.strictEqual(result.atomIndex, 5);
    assert.strictEqual(result.type, '52');
    assert.strictEqual(result.size, '1.50-2.00');
  });

  it('returns null when first part is not a valid integer', () => {
    assert.strictEqual(parsePolymerEntryByAtomIndex('abc/95/1.00-1.00'), null);
  });

  it('returns null when second part (templateId) is not a valid integer', () => {
    assert.strictEqual(parsePolymerEntryByAtomIndex('2/abc/1.00-1.00'), null);
  });

  it('handles whitespace around the value', () => {
    const result = parsePolymerEntryByAtomIndex('  3/24/1.00-1.00  ');
    assert.deepStrictEqual(result, { atomIndex: 3, type: '24', size: '1.00-1.00' });
  });

  it('defaults size to "1-1" when third part is missing (only two slashes)', () => {
    // Three parts minimum required (parts.length < 3 returns null), but parts[2] could be empty
    // This tests the `parts[2] || '1-1'` fallback when parts[2] is an empty string
    const result = parsePolymerEntryByAtomIndex('2/10/');
    assert.deepStrictEqual(result, { atomIndex: 2, type: '10', size: '1-1' });
  });

  it('preserves atomIndex of 0 (first atom)', () => {
    const result = parsePolymerEntryByAtomIndex('0/95/1.00-1.00');
    assert.strictEqual(result.atomIndex, 0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// prepareKetcherData: pasting onto the canvas
// ─────────────────────────────────────────────────────────────────────────────

describe('InitializeAndParseKetcher — prepareKetcherData with isPaste', () => {
  const site = (x) => ({ label: 'R#', location: [x, 0, 0] });
  const shape = (alias, x) => ({ label: 'A', alias, location: [x, 0, 0] });
  const atom = (label, x) => ({ label, location: [x, 0, 0] });
  const image = (template, height, width) => ({ type: 'image', template, boundingBox: { height, width } });
  const ket = (molecules, images = []) => ({
    root: { nodes: [...molecules.map((_, i) => ({ $ref: `mol${i}` })), ...images] },
    ...Object.fromEntries(molecules.map((atoms, i) => [`mol${i}`, { type: 'molecule', atoms }])),
  });
  const molfile = (list, labels) => [
    '', '', '', 'M  END', POLYMERS_LINE, list,
    ...(labels ? ['> <TextNode>', ...labels, '> </TextNode>'] : []), '$$$$', '',
  ].join('\n');
  // One shape (template 2) bonded to a carbon, as it is after opening "1/2/1.00-2.00".
  const canvasWithShape = () => ket([[atom('C', 0), shape('t_2_0', 1)]], [image('2', 1, 2)]);

  let saved;
  let templates;

  beforeEach(() => {
    saved = null;
    templates = allTemplates;
    templateListSetter([]);
    sinon.stub(canvasOperations, 'saveMoveCanvas').callsFake(async (_editor, data) => { saved = data; });
    sinon.stub(canvasOperations, 'centerPositionCanvas').resolves();
    sinon.stub(ShapeImages, 'fetchSurfaceChemistryImageData').callsFake(async (id) => image(String(id), 1, 1));
    KetcherEditor.imageUsedCounterSetter(-1);
    storedPolymersListLineSetter(null);
  });

  afterEach(() => {
    sinon.restore();
    templateListSetter(templates);
    KetcherEditor.imageUsedCounterSetter(-1);
    storedPolymersListLineSetter(null);
  });

  const paste = async (canvas, list, pasted, labels) => {
    const getKet = async () => JSON.stringify(canvas);
    const indigo = { convert: async () => ({ struct: JSON.stringify(pasted) }) };
    const editor = { structureDef: { editor: { getKet } }, _structureDef: { editor: { indigo } } };
    await prepareKetcherData(editor, molfile(list, labels), { isPaste: true });
    const nodes = saved.root.nodes.filter((node) => node.$ref);
    return {
      // Every shape with the template and size of the picture its alias points to.
      shapes: nodes.flatMap((node) => saved[node.$ref].atoms).filter((a) => a.alias).map((a) => {
        const picture = saved.root.nodes.filter((node) => node.type === 'image')[a.alias.split('_')[2]];
        const { height, width } = picture.boundingBox;
        return [a.location[0], a.alias, picture.template, `${Number(height)}-${Number(width)}`];
      }),
      plain: nodes.flatMap((node) => saved[node.$ref].atoms).filter((a) => !a.alias).map((a) => a.label),
      pictures: saved.root.nodes.filter((node) => node.type === 'image').length,
    };
  };

  it('keeps the shape of a short entry next to the shapes on the canvas', async () => {
    storedPolymersListLineSetter('1/2/1.00-2.00');
    const result = await paste(canvasWithShape(), '0 ', ket([[site(5), atom('O', 6)]]));
    assert.deepStrictEqual(result, {
      shapes: [[1, 't_2_0', '2', '1-2'], [5, 't_95_1', '95', '1-1']],
      plain: ['C', 'O'],
      pictures: 2,
    });
  });

  it('puts a full entry on the pasted atom and does not add pictures for the other shapes', async () => {
    storedPolymersListLineSetter('0/2/1.00-2.00 1/93/1.00-3.00');
    const canvas = ket([[shape('t_2_0', 0), shape('t_93_1', 1)]], [image('2', 1, 2), image('93', 1, 3)]);
    const result = await paste(canvas, '0/94/1.50-3.00', ket([[site(5), atom('N', 6)]]));
    assert.deepStrictEqual(result.shapes, [
      [0, 't_2_0', '2', '1-2'], [1, 't_93_1', '93', '1-3'], [5, 't_94_2', '94', '1.5-3'],
    ]);
    assert.strictEqual(result.pictures, 3);
  });

  it('keeps short and full entries of the same pasted list', async () => {
    storedPolymersListLineSetter('1/2/1.00-2.00');
    const pasted = ket([[site(5), atom('C', 6), site(7)], [site(8)]]);
    const result = await paste(canvasWithShape(), '0/94/1.00-3.00 2s/1.00-1.50 3', pasted);
    assert.deepStrictEqual(result.shapes, [
      [1, 't_2_0', '2', '1-2'], [5, 't_94_1', '94', '1-3'], [7, 't_96_2', '96', '1-1.5'], [8, 't_95_3', '95', '1-1'],
    ]);
  });

  it('keeps shapes that were opened from a list of short entries', async () => {
    storedPolymersListLineSetter('0');
    const canvas = ket([[shape('t_95_0', 0), atom('C', 1)]], [image('95', 1, 1)]);
    const result = await paste(canvas, '0/94/1.00-3.00', ket([[site(5)]]));
    assert.deepStrictEqual(result.shapes, [[0, 't_95_0', '95', '1-1'], [5, 't_94_1', '94', '1-3']]);
    assert.strictEqual(result.pictures, 2);
  });

  it('uses the shapes on the canvas, not the list from when it was opened', async () => {
    // Opened with a shape on atom 1; since then that shape was deleted and only a plain R# is left.
    storedPolymersListLineSetter('1/2/1.00-2.00');
    const canvas = ket([[atom('C', 0), site(1)]]);
    const result = await paste(canvas, '0', ket([[site(5)]]));
    assert.deepStrictEqual(result.shapes, [[5, 't_95_0', '95', '1-1']]);
    assert.deepStrictEqual(result.plain, ['C', 'R#']);
  });

  it('works on an empty canvas and when pasted twice', async () => {
    const pasted = () => ket([[site(5), atom('O', 6)]]);
    const first = await paste(ket([]), '0 ', pasted());
    assert.deepStrictEqual(first, { shapes: [[5, 't_95_0', '95', '1-1']], plain: ['O'], pictures: 1 });
    const second = await paste(saved, '0 ', pasted());
    assert.deepStrictEqual(second.shapes, [[5, 't_95_0', '95', '1-1'], [5, 't_95_1', '95', '1-1']]);
    assert.strictEqual(second.pictures, 2);
  });

  it('keeps a pasted shape when a structure with an empty list is pasted after it', async () => {
    await paste(ket([]), '0 ', ket([[site(5)]]));
    const result = await paste(saved, '', ket([[atom('N', 8)]]));
    assert.deepStrictEqual(result, { shapes: [[5, 't_95_0', '95', '1-1']], plain: ['N'], pictures: 1 });
  });

  it('uses the entries of a list that does not name its atoms in order', async () => {
    storedPolymersListLineSetter('1/2/1.00-2.00');
    const result = await paste(canvasWithShape(), '0 0s', ket([[site(5), atom('C', 6), site(7)]]));
    assert.deepStrictEqual(result.shapes.slice(1), [[5, 't_95_1', '95', '1-1'], [7, 't_96_2', '96', '1-1']]);
  });

  it('leaves the state of the whole canvas behind, so the next shape gets the next picture', async () => {
    storedPolymersListLineSetter('1/2/1.00-2.00');
    await paste(canvasWithShape(), '0', ket([[site(5)]]));
    assert.deepStrictEqual(mols, ['mol0', 'mol1']);
    assert.deepStrictEqual(imagesList.map((item) => item.template), ['2', '95']);
    assert.strictEqual(KetcherEditor.imageNodeCounter, 1);
  });

  describe('with labels', () => {
    afterEach(() => {
      textNodeStructSetter({});
      textListSetter([]);
    });

    const labelText = (key, text) => JSON.stringify({ blocks: [{ key, text }], entityMap: {} });
    const labelsOf = (canvas) => Object.entries(textNodeStruct).map(([alias, key]) => {
      const texts = canvas.root.nodes.filter((node) => node.data?.content)
        .map((node) => JSON.parse(node.data.content).blocks[0]).filter((block) => block.key === key);
      return [alias, ...texts.map((block) => block.text)];
    });
    const canvasWithLabel = () => {
      const canvas = canvasWithShape();
      // getKet() returns labels without their key; only textList still has it.
      canvas.root.nodes.push({ type: 'text', boundingBox: {}, paragraphs: [{ parts: [{ text: 'TiO2' }] }] });
      textListSetter([{ type: 'text', data: { content: labelText('abc', 'TiO2') } }]);
      return canvas;
    };

    it('keeps the labels of the shapes on the canvas', async () => {
      storedPolymersListLineSetter('1/2/1.00-2.00');
      textNodeStructSetter({ t_2_0: 'abc' });
      await paste(canvasWithLabel(), '0', ket([[site(5)]]));
      assert.deepStrictEqual(labelsOf(saved), [['t_2_0', 'TiO2']]);
      assert.strictEqual(saved.root.nodes.filter((node) => node.type === 'text').length, 1);
      assert.strictEqual(textList.length, 1);
    });

    it('keeps texts on the canvas that Chemotion does not know', async () => {
      const canvas = canvasWithLabel();
      textListSetter([]);
      await paste(canvas, '0', ket([[site(5)]]));
      assert.strictEqual(saved.root.nodes.filter((node) => node.paragraphs).length, 1);
    });

    it('does not give a pasted shape the label of a deleted one', async () => {
      storedPolymersListLineSetter('1/2/1.00-2.00');
      textNodeStructSetter({ t_2_0: 'abc', t_95_1: 'old' });
      const result = await paste(canvasWithLabel(), '0', ket([[site(5)]]));
      assert.strictEqual(result.shapes[1][1], 't_95_1');
      assert.deepStrictEqual(labelsOf(saved), [['t_2_0', 'TiO2']]);
    });

    it('adds the pasted labels to the pasted shapes, even when they have the same alias and key', async () => {
      storedPolymersListLineSetter('1/2/1.00-2.00');
      textNodeStructSetter({ t_2_0: 'abc' });
      const line = `0#abc#t_2_0#${labelText('abc', 'copy #2')}`;
      const result = await paste(canvasWithLabel(), '0/2/1.00-2.00', ket([[site(5)]]), [line]);
      assert.strictEqual(result.shapes[1][1], 't_2_1');
      assert.deepStrictEqual(labelsOf(saved), [['t_2_0', 'TiO2'], ['t_2_1', 'copy #2']]);
    });

    it('drops the links when the canvas cannot be read and is replaced', async () => {
      const warn = sinon.stub(console, 'warn');
      textNodeStructSetter({ t_95_0: 'abc' });
      await paste(null, '0', ket([[site(5)]]));
      warn.restore();
      assert.deepStrictEqual(textNodeStruct, {});
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// prepareKetcherData: stereo labels
// ─────────────────────────────────────────────────────────────────────────────

describe('InitializeAndParseKetcher — prepareKetcherData with stereo labels', () => {
  afterEach(() => {
    sinon.restore();
    storedPolymersListLineSetter(null);
  });

  const stereoLabelsAfterOpening = async (...stereoLabels) => {
    let saved;
    sinon.stub(canvasOperations, 'saveMoveCanvas').callsFake(async (_editor, data) => { saved = data; });
    sinon.stub(canvasOperations, 'centerPositionCanvas').resolves();
    sinon.stub(ShapeImages, 'fetchSurfaceChemistryImageData').resolves(null);
    const struct = JSON.stringify({
      root: { nodes: [{ $ref: 'mol0' }] },
      mol0: {
        type: 'molecule',
        stereoFlagPosition: { x: 1, y: 1, z: 0 },
        atoms: [
          ...stereoLabels.map((stereoLabel, x) => ({ label: 'C', location: [x, 0, 0], stereoLabel })),
          { label: 'R#', location: [9, 0, 0] },
        ],
      },
    });
    const editor = { structureDef: {}, _structureDef: { editor: { indigo: { convert: async () => ({ struct }) } } } };
    const list = `${stereoLabels.length}/2/1.00-2.00`;
    await prepareKetcherData(editor, ['', '', '', 'M  END', POLYMERS_LINE, list, '$$$$'].join('\n'));
    assert.strictEqual('stereoFlagPosition' in saved.mol0, false);
    return saved.mol0.atoms.slice(0, -1).map((atom) => atom.stereoLabel);
  };

  it('keeps racemic and relative stereo, which are lost as absolute without their label', async () => {
    assert.deepStrictEqual(await stereoLabelsAfterOpening('&1', 'or1', '&2'), ['&1', 'or1', '&2']);
  });

  it('removes abs, which is the default without a label', async () => {
    assert.deepStrictEqual(await stereoLabelsAfterOpening('abs', '&1'), [undefined, '&1']);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// R-group numbers. Ketcher keeps an R# with a group number (M  RGP) as rg-label with $refs and
// writes no definition node for it; Indigo accepts that. Only an R# without a number is refused.
// ─────────────────────────────────────────────────────────────────────────────

const numberedR = { type: 'rg-label', location: [1, 0, 0], $refs: ['rg-1'] };
const bareR = { type: 'rg-label', location: [2, 0, 0] };
const bareRWithEmptyRefs = { type: 'rg-label', location: [3, 0, 0], $refs: [] };

describe('InitializeAndParseKetcher — sanitizeRgLabelAtoms', () => {
  const sanitizedAtoms = (...atoms) => sanitizeRgLabelAtoms({
    root: { nodes: [{ $ref: 'mol0' }] },
    mol0: { type: 'molecule', atoms: [{ label: 'C', location: [0, 0, 0] }, ...atoms] },
  }).mol0.atoms.slice(1);

  it('keeps the group number of an R# that has one', () => {
    assert.deepStrictEqual(sanitizedAtoms(numberedR), [numberedR]);
  });

  it('turns an R# without a group number into a plain R# label', () => {
    assert.deepStrictEqual(sanitizedAtoms(bareR, bareRWithEmptyRefs), [
      { label: 'R#', location: [2, 0, 0] },
      { label: 'R#', location: [3, 0, 0] },
    ]);
  });
});

describe('InitializeAndParseKetcher — prepareKetcherData with R-group numbers', () => {
  afterEach(() => {
    sinon.restore();
    storedPolymersListLineSetter(null);
  });

  it('keeps the group number when a drawing with shapes is opened', async () => {
    let saved;
    sinon.stub(canvasOperations, 'saveMoveCanvas').callsFake(async (_editor, data) => { saved = data; });
    sinon.stub(canvasOperations, 'centerPositionCanvas').resolves();
    sinon.stub(ShapeImages, 'fetchSurfaceChemistryImageData').resolves(null);
    const struct = JSON.stringify({
      root: { nodes: [{ $ref: 'mol0' }] },
      mol0: { type: 'molecule', atoms: [numberedR, bareR, { label: 'R#', location: [9, 0, 0] }] },
    });
    const editor = { structureDef: {}, _structureDef: { editor: { indigo: { convert: async () => ({ struct }) } } } };
    await prepareKetcherData(editor, ['', '', '', 'M  END', POLYMERS_LINE, '2/2/1.00-2.00', '$$$$'].join('\n'));
    assert.deepStrictEqual(saved.mol0.atoms.slice(0, 2), [numberedR, { label: 'R#', location: [2, 0, 0] }]);
  });
});

// Shapes saved before their pictures were cropped keep a box with other proportions than the picture; Ketcher would
// stretch the picture into it.
describe('InitializeAndParseKetcher — templateWithBoundingBox keeps the proportions of the picture', () => {
  // Support Mono (31) is 0.78 x 2 in the catalogue; it was 2 x 2 before. A surface (96) is stretched on purpose.
  const catalogue = { 31: [0.78, 2], 95: [1, 1], 96: [1, 2] };
  const box = async (id, size) => {
    const { boundingBox } = await templateWithBoundingBox(id, [5, 6, 0], size);
    return [boundingBox.height, boundingBox.width];
  };

  beforeEach(() => {
    sinon.stub(ShapeImages, 'fetchSurfaceChemistryImageData').callsFake(async (id) => {
      const [height, width] = catalogue[id];
      return { type: 'image', boundingBox: { height, width, x: 0, y: 0, z: 0 } };
    });
    sinon.stub(ShapeImages, 'templateKeepsProportions').callsFake((id) => Number(id) === 31);
  });

  afterEach(() => {
    sinon.restore();
  });

  it('fits the picture into a box saved with the size it had before', async () => {
    assert.deepStrictEqual(await box(31, '2.00-2.00'), [0.78, 2]);
  });

  it('fits it into a box that is narrower than the picture', async () => {
    assert.deepStrictEqual(await box(31, '2.00-1.00'), [0.39, 1]);
  });

  it('keeps a box with the proportions of the picture, also when it was resized', async () => {
    assert.deepStrictEqual(
      [await box(31, '0.78-2.00'), await box(31, '1.56-4.00'), await box(95, '1.00-1.00')],
      [[0.78, 2], [1.56, 4], [1, 1]],
    );
  });

  it('keeps the saved box of a template whose picture is stretched, such as a surface', async () => {
    assert.deepStrictEqual(await box(96, '1.00-4.00'), [1, 4]);
  });

  it('uses the catalogue size without a saved size, at the atom', async () => {
    const template = await templateWithBoundingBox(31, [5, 6, 0]);
    assert.deepStrictEqual(template.boundingBox, { height: 0.78, width: 2, x: 5, y: 6, z: 0 });
  });
});
