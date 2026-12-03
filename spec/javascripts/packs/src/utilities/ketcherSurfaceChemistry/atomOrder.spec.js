/* eslint-disable no-undef */
import assert from 'assert';
import { describe, it } from 'mocha';
import { matchKetAtomOrder } from 'src/utilities/ketcherSurfaceChemistry/atomOrder';

const coord = (n) => n.toFixed(4).padStart(10);
const pad = (n) => String(n).padStart(3);

// atoms: [symbol, x, y]; bonds: [from, to] with 1-based atom numbers.
const v2000 = (atoms, bonds, header = ['', '  test', '']) => [
  ...header,
  `${pad(atoms.length)}${pad(bonds.length)}  0  0  0  0  0  0  0  0999 V2000`,
  ...atoms.map(([el, x, y]) => `${coord(x)}${coord(y)}${coord(0)} ${el.padEnd(3)} 0  0`),
  ...bonds.map(([a, b]) => `${pad(a)}${pad(b)}  1  0`),
  'M  END',
].join('\n');

// Atom ids start at 10, and every bond row is split over two lines.
const v3000 = (atoms, bonds) => [
  '', '  test', '', '  0  0  0     0  0            999 V3000',
  'M  V30 BEGIN CTAB', `M  V30 COUNTS ${atoms.length} ${bonds.length} 0 0 0`,
  'M  V30 BEGIN ATOM',
  ...atoms.map(([el, x, y], i) => `M  V30 ${i + 10} ${el} ${x} ${y} 0 0`),
  'M  V30 END ATOM',
  'M  V30 BEGIN BOND',
  ...bonds.flatMap(([a, b], i) => [`M  V30 ${i + 1} 1 -`, `M  V30 ${a + 9} ${b + 9}`]),
  'M  V30 END BOND', 'M  V30 END CTAB', 'M  END',
].join('\n');

// One list of [label, x, y] per molecule, in the order of the ket file.
const ketOf = (...molecules) => molecules.reduce((ket, atoms, i) => {
  ket.root.nodes.push({ $ref: `mol${i}` });
  ket[`mol${i}`] = { type: 'molecule', atoms: atoms.map(([label, x, y]) => ({ label, location: [x, y, 0] })) };
  return ket;
}, { root: { nodes: [] } });

// Three shapes, bond between the first and the last. Indigo returns the first and the last as mol0.
const [a, b, c] = [['R#', 0, 0], ['R#', 6, 0], ['R#', 0, -3]];
const shapes = [a, b, c];
const shapesKet = () => ketOf([a, c], [b]);

