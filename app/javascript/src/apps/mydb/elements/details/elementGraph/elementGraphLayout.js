/**
 * Radial layout for the element relation graph. Pure and deterministic.
 *
 * All maths is done on node centres; the root sits at (0, 0). Note that reactflow positions
 * are the top-left corner of a node, so callers must subtract half the node size if they want
 * the node centred on the returned point.
 */

const TWO_PI = 2 * Math.PI;
const START_ANGLE = -Math.PI / 2; // first node of a ring is at the top

const compareIds = (a, b) => {
  if (a === b) return 0;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const sa = String(a);
  const sb = String(b);
  if (sa < sb) return -1;
  return sa > sb ? 1 : 0;
};

const hasDepth = (node) => node.depth !== null && node.depth !== undefined && Number.isFinite(node.depth);

/**
 * @param {Array<{id: (string|number), depth: (number|null|undefined)}>} nodes
 * @param {Array<{source: (string|number), target: (string|number)}>} edges treated as undirected
 * @param {{ringGap?: number, minArcGap?: number}} options
 * @returns {Map<(string|number), {x: number, y: number}>} node id -> centre position
 */
export default function layoutElementGraph(nodes, edges, { ringGap = 260, minArcGap = 140 } = {}) {
  const positions = new Map();
  if (!nodes || nodes.length === 0) return positions;

  const byId = new Map();
  nodes.forEach((node) => { if (!byId.has(node.id)) byId.set(node.id, node); });

  const neighbours = new Map();
  [...byId.keys()].forEach((id) => neighbours.set(id, []));
  (edges || []).forEach(({ source, target }) => {
    if (source === target || !byId.has(source) || !byId.has(target)) return;
    neighbours.get(source).push(target);
    neighbours.get(target).push(source);
  });

  // group by depth; nodes without depth go on an extra outer ring
  const rings = new Map();
  const noDepth = [];
  let maxDepth = 0;
  byId.forEach((node) => {
    if (!hasDepth(node)) {
      noDepth.push(node.id);
      return;
    }
    maxDepth = Math.max(maxDepth, node.depth);
    if (!rings.has(node.depth)) rings.set(node.depth, []);
    rings.get(node.depth).push(node.id);
  });
  const ringList = [...rings.keys()].sort((a, b) => a - b).map((d) => ({ depth: d, ids: rings.get(d) }));
  if (noDepth.length > 0) ringList.push({ depth: maxDepth + 1, ids: noDepth, extra: true });

  const angles = new Map();
  let previousRadius = null;

  ringList.forEach(({ depth, ids, extra }) => {
    const parentAngle = (id) => {
      let parent = null;
      neighbours.get(id).forEach((n) => {
        const candidate = byId.get(n);
        const eligible = extra ? angles.has(n) : (hasDepth(candidate) && candidate.depth === depth - 1);
        if (eligible && angles.has(n) && (parent === null || compareIds(n, parent) < 0)) parent = n;
      });
      return parent === null ? null : angles.get(parent);
    };

    const entries = ids.map((id) => ({ id, pa: parentAngle(id) }));
    entries.sort((a, b) => {
      if (a.pa === null && b.pa !== null) return 1;
      if (a.pa !== null && b.pa === null) return -1;
      if (a.pa !== b.pa) return a.pa - b.pa;
      return compareIds(a.id, b.id);
    });

    const count = entries.length;
    const needed = count > 1 ? (count * minArcGap) / TWO_PI : 0;
    let radius = Math.max(depth * ringGap, needed);
    if (previousRadius !== null) radius = Math.max(radius, previousRadius + ringGap);
    previousRadius = radius;

    entries.forEach(({ id }, i) => {
      const angle = START_ANGLE + (TWO_PI * i) / count;
      angles.set(id, angle);
      positions.set(id, { x: radius * Math.cos(angle) + 0, y: radius * Math.sin(angle) + 0 }); // + 0 turns -0 into 0
    });
  });

  return positions;
}
