/**
 * Layout for the element relation graph. Pure and deterministic (no Math.random).
 *
 * `layoutElementGraph` (default export) steps:
 *   1. seed positions from `radialLayout` (rings by BFS depth, root at the origin);
 *   2. spring-electrical iterations: repulsion between all node pairs and springs along edges,
 *      both measured on the node rectangles (gap between boxes, not between centres), plus a weak
 *      pull to the centre; step length cools down, and the iteration count shrinks for big graphs;
 *      Reaction roles add direction forces: starting materials above their reaction, products
 *      below, reactants to the left and solvents to the right (see REACTION_ROLES);
 *   3. rotate the main axis of the cloud onto the longer side of the canvas (skipped if the cloud
 *      is round, e.g. a star, or if reaction roles fix the up/down direction);
 *   4. remove remaining overlaps (rectangles plus a margin) by pairwise pushes;
 *   5. stretch x or y (up only, so no new overlaps; capped) until the bounding box of the
 *      rectangles has the canvas aspect ratio, then centre the box on the origin.
 *
 * `radialLayout`: all maths is done on node centres; the root sits at (0, 0). Note that reactflow positions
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
 * @param {Array<{source: (string|number), target: (string|number), relation: string}>} edges
 *   treated as undirected, except that reaction relations (REACTION_ROLES) also set a direction
 * @param {{ringGap?: number, minArcGap?: number}} options
 * @returns {Map<(string|number), {x: number, y: number}>} node id -> centre position
 */
