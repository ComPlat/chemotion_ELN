import { KET_TAGS, ALIAS_PATTERNS } from 'src/utilities/ketcherSurfaceChemistry/constants';

// Ket coordinates are the molfile's, apart from float rounding.
const COORDINATE_TOLERANCE = 0.01;
const COUNTS_LINE = /V([23])000\s*$/;

// Atom positions ([x, y]) and bonds (pairs of 0-based atom indices) of a V2000 connection table.
const parseV2000 = (lines, countsIndex) => {
  const atomCount = Number(lines[countsIndex].slice(0, 3));
  const bondCount = Number(lines[countsIndex].slice(3, 6));
  const firstBond = countsIndex + 1 + atomCount;
  return {
    atoms: lines.slice(countsIndex + 1, firstBond)
      .map((line) => [Number(line.slice(0, 10)), Number(line.slice(10, 20))]),
    bonds: lines.slice(firstBond, firstBond + bondCount)
      .map((line) => [Number(line.slice(0, 3)) - 1, Number(line.slice(3, 6)) - 1]),
  };
};

// The same for V3000, where a row can continue on the next line and atoms have their own ids.
const parseV3000 = (lines) => {
  const rows = lines
    .filter((line) => line.startsWith('M  V30 '))
    .map((line) => line.slice(7))
    .join('\n')
    .replace(/-\n/g, '')
    .split('\n')
    .map((row) => row.trim().split(/\s+/));
  const section = (name) => {
    const start = rows.findIndex((row) => row[0] === 'BEGIN' && row[1] === name);
    const end = rows.findIndex((row) => row[0] === 'END' && row[1] === name);
    return start < 0 ? [] : rows.slice(start + 1, end);
  };
  const atomRows = section('ATOM');
  const indexById = new Map(atomRows.map((row, index) => [row[0], index]));
  return {
    atoms: atomRows.map((row) => [Number(row[2]), Number(row[3])]),
    bonds: section('BOND').map((row) => [indexById.get(row[2]), indexById.get(row[3])]),
  };
};

const parseMolfile = (molfile) => {
  const lines = (molfile || '').split(/\r\n|\r|\n/);
  const countsIndex = lines.findIndex((line) => COUNTS_LINE.test(line));
  if (countsIndex < 0) return null;
  const isV3000 = COUNTS_LINE.exec(lines[countsIndex])[1] === '3';
  const { atoms, bonds } = isV3000 ? parseV3000(lines) : parseV2000(lines, countsIndex);
  const isValid = atoms.length > 0
    && atoms.every((position) => position.every(Number.isFinite))
    && bonds.every((bond) => bond.every((index) => index >= 0 && index < atoms.length));
  return isValid ? { atoms, bonds } : null;
};

// Molfile atom indices in the order Indigo writes them to ket: one molecule per group of connected
// atoms, groups by their first atom, and the molfile order inside a group.
const groupConnectedAtoms = ({ atoms, bonds }) => {
  const parent = atoms.map((_, index) => index);
  const root = (index) => {
    let current = index;
    while (parent[current] !== current) current = parent[current];
    return current;
  };
  bonds.forEach(([from, to]) => { parent[root(from)] = root(to); });
  const groups = new Map();
  atoms.forEach((_, index) => {
    const key = root(index);
    groups.set(key, [...(groups.get(key) || []), index]);
  });
  return [...groups.values()].flat();
};

// Same atoms that addingPolymersToKetcher accepts as shapes.
const isShapeAtom = (atom) => atom.type === KET_TAGS.rgLabel
  || [KET_TAGS.inspiredLabel, KET_TAGS.RGroupTag, 'R'].includes(atom.label)
  || ALIAS_PATTERNS.threeParts.test(atom.alias);

