import { describe, it } from 'mocha';
import assert from 'assert';

import { parseTextNodeLine } from '../../../app/javascript/src/utilities/ketcherSurfaceChemistry/textNodeLine';

const draft = (key, text) => JSON.stringify({ blocks: [{ key, text, type: 'unstyled' }], entityMap: {} });
const ket2 = (...texts) => JSON.stringify({ paragraphs: [{ parts: texts.map((text) => ({ text })) }], indent: 0 });

describe('parseTextNodeLine — reads both TextNode line formats', () => {
  it('reads the Draft.js format "position#key#alias#content"', () => {
    const line = `2#6e5w69#t_2_2#${draft('6e5w69', 'Pt')}`;
    assert.deepStrictEqual(parseTextNodeLine(line), {
      format: 'draft', position: 2, key: '6e5w69', alias: 't_2_2', content: draft('6e5w69', 'Pt'), text: 'Pt',
    });
  });

  it('reads the KET 2.0 format "position#alias#content", which has no key', () => {
    const line = `5#t_61_5#${ket2('Pd', 'O')}`;
    assert.deepStrictEqual(parseTextNodeLine(line), {
      format: 'ket2', position: 5, key: null, alias: 't_61_5', content: ket2('Pd', 'O'), text: 'PdO',
    });
  });

  it('keeps a "#" that is part of the label text', () => {
    const line = `0#k1#t_1_0#${draft('k1', 'Pt#1')}`;
    assert.strictEqual(parseTextNodeLine(line).text, 'Pt#1');
  });

  it('takes plain-text content as the label', () => {
    assert.strictEqual(parseTextNodeLine('0#k1#t_1_0#Pt on SiO2').text, 'Pt on SiO2');
  });

  it('gives null for lines that are not labels', () => {
    assert.strictEqual(parseTextNodeLine(''), null);
    assert.strictEqual(parseTextNodeLine('no separators here'), null);
    assert.strictEqual(parseTextNodeLine('0#k1#t_1_0'), null);
  });
});