export function radialLayout(nodes, edges, { ringGap = 260, minArcGap = 140 } = {}) {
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

const MARGIN = 20;
const MAX_STRETCH = 4;
const REST_GAP = 30; // desired gap between the boxes of two linked nodes

// distance from the centre of a box (w x h) to its boundary ... times two boxes: centre distance at
// which two equal boxes touch when their centres are offset along the unit vector (ux, uy)
const touchDistance = (ux, uy, w, h) => {
  const ax = Math.abs(ux);
  const ay = Math.abs(uy);
  const tx = ax > 1e-9 ? w / ax : Infinity;
  const ty = ay > 1e-9 ? h / ay : Infinity;
  return Math.min(tx, ty);
};

// Where a sample sits relative to its reaction, by the relation of their edge. The edge runs
// sample -> reaction, except for products (reaction -> sample).
export const REACTION_ROLES = {
  starting_material: 'above',
  product: 'below',
  reactant: 'left',
  solvent: 'right',
  purification_solvent: 'right',
};
const ROLE_STRENGTH = 0.3;

// [{ r, s, role }] with r/s the indices of reaction and sample
export const reactionConstraints = (edges, index) => {
  const seen = new Set();
  const constraints = [];
  (edges || []).forEach(({ source, target, relation }) => {
    const role = REACTION_ROLES[relation];
    if (!role || !index.has(source) || !index.has(target) || source === target) return;
    const [reaction, sample] = relation === 'product' ? [source, target] : [target, source];
    const key = `${reaction}|${sample}|${role}`;
    if (seen.has(key)) return;
    seen.add(key);
    constraints.push({ r: index.get(reaction), s: index.get(sample), role });
  });
  return constraints;
};

// Pushes samples towards their side of the reaction; adds to the force arrays dx/dy.
function applyReactionRoles(constraints, xs, ys, dx, dy, w, h) {
  const gapY = h + REST_GAP + 40;
  const gapX = w + REST_GAP;
  constraints.forEach(({ r, s, role }) => {
    let v = 0;
    if (role === 'above' || role === 'below') {
      // above: ys[s] <= ys[r] - gapY; below: ys[s] >= ys[r] + gapY
      v = role === 'above' ? ys[s] - (ys[r] - gapY) : (ys[r] + gapY) - ys[s];
      if (v > 0) {
        const f = ROLE_STRENGTH * v * (role === 'above' ? 1 : -1);
        dy[s] -= f; dy[r] += f;
      }
      const ox = (xs[s] - xs[r]) * ROLE_STRENGTH * 0.3; // keep it roughly in line with the reaction
      dx[s] -= ox; dx[r] += ox;
    } else {
      v = role === 'left' ? xs[s] - (xs[r] - gapX) : (xs[r] + gapX) - xs[s];
      if (v > 0) {
        const f = ROLE_STRENGTH * v * (role === 'left' ? 1 : -1);
        dx[s] -= f; dx[r] += f;
      }
      const oy = (ys[s] - ys[r]) * ROLE_STRENGTH * 0.3; // at the height of the reaction
      dy[s] -= oy; dy[r] += oy;
    }
  });
}

const iterationCount = (n) => Math.max(45, Math.min(300, Math.round(22000 / n)));

function forceIterations(xs, ys, links, w, h, constraints = []) {
  const n = xs.length;
  const iterations = iterationCount(n);
  const dx = new Float64Array(n);
  const dy = new Float64Array(n);
  const repulsion = (w * 0.3) * (w * 0.3); // tuned on real graphs: denser layouts, readable at fit zoom
  const startTemp = Math.sqrt(w * h) * 2;
  const centreGravity = 0.01;

  for (let it = 0; it < iterations; it += 1) {
    const temp = startTemp * (1 - it / iterations) ** 2 + 2;
    dx.fill(0);
    dy.fill(0);
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        let vx = xs[i] - xs[j];
        let vy = ys[i] - ys[j];
        let d = Math.sqrt(vx * vx + vy * vy);
        if (d < 1e-6) { // coincident: separate along a deterministic direction
          vx = Math.cos(i * 2.399963 + j);
          vy = Math.sin(i * 2.399963 + j);
          d = 1;
        }
        const ux = vx / d;
        const uy = vy / d;
        const gap = Math.max(d - touchDistance(ux, uy, w, h), 0);
        const g30 = gap + 30;
        const f = (repulsion * 30) / (g30 * g30);
        dx[i] += ux * f; dy[i] += uy * f;
        dx[j] -= ux * f; dy[j] -= uy * f;
      }
    }
    for (let k = 0; k < links.length; k += 1) {
      const [i, j] = links[k];
      const vx = xs[j] - xs[i];
      const vy = ys[j] - ys[i];
      const d = Math.sqrt(vx * vx + vy * vy) || 1;
      const ux = vx / d;
      const uy = vy / d;
      const rest = touchDistance(ux, uy, w, h) + REST_GAP;
      const f = 0.08 * (d - rest);
      dx[i] += ux * f; dy[i] += uy * f;
      dx[j] -= ux * f; dy[j] -= uy * f;
    }
    applyReactionRoles(constraints, xs, ys, dx, dy, w, h);
    for (let i = 0; i < n; i += 1) {
      dx[i] -= xs[i] * centreGravity;
      dy[i] -= ys[i] * centreGravity;
      const len = Math.sqrt(dx[i] * dx[i] + dy[i] * dy[i]);
      if (len > 0) {
        const step = Math.min(len, temp) / len;
        xs[i] += dx[i] * step;
        ys[i] += dy[i] * step;
      }
    }
  }
}

function alignMainAxis(xs, ys, targetHorizontal) {
  const n = xs.length;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i += 1) { cx += xs[i]; cy += ys[i]; }
  cx /= n; cy /= n;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i += 1) {
    const a = xs[i] - cx;
    const b = ys[i] - cy;
    sxx += a * a; syy += b * b; sxy += a * b;
  }
  const mean = (sxx + syy) / 2;
  const diff = Math.hypot((sxx - syy) / 2, sxy);
  if (mean <= 0 || diff / mean < 0.2) return; // round cloud: leave as is
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy); // angle of the main axis
  const rot = (targetHorizontal ? 0 : Math.PI / 2) - theta;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  for (let i = 0; i < n; i += 1) {
    const x = xs[i] - cx;
    const y = ys[i] - cy;
    xs[i] = x * c - y * s + cx;
    ys[i] = x * s + y * c + cy;
  }
}