// Molfile atom index of every list entry, or null when the list does not fit the shape atoms.
const entryAtoms = (entries, shapeAtoms) => {
  const named = entries.map((entry) => (/^\d+(?=s|\/|$)/.test(entry) ? parseInt(entry, 10) : null));
  if (!named.includes(null) && new Set(named).size === named.length) {
    return named.every((index) => shapeAtoms.includes(index)) ? named : null;
  }
  // Missing or repeated indices: the entries are used in order.
  return entries.length === shapeAtoms.length ? shapeAtoms : null;
};

const ketAtomsOf = (ket) => (ket?.root?.nodes || []).flatMap((node) => ket[node?.$ref]?.atoms || []);

/**
 * The ket atom index of every PolymersList entry, or null when the list does not fit the shape atoms.
 *
 * @param {string[]} entries - PolymersList entries, already in ket order (see matchKetAtomOrder)
 * @param {Object} ket - the structure the list belongs to
 * @returns {number[]|null}
 */
const findEntryAtoms = (entries, ket) => {
  const shapeAtoms = ketAtomsOf(ket).flatMap((atom, index) => (isShapeAtom(atom) ? [index] : []));
  return entryAtoms(entries, shapeAtoms);
};

/**
 * Indigo groups connected atoms when it converts a molfile to ket, so atoms can end up at another
 * position than in the molfile. PolymersList entries and text node aliases count atoms and shapes
 * in molfile order; this moves them to the ket order.
 * Returns the input unchanged when both orders are the same, or when the atom positions show that
 * the ket file is not ordered as expected.
 *
 * @param {string} molfile - the molfile that was converted
 * @param {Object} ket - the conversion result, before anything is merged into it
 * @param {string|null} polymerTag - content of the PolymersList block
 * @param {string[]} textNodes - lines of the TextNode block
 * @returns {{ polymerTag: string|null, textNodes: string[] }}
 */
const matchKetAtomOrder = (molfile, ket, polymerTag, textNodes) => {
  const unchanged = { polymerTag, textNodes };
  const structure = polymerTag ? parseMolfile(molfile) : null;
  if (!structure) return unchanged;

  const order = groupConnectedAtoms(structure);
  if (order.every((atomIndex, position) => atomIndex === position)) return unchanged;

  const ketAtoms = ketAtomsOf(ket);
  const isExpectedOrder = ketAtoms.length === order.length && order.every((atomIndex, position) => (
    structure.atoms[atomIndex].every((value, axis) => (
      Math.abs(value - ketAtoms[position].location?.[axis]) < COORDINATE_TOLERANCE
    ))
  ));
  if (!isExpectedOrder) return unchanged;

  const entries = polymerTag.trim().split(/\s+/);
  const shapeAtoms = order.filter((_, position) => isShapeAtom(ketAtoms[position])).sort((a, b) => a - b);
  const atomsOfEntries = entryAtoms(entries, shapeAtoms);
  if (!atomsOfEntries) return unchanged;

  const hasNamedAtoms = atomsOfEntries !== shapeAtoms;
  const moved = entries
    .map((entry, i) => ({ entry, atomIndex: atomsOfEntries[i], position: order.indexOf(atomsOfEntries[i]) }))
    .sort((a, b) => a.position - b.position);

  // The last number of an alias is the place of the shape among all shapes.
  const oldPlaces = [...atomsOfEntries].sort((a, b) => a - b);
  const newPlaces = new Map(moved.map(({ atomIndex }, place) => [oldPlaces.indexOf(atomIndex), place]));

  return {
    polymerTag: moved
      .map(({ entry, position }) => (hasNamedAtoms ? entry.replace(/^\d+/, position) : entry))
      .join(' '),
    textNodes: (textNodes || []).map((line) => {
      const parts = line.split(KET_TAGS.textIdentifier);
      const [, template, place] = /^t_(\d+)_(\d+)$/.exec(parts[2]) || [];
      if (!newPlaces.has(Number(place))) return line;
      parts[2] = `t_${template}_${newPlaces.get(Number(place))}`;
      return parts.join(KET_TAGS.textIdentifier);
    }),
  };
};

export { findEntryAtoms, matchKetAtomOrder };