describe('atomOrder — matchKetAtomOrder', () => {
  it('moves entries to the atoms they belong to', () => {
    const { polymerTag } = matchKetAtomOrder(
      v2000(shapes, [[1, 3]]),
      shapesKet(),
      '0/2/1.00-2.00 1/61/1.50-1.50 2/93/1.00-3.00',
      []
    );
    assert.strictEqual(polymerTag, '0/2/1.00-2.00 1/93/1.00-3.00 2/61/1.50-1.50');
  });

  it('keeps labels on their shapes', () => {
    const { textNodes } = matchKetAtomOrder(
      v2000(shapes, [[1, 3]]),
      shapesKet(),
      '0/2/1.00-2.00 1/61/1.50-1.50 2/93/1.00-3.00',
      ['0#k0#t_2_0#first', '1#k1#t_61_1#free #t_61_1', '2#k2#t_93_2#{"blocks":[{"text":"last"}]}']
    );
    assert.deepStrictEqual(textNodes, [
      '0#k0#t_2_0#first',
      '1#k1#t_61_2#free #t_61_1',
      '2#k2#t_93_1#{"blocks":[{"text":"last"}]}',
    ]);
  });

  it('reads V3000 files (own atom ids, split rows)', () => {
    const { polymerTag } = matchKetAtomOrder(
      v3000(shapes, [[1, 3]]),
      shapesKet(),
      '0/2/1.00-2.00 1/61/1.50-1.50 2/93/1.00-3.00',
      []
    );
    assert.strictEqual(polymerTag, '0/2/1.00-2.00 1/93/1.00-3.00 2/61/1.50-1.50');
  });

  it('handles shapes bonded to atoms of a molecule (atom positions as returned by Indigo)', () => {
    const atoms = [
      ['R#', 21.6938, -4.5575], ['C', 22.6688, -5.5485], ['N', 25.0748, -6.958],
      ['R#', 8.9562, -4.3425], ['R#', 20.1688, -5.0485],
    ];
    const ket = ketOf(
      [
        ['R#', 21.69379997253418, -4.557499885559082], ['C', 22.668800354003906, -5.548500061035156],
        ['N', 25.074800491333008, -6.958000183105469], ['R#', 20.168800354003906, -5.048500061035156],
      ],
      [['R#', 8.956199645996094, -4.34250020980835]]
    );
    const result = matchKetAtomOrder(
      v2000(atoms, [[1, 2], [2, 3], [5, 2]]),
      ket,
      '0/1/1.00-2.00 3/54/1.00-2.00 4/2/1.00-2.00',
      ['1#k1#t_54_1#free', '2#k2#t_2_2#TiO2']
    );
    assert.strictEqual(result.polymerTag, '0/1/1.00-2.00 3/2/1.00-2.00 4/54/1.00-2.00');
    assert.deepStrictEqual(result.textNodes, ['1#k1#t_54_2#free', '2#k2#t_2_1#TiO2']);
  });

  it('handles labels when the list is not sorted by atom', () => {
    const result = matchKetAtomOrder(
      v2000(shapes, [[1, 3]]),
      shapesKet(),
      '2/93/1.00-3.00 0/2/1.00-2.00 1/61/1.50-1.50',
      ['2#k2#t_93_2#last']
    );
    assert.strictEqual(result.polymerTag, '0/2/1.00-2.00 1/93/1.00-3.00 2/61/1.50-1.50');
    assert.deepStrictEqual(result.textNodes, ['2#k2#t_93_1#last']);
  });

  it('keeps the surface suffix and moves old entries that name their atom', () => {
    const molfile = v2000(shapes, [[1, 3]]);
    assert.strictEqual(matchKetAtomOrder(molfile, shapesKet(), '0 1s 2', []).polymerTag, '0 1 2s');
    assert.strictEqual(
      matchKetAtomOrder(molfile, shapesKet(), '0s/1.00-2.00 1/61/1.00-1.00 2/93/1.00-3.00', []).polymerTag,
      '0s/1.00-2.00 1/93/1.00-3.00 2/61/1.00-1.00'
    );
  });

  it('reorders lists that are used in order (repeated indices) without changing the entries', () => {
    const { polymerTag } = matchKetAtomOrder(
      v2000(shapes, [[1, 3]]),
      shapesKet(),
      '0/2/1.00-2.00 0/61/1.50-1.50 0/93/1.00-3.00',
      []
    );
    assert.strictEqual(polymerTag, '0/2/1.00-2.00 0/93/1.00-3.00 0/61/1.50-1.50');
  });

  it('accepts molfiles with a short header and CRLF line ends', () => {
    const molfile = v2000(shapes, [[1, 3]], ['', '  test']).replace(/\n/g, '\r\n');
    const { polymerTag } = matchKetAtomOrder(molfile, shapesKet(), '0/2/1-2 1/61/1-1 2/93/1-3', []);
    assert.strictEqual(polymerTag, '0/2/1-2 1/93/1-3 2/61/1-1');
  });

  describe('changes nothing', () => {
    const tag = '0/2/1.00-2.00 1/61/1.50-1.50 2/93/1.00-3.00';
    const text = ['1#k1#t_61_1#free', 'not a text node'];
    const assertUnchanged = (molfile, ket, list = tag) => {
      const result = matchKetAtomOrder(molfile, ket, list, text);
      assert.strictEqual(result.polymerTag, list);
      assert.strictEqual(result.textNodes, text);
    };

    it('when the order is already the same', () => {
      assertUnchanged(v2000(shapes, [[1, 2]]), ketOf([a, b], [c]));
    });

    it('when the ket file has other atoms or another order than expected', () => {
      assertUnchanged(v2000(shapes, [[1, 3]]), ketOf([a, c]));
      assertUnchanged(v2000(shapes, [[1, 3]]), ketOf([a, b], [c]));
      assertUnchanged(v2000(shapes, [[1, 3]]), ketOf([a, ['R#', 0, -4]], [b]));
    });

    it('when an entry does not point to a shape atom, or their number differs in an ordered list', () => {
      assertUnchanged(v2000(shapes, [[1, 3]]), shapesKet(), '0/2/1.00-2.00 7/61/1.50-1.50');
      assertUnchanged(v2000(shapes, [[1, 3]]), shapesKet(), '0/2/1.00-2.00 0/61/1.50-1.50');
    });

    it('when there is no list or the input cannot be read', () => {
      assertUnchanged(v2000(shapes, [[1, 3]]), shapesKet(), null);
      assertUnchanged('', shapesKet());
      assertUnchanged(null, shapesKet());
      assertUnchanged('no molfile', shapesKet());
      assertUnchanged(v2000(shapes, [[1, 9]]), shapesKet());
      assertUnchanged(v2000(shapes, [[1, 3]]), null);
      assertUnchanged(v2000(shapes, [[1, 3]]), { root: {} });
    });
  });
});