function removeOverlaps(xs, ys, bw, bh) {
  const n = xs.length;
  for (let pass = 0; pass < 400; pass += 1) {
    let moved = false;
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        let vx = xs[j] - xs[i];
        let vy = ys[j] - ys[i];
        const ox = bw - Math.abs(vx);
        const oy = bh - Math.abs(vy);
        if (ox > 1e-6 && oy > 1e-6) {
          if (vx === 0 && vy === 0) { vx = (i % 2) - 0.5; vy = ((i >> 1) % 2) - 0.5; }
          moved = true;
          // push along the axis of least penetration, slightly over-correct to converge
          if (ox / bw < oy / bh) {
            const push = (ox / 2) + 0.01;
            const dir = vx >= 0 ? 1 : -1;
            xs[i] -= dir * push; xs[j] += dir * push;
          } else {
            const push = (oy / 2) + 0.01;
            const dir = vy >= 0 ? 1 : -1;
            ys[i] -= dir * push; ys[j] += dir * push;
          }
        }
      }
    }
    if (!moved) return;
  }
}

/**
 * @param {Array<{id: (string|number), depth: (number|null|undefined)}>} nodes
 * @param {Array<{source: (string|number), target: (string|number), relation: string}>} edges
 *   treated as undirected, except that reaction relations (REACTION_ROLES) also set a direction
 * @param {{width?: number, height?: number, nodeWidth?: number, nodeHeight?: number}} options
 *   width/height: canvas size in px (only the ratio matters)
 * @returns {Map<(string|number), {x: number, y: number}>} node id -> centre position
 */
export default function layoutElementGraph(nodes, edges, {
  width = 4, height = 3, nodeWidth = 160, nodeHeight = 60,
} = {}) {
  const seed = radialLayout(nodes, edges);
  const result = new Map();
  const ids = [...seed.keys()];
  const n = ids.length;
  if (n === 0) return result;
  if (n === 1) {
    result.set(ids[0], { x: 0, y: 0 });
    return result;
  }

  const index = new Map(ids.map((id, i) => [id, i]));
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  ids.forEach((id, i) => { xs[i] = seed.get(id).x; ys[i] = seed.get(id).y; });

  const seen = new Set();
  const links = [];
  (edges || []).forEach(({ source, target }) => {
    if (!index.has(source) || !index.has(target) || source === target) return;
    const a = index.get(source);
    const b = index.get(target);
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    if (seen.has(key)) return;
    seen.add(key);
    links.push([a, b]);
  });

  const ratio = width > 0 && height > 0 ? width / height : 4 / 3;
  const w = nodeWidth;
  const h = nodeHeight;
  const bw = w + MARGIN;
  const bh = h + MARGIN;

  const constraints = reactionConstraints(edges, index);
  forceIterations(xs, ys, links, w, h, constraints);
  // a rotation would turn the reactions' top-to-bottom direction sideways
  if (constraints.length === 0) alignMainAxis(xs, ys, ratio >= 1);
  removeOverlaps(xs, ys, bw, bh);

  // stretch (up only) so that the bounding box of the rectangles has the canvas ratio
  const extent = (arr) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < n; i += 1) { lo = Math.min(lo, arr[i]); hi = Math.max(hi, arr[i]); }
    return [lo, hi];
  };
  const [x0, x1] = extent(xs);
  const [y0, y1] = extent(ys);
  const cw = x1 - x0;
  const ch = y1 - y0;
  let sx = 1;
  let sy = 1;
  if ((cw + w) / (ch + h) < ratio) {
    sx = cw > 0 ? Math.min((ratio * (ch + h) - w) / cw, MAX_STRETCH) : 1;
  } else {
    sy = ch > 0 ? Math.min(((cw + w) / ratio - h) / ch, MAX_STRETCH) : 1;
  }
  sx = Math.max(sx, 1);
  sy = Math.max(sy, 1);
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  ids.forEach((id, i) => {
    result.set(id, { x: (xs[i] - mx) * sx + 0, y: (ys[i] - my) * sy + 0 });
  });
  return result;
}
