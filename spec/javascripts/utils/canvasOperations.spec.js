/* eslint-disable no-undef */
import assert from 'assert';
import { describe, it } from 'mocha';
import {
  ctabLinesOnly,
  findSurvivingTextNodes,
  replaceAtomSymbolAWithRHashInAtomBlock,
} from 'src/utilities/ketcherSurfaceChemistry/canvasOperations';

const SAMPLE_MOLFILE = `
  Ketcher 11012415072D 1   1.00000     0.00000     0

  2  1  0     0  0            999 V2000
   13.5749   -3.9000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
   14.4410   -3.9000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0     0  0
M  END
> <PolymersList>
0/t_01_0/R/1
$$$$`;

describe('ctabLinesOnly', () => {
  it('returns lines up to and including M  END, excluding PolymersList block', () => {
    const result = ctabLinesOnly(SAMPLE_MOLFILE);
    const joined = result.join('\n');
    assert.ok(joined.includes('M  END'), 'Result should include M  END');
    assert.ok(!joined.includes('PolymersList'), 'Result must not include PolymersList block');
    assert.ok(!joined.includes('$$$$'), 'Result must not include $$$$ terminator');
  });

  it('includes the M  END line itself', () => {
    const result = ctabLinesOnly(SAMPLE_MOLFILE);
    assert.ok(result[result.length - 1].trim().startsWith('M'), 'Last line should be the M  END line');
  });

  it('returns all lines when no M  END is present', () => {
    const molfileNoEnd = 'line1\nline2\nline3';
    const result = ctabLinesOnly(molfileNoEnd);
    assert.strictEqual(result.length, 3, 'Should return all lines when M  END is absent');
  });

  it('returns empty array for null input', () => {
    const result = ctabLinesOnly(null);
    assert.deepStrictEqual(result, [], 'null input should return empty array');
  });

  it('returns empty array for undefined input', () => {
    const result = ctabLinesOnly(undefined);
    assert.deepStrictEqual(result, [], 'undefined input should return empty array');
  });

  it('returns empty array for non-string input', () => {
    const result = ctabLinesOnly(42);
    assert.deepStrictEqual(result, [], 'non-string input should return empty array');
  });

  it('handles molfile where M  END is the last line', () => {
    const simple = 'header\natoms\nM  END';
    const result = ctabLinesOnly(simple);
    assert.strictEqual(result[result.length - 1], 'M  END', 'M  END should be last line');
    assert.strictEqual(result.length, 3, 'Should include all 3 lines');
  });
});

// Ketcher's V2000 export: empty name line, program line, empty comment line, counts line.
// The first atom is a surface-chemistry bead placeholder (A).
const BEAD_MOLFILE = [
  '',
  '  Ketcher 12152613002D 1   1.00000     0.00000     0',
  '',
  '  2  1  0     0  0            999 V2000',
  '    0.0000    0.0000    0.0000 A   0  0  0  0  0  0  0  0  0  0  0  0',
  '    1.0000    0.0000    0.0000 A   0  0  0  0  0  0  0  0  0  0  0  0',
  '  1  2  1  0     0  0',
  'M  END',
  '> <PolymersList>',
  '0/95/1.00-1.00',
  '$$$$',
].join('\n');

describe('ctabLinesOnly with a real Ketcher V2000 header', () => {
  it('keeps the empty molecule-name line so the header stays 4 lines', () => {
    const result = ctabLinesOnly(BEAD_MOLFILE);
    assert.strictEqual(result[0], '', 'empty molecule-name line must be kept');
    assert.match(result[3], /V2000$/, 'counts line must stay at index 3');
    assert.match(result[4], / A /, 'first atom must stay at index 4');
  });

  it('lets the save path turn every bead, including the first, into R#', () => {
    const lines = replaceAtomSymbolAWithRHashInAtomBlock(ctabLinesOnly(BEAD_MOLFILE));
    const atomLines = lines.slice(4, 6);
    atomLines.forEach((line, i) => {
      assert.match(line, / R# /, `atom ${i + 1} must be R#`);
      assert.doesNotMatch(line, / A /, `atom ${i + 1} must not stay A`);
    });
  });
});

// A label as the app keeps it in textList: Draft.js content with a block key.
const draftLabel = (key, text, position = { x: 0, y: 0, z: 0 }) => ({
  type: 'text',
  data: {
    content: JSON.stringify({
      blocks: [{ key, text, type: 'unstyled', depth: 0, inlineStyleRanges: [], entityRanges: [], data: {} }],
      entityMap: {},
    }),
    position,
  },
});

// A label as Ketcher 3.18+ holds it internally: Lexical JSON, with no Draft key. Its position
// has the y axis flipped relative to the KET/textList position.
const lexicalEntity = (text, position = undefined) => ({
  position,
  content: JSON.stringify({
    root: {
      type: 'root',
      children: [{ type: 'paragraph', children: [{ type: 'text', text, format: 0, style: '', version: 1 }], version: 1 }],
      version: 1,
    },
  }),
});

const draftEntity = (key, text) => ({ content: draftLabel(key, text).data.content });

// Ketcher's struct().texts is a Map-like pool keyed by entity id.
const ketcherTexts = (...entities) => new Map(entities.map((entity, id) => [id, entity]));

const labelKeys = (nodes) => nodes.map((node) => JSON.parse(node.data.content).blocks[0].key);

describe('findSurvivingTextNodes', () => {
  const pt = draftLabel('ptkey', 'Pt');
  const al = draftLabel('alkey', 'Al2O3');

  it('drops only the deleted label when Ketcher reports the rest as Lexical', () => {
    const surviving = findSurvivingTextNodes([pt, al], ketcherTexts(lexicalEntity('Pt')));
    assert.deepStrictEqual(labelKeys(surviving), ['ptkey']);
  });

  it('still matches labels by Draft key', () => {
    const surviving = findSurvivingTextNodes([pt, al], ketcherTexts(draftEntity('alkey', 'Al2O3')));
    assert.deepStrictEqual(labelKeys(surviving), ['alkey']);
  });

  it('keeps one of two identical labels when only one is left on the canvas', () => {
    const secondPt = draftLabel('pt2key', 'Pt');
    const surviving = findSurvivingTextNodes([pt, secondPt], ketcherTexts(lexicalEntity('Pt')));
    assert.strictEqual(surviving.length, 1);
  });

  it('keeps the identical label that is still on the canvas, matched by position', () => {
    const left = draftLabel('leftkey', 'Pt', { x: 2, y: -3, z: 0 });
    const right = draftLabel('rightkey', 'Pt', { x: 22, y: -7, z: 0 });
    const surviving = findSurvivingTextNodes([left, right], ketcherTexts(lexicalEntity('Pt', { x: 22, y: 7, z: 0 })));
    assert.deepStrictEqual(labelKeys(surviving), ['rightkey']);
  });

  it('picks the nearest identical label when the stored position is slightly stale', () => {
    const left = draftLabel('leftkey', 'Pt', { x: 2, y: -3, z: 0 });
    const right = draftLabel('rightkey', 'Pt', { x: 22, y: -7, z: 0 });
    const surviving = findSurvivingTextNodes([left, right], ketcherTexts(lexicalEntity('Pt', { x: 21.4, y: 7.5, z: 0 })));
    assert.deepStrictEqual(labelKeys(surviving), ['rightkey']);
  });

  it('keeps nothing once the last label is deleted', () => {
    assert.deepStrictEqual(findSurvivingTextNodes([pt], ketcherTexts()), []);
  });
});
