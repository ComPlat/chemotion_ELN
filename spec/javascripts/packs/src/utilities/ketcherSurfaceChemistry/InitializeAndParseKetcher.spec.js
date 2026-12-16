/* eslint-disable no-undef */
import assert from 'assert';
import sinon from 'sinon';
import { describe, it, afterEach } from 'mocha';
import {
  hasKetcherData,
  extractPolymerTagFromAliases,
  parsePolymerEntryByAtomIndex,
  prepareKetcherData,
  mergeKetWithPasted,
  reindexPastedTextNodes,
} from 'src/utilities/ketcherSurfaceChemistry/InitializeAndParseKetcher';
import {
  textList,
  textListSetter,
  textNodeStruct,
  textNodeStructSetter,
  storedPolymersListLineSetter,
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
// prepareKetcherData — paste
// ─────────────────────────────────────────────────────────────────────────────

const PLAIN_MOLFILE = [
  '',
  '  Ketcher 12162612002D 1   1.00000     0.00000     0',
  '',
  '  1  0  0  0  0  0  0  0  0  0999 V2000',
  '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
  'M  END',
].join('\n');

const EMPTY_KET = { root: { nodes: [] } };

// Just enough of the Ketcher editor for the paste path to convert and apply a structure.
const pasteEditor = () => {
  const ketcher = {
    indigo: { convert: sinon.stub().resolves({ struct: JSON.stringify(EMPTY_KET) }) },
    getKet: sinon.stub().resolves(JSON.stringify(EMPTY_KET)),
    setMolecule: sinon.stub().resolves(),
    editor: { struct: () => ({ atoms: new Map(), texts: new Map() }) },
  };
  return { structureDef: { editor: ketcher }, _structureDef: { editor: ketcher } };
};

describe('InitializeAndParseKetcher — prepareKetcherData on paste', () => {
  const canvasLabel = {
    type: 'text',
    data: { content: JSON.stringify({ blocks: [{ key: 'ptkey', text: 'Pt' }], entityMap: {} }) },
  };

  afterEach(() => {
    sinon.restore();
    textListSetter([]);
    textNodeStructSetter({});
    storedPolymersListLineSetter(null);
  });

  it('applies the paste and keeps the labels already on the canvas', async () => {
    textListSetter([canvasLabel]);
    textNodeStructSetter({ t_1_0: 'ptkey' });
    const errorSpy = sinon.stub(console, 'error');

    await prepareKetcherData(pasteEditor(), PLAIN_MOLFILE, { isPaste: true });

    const preparing = errorSpy.getCalls().filter((call) => String(call.args[0]).includes('Error preparing Ketcher data'));
    assert.deepStrictEqual(preparing.map((call) => call.args[1]), []);
    assert.deepStrictEqual(textList, [canvasLabel]);
    assert.deepStrictEqual(textNodeStruct, { t_1_0: 'ptkey' });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Paste merge: a labelled 3-bead structure pasted onto a labelled 3-bead canvas
// ─────────────────────────────────────────────────────────────────────────────

const bead = (alias) => ({ label: 'R#', alias, location: [0, 0, 0] });
const image = (tag) => ({ type: 'image', format: 'image/svg+xml', boundingBox: { x: 0, y: 0, width: 1, height: 1 }, data: tag });
const aliasesOf = (ket) => ket.root.nodes
  .filter((n) => n.$ref)
  .flatMap((n) => ket[n.$ref].atoms.map((a) => a.alias).filter(Boolean));

// Current canvas: three beads already named t_1_0, t_2_1, t_2_2 with their images.
const currentCanvas = () => ({
  root: { nodes: [{ $ref: 'mol0' }, { $ref: 'mol1' }, { $ref: 'mol2' }, image('c0'), image('c1'), image('c2')] },
  mol0: { type: 'molecule', atoms: [bead('t_1_0'), { label: 'O', location: [1, 1, 0] }] },
  mol1: { type: 'molecule', atoms: [bead('t_2_1')] },
  mol2: { type: 'molecule', atoms: [bead('t_2_2')] },
});

// Pasted structure after addPolymerTags: its own beads numbered from 0 and its own images.
const taggedPaste = () => ({
  root: { nodes: [{ $ref: 'mol0' }, { $ref: 'mol1' }, { $ref: 'mol2' }, image('p0'), image('p1'), image('p2')] },
  mol0: { type: 'molecule', atoms: [bead('t_1_0'), { label: 'O', location: [1, 1, 0] }] },
  mol1: { type: 'molecule', atoms: [bead('t_2_1')] },
  mol2: { type: 'molecule', atoms: [bead('t_2_2')] },
});

describe('InitializeAndParseKetcher — mergeKetWithPasted', () => {
  it('keeps the canvas beads as they are and numbers the pasted beads after them', () => {
    const merged = mergeKetWithPasted(currentCanvas(), taggedPaste(), 3);
    assert.deepStrictEqual(aliasesOf(merged), ['t_1_0', 't_2_1', 't_2_2', 't_1_3', 't_2_4', 't_2_5']);
  });

  it('keeps one image per bead: the canvas images, then the pasted images in bead order', () => {
    const merged = mergeKetWithPasted(currentCanvas(), taggedPaste(), 3);
    const images = merged.root.nodes.filter((n) => n.type === 'image').map((n) => n.data);
    assert.deepStrictEqual(images, ['c0', 'c1', 'c2', 'p0', 'p1', 'p2']);
  });

  it('numbers pasted beads in order even when tagging did not start them at 0', () => {
    const paste = taggedPaste();
    paste.mol0.atoms[0].alias = 't_1_7';
    paste.mol1.atoms[0].alias = 't_2_8';
    paste.mol2.atoms[0].alias = 't_2_9';
    const merged = mergeKetWithPasted(currentCanvas(), paste, 3);
    assert.deepStrictEqual(aliasesOf(merged).slice(3), ['t_1_3', 't_2_4', 't_2_5']);
  });
});

describe('InitializeAndParseKetcher — reindexPastedTextNodes', () => {
  const draft = (key, text) => JSON.stringify({ blocks: [{ key, text, type: 'unstyled' }], entityMap: {} });
  const ket2 = (text) => JSON.stringify({ paragraphs: [{ parts: [{ text }] }], indent: 0 });
  const line = `2#6e5w69#t_2_2#${draft('6e5w69', 'Pt')}`;
  const meta = { '6e5w69': draft('6e5w69', 'Pt') };

  it('moves the pasted label to the pasted bead, by position and by alias', () => {
    const { lines } = reindexPastedTextNodes([line], meta, 3, () => 'newkey');
    const [position, , alias] = lines[0].split('#');
    assert.strictEqual(position, '5');
    assert.strictEqual(alias, 't_2_5');
  });

  it('gives the pasted label a new key everywhere it appears', () => {
    const { lines, meta: newMeta } = reindexPastedTextNodes([line], meta, 3, () => 'newkey');
    const parts = lines[0].split('#');
    assert.strictEqual(parts[1], 'newkey');
    assert.strictEqual(JSON.parse(parts.slice(3).join('#')).blocks[0].key, 'newkey');
    assert.strictEqual(JSON.parse(newMeta.newkey).blocks[0].key, 'newkey');
    assert.strictEqual(JSON.parse(newMeta.newkey).blocks[0].text, 'Pt');
  });

  it('leaves lines alone on an empty canvas but still renews the keys', () => {
    const { lines } = reindexPastedTextNodes([line], meta, 0, () => 'newkey');
    assert.match(lines[0], /^2#newkey#t_2_2#/);
  });

  it('reindexes KET 2.0 TextNode lines without inventing a Draft.js key', () => {
    const ketLine = `1#t_61_1#${ket2('Pd')}`;
    const { lines } = reindexPastedTextNodes([ketLine], {}, 3);
    const [position, alias, content] = lines[0].split('#');
    assert.strictEqual(position, '4');
    assert.strictEqual(alias, 't_61_4');
    assert.strictEqual(JSON.parse(content).paragraphs[0].parts[0].text, 'Pd');
  });
});