// Ketcher keeps a MUL group collapsed: the copies of the repeat unit (the group's atoms that are not its
// parent atoms) are not ket atoms, so every atom after them moves up in the ket file.
describe('atomOrder — matchKetAtomOrder with a MUL group', () => {
  // N - C - C(copy) - C - R#; MUL x2 on atoms 2 and 3 with atom 2 as the repeat unit; the shape is atom 5.
  const atoms = [['N', 0, 0], ['C', 1, 0], ['C', 1.5, 0.866], ['C', 2.5, 0.866], ['R#', 3.5, 0.866]];
  const bonds = [[1, 2], [2, 3], [3, 4], [4, 5]];
  const withProps = (molfile, props) => molfile.replace('M  END', [...props, 'M  END'].join('\n'));
  const MUL = ['M  STY  1   1 MUL', 'M  SLB  1   1   1', 'M  SAL   1  2   2   3', 'M  SPA   1  1   2', 'M  SMT   1 2'];
  const ket = () => ketOf([atoms[0], atoms[1], atoms[3], atoms[4]]);

  it('moves a V2000 entry past the copy atoms', () => {
    const { polymerTag } = matchKetAtomOrder(withProps(v2000(atoms, bonds), MUL), ket(), '4/95/1.00-1.00', []);
    assert.strictEqual(polymerTag, '3/95/1.00-1.00');
  });

  it('moves a V3000 entry past the copy atoms', () => {
    const molfile = v3000(atoms, bonds).replace('M  V30 END CTAB', [
      'M  V30 BEGIN SGROUP', 'M  V30 1 MUL 1 ATOMS=(2 11 12) PATOMS=(1 11) MULT=2', 'M  V30 END SGROUP', 'M  V30 END CTAB',
    ].join('\n'));
    const { polymerTag } = matchKetAtomOrder(molfile, ket(), '4/95/1.00-1.00', []);
    assert.strictEqual(polymerTag, '3/95/1.00-1.00');
  });

  it('keeps an entry before the copy atoms', () => {
    const first = [['R#', -1, 0], ...atoms.slice(0, 4)];
    const molfile = withProps(v2000(first, [[1, 2], [2, 3], [3, 4], [4, 5]]),
      ['M  STY  1   1 MUL', 'M  SAL   1  2   3   4', 'M  SPA   1  1   3', 'M  SMT   1 2']);
    const { polymerTag } = matchKetAtomOrder(molfile, ketOf([first[0], first[1], first[2], first[4]]), '0/95/1.00-1.00', []);
    assert.strictEqual(polymerTag, '0/95/1.00-1.00');
  });

  it('leaves the list alone when the ket file still has the copy atoms', () => {
    const { polymerTag } = matchKetAtomOrder(withProps(v2000(atoms, bonds), MUL), ketOf(atoms), '4/95/1.00-1.00', []);
    assert.strictEqual(polymerTag, '4/95/1.00-1.00');
  });
});
