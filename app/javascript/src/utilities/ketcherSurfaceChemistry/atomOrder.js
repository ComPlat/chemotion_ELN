import { KET_TAGS, ALIAS_PATTERNS } from 'src/utilities/ketcherSurfaceChemistry/constants';

// Ket coordinates are the molfile's, apart from float rounding.
const COORDINATE_TOLERANCE = 0.01;
const COUNTS_LINE = /V([23])000\s*$/;

// Atom positions ([x, y]) and bonds (pairs of 0-based atom indices) of a V2000 connection table.
const parseV2000 = (lines, countsIndex) => {
  const atomCount = Number(lines[countsIndex].slice(0, 3));
  const bondCount = Number(lines[countsIndex].slice(3, 6));
  const firstBond = countsIndex + 1 + atomCount;
  // S-group lines: M  STY holds (id, type) pairs; M  SAL and M  SPA hold an id, a count and atom numbers.
  const fields = (tag) => lines.filter((line) => line.startsWith(`M  ${tag}`))
    .map((line) => line.trim().split(/\s+/).slice(2));
  const mulIds = fields('STY').flatMap(([, ...pairs]) => pairs.filter((_, i) => i % 2 === 0)
    .filter((_, i) => pairs[(2 * i) + 1] === 'MUL'));
  const atomsOf = (tag, id) => fields(tag).filter(([sgroup]) => sgroup === id)
    .flatMap(([, , ...numbers]) => numbers.map((n) => Number(n) - 1));
  return {
    atoms: lines.slice(countsIndex + 1, firstBond)
      .map((line) => [Number(line.slice(0, 10)), Number(line.slice(10, 20))]),
    bonds: lines.slice(firstBond, firstBond + bondCount)
      .map((line) => [Number(line.slice(0, 3)) - 1, Number(line.slice(3, 6)) - 1]),
    mulGroups: mulIds.map((id) => ({ atoms: atomsOf('SAL', id), parents: atomsOf('SPA', id) })),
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
  const list = (row, name) => {
    const match = new RegExp(`(?:^| )${name}=\\(\\d+((?: \\d+)*)\\)`).exec(row.join(' '));
    return match ? match[1].trim().split(' ').map((id) => indexById.get(id)) : [];
  };
  return {
    atoms: atomRows.map((row) => [Number(row[2]), Number(row[3])]),
    bonds: section('BOND').map((row) => [indexById.get(row[2]), indexById.get(row[3])]),
    mulGroups: section('SGROUP').filter((row) => row[1] === 'MUL')
      .map((row) => ({ atoms: list(row, 'ATOMS'), parents: list(row, 'PATOMS') })),
  };
};

const parseMolfile = (molfile) => {
  const lines = (molfile || '').split(/\r\n|\r|\n/);
  const countsIndex = lines.findIndex((line) => COUNTS_LINE.test(line));
  if (countsIndex < 0) return null;
  const isV3000 = COUNTS_LINE.exec(lines[countsIndex])[1] === '3';
  const { atoms, bonds, mulGroups } = isV3000 ? parseV3000(lines) : parseV2000(lines, countsIndex);
  const isAtom = (index) => Number.isInteger(index) && index >= 0 && index < atoms.length;
  const isValid = atoms.length > 0
    && atoms.every((position) => position.every(Number.isFinite))
    && bonds.every((bond) => bond.every(isAtom))
    && mulGroups.every((group) => [...group.atoms, ...group.parents].every(isAtom) && group.parents.length > 0);
  return isValid ? { atoms, bonds, mulGroups } : null;
};

/**
 * Ketcher keeps a MUL group collapsed: only its parent atoms (the repeat unit) are ket atoms, not their copies.
 * Returns the structure without the copies (a bond to a copy goes to the group's first parent atom instead,
 * which keeps the atoms connected as in ket) and the new index of every remaining atom, or null without copies.
 */
const withoutMulCopies = ({ atoms, bonds, mulGroups }) => {
  const parentOf = new Map(mulGroups.flatMap(({ atoms: members, parents }) => members
    .filter((index) => !parents.includes(index)).map((index) => [index, parents[0]])));
  if (parentOf.size === 0) return null;
  const kept = atoms.map((_, index) => index).filter((index) => !parentOf.has(index));
  const newIndex = new Map(kept.map((index, position) => [index, position]));
  const at = (index) => newIndex.get(parentOf.has(index) ? parentOf.get(index) : index);
  return {
    structure: {
      atoms: kept.map((index) => atoms[index]),
      bonds: bonds.map(([from, to]) => [at(from), at(to)]).filter(([from, to]) => from !== to),
    },
    newIndex,
  };
};

// PolymersList entries named by atom number, renumbered with newIndex; null when one names a copy atom.
const renumberEntries = (polymerTag, newIndex) => {
  const entries = polymerTag.trim().split(/\s+/).map((entry) => {
    const named = /^\d+(?=s|\/|$)/.exec(entry);
    if (!named) return entry;
    const index = newIndex.get(parseInt(named[0], 10));
    return index === undefined ? null : entry.replace(/^\d+/, index);
  });
  return entries.includes(null) ? null : entries.join(' ');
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
 * Copies of a MUL group's repeat unit are not ket atoms (see withoutMulCopies), so the atoms after them move up.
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
  const parsed = polymerTag ? parseMolfile(molfile) : null;
  if (!parsed) return unchanged;

  // Without MUL copies the ket atoms are the molfile atoms; with them, the list is first renumbered to match.
  const collapsed = withoutMulCopies(parsed);
  const structure = collapsed ? collapsed.structure : parsed;
  const listTag = collapsed ? renumberEntries(polymerTag, collapsed.newIndex) : polymerTag;
  if (!listTag) return unchanged;

  const order = groupConnectedAtoms(structure);
  if (!collapsed && order.every((atomIndex, position) => atomIndex === position)) return unchanged;

  const ketAtoms = ketAtomsOf(ket);
  const isExpectedOrder = ketAtoms.length === order.length && order.every((atomIndex, position) => (
    structure.atoms[atomIndex].every((value, axis) => (
      Math.abs(value - ketAtoms[position].location?.[axis]) < COORDINATE_TOLERANCE
    ))
  ));
  if (!isExpectedOrder) return unchanged;

  const entries = listTag.trim().split(/\s+/);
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
