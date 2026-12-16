import expect from 'expect';
import layoutElementGraph, { radialLayout, reactionConstraints } from 'src/apps/mydb/elements/details/elementGraph/elementGraphLayout';

const dist = (p) => Math.hypot(p.x, p.y);
const angleOf = (p) => Math.atan2(p.y, p.x);

describe('radialLayout', () => {
  const nodes = [
    { id: 'r', depth: 0 },
    { id: 'a', depth: 1 }, { id: 'b', depth: 1 }, { id: 'c', depth: 1 },
    { id: 'a1', depth: 2 }, { id: 'a2', depth: 2 }, { id: 'c1', depth: 2 },
  ];
  const edges = [
    { source: 'r', target: 'a' }, { source: 'r', target: 'b' }, { source: 'c', target: 'r' },
    { source: 'a', target: 'a1' }, { source: 'a2', target: 'a' }, { source: 'c', target: 'c1' },
  ];

  it('handles 0 and 1 nodes', () => {
    expect(radialLayout([], []).size).toBe(0);
    const single = radialLayout([{ id: 1, depth: 0 }], []);
    expect(single.get(1)).toEqual({ x: 0, y: 0 });
  });

  it('puts the root at the origin and positions every node', () => {
    const result = radialLayout(nodes, edges);
    expect(result.get('r')).toEqual({ x: 0, y: 0 });
    nodes.forEach((n) => {
      const p = result.get(n.id);
      expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
    });
    expect(result.size).toBe(nodes.length);
  });

  it('gives nodes of the same depth the same distance from the origin', () => {
    const result = radialLayout(nodes, edges);
    expect(dist(result.get('a'))).toBeCloseTo(dist(result.get('b')), 6);
    expect(dist(result.get('a'))).toBeCloseTo(dist(result.get('c')), 6);
    expect(dist(result.get('a1'))).toBeCloseTo(dist(result.get('c1')), 6);
    expect(dist(result.get('a'))).toBeCloseTo(260, 6);
    expect(dist(result.get('a1'))).toBeCloseTo(520, 6);
  });

  it('is deterministic', () => {
    expect(radialLayout(nodes, edges)).toEqual(radialLayout(nodes, edges));
  });

  it('keeps 200 nodes of one ring at least minArcGap - 1 apart', () => {
    const many = [{ id: 0, depth: 0 }];
    const manyEdges = [];
    for (let i = 1; i <= 200; i += 1) {
      many.push({ id: i, depth: 1 });
      manyEdges.push({ source: 0, target: i });
    }
    const result = radialLayout(many, manyEdges);
    const pts = many.slice(1).map((n) => result.get(n.id));
    let min = Infinity;
    for (let i = 0; i < pts.length; i += 1) {
      for (let j = i + 1; j < pts.length; j += 1) {
        min = Math.min(min, Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y));
      }
    }
    expect(min).toBeGreaterThanOrEqual(140 - 1);
  });

  it('orders a ring by the angle of the parent, then by id', () => {
    // parents a (angle first) and b; children listed in scrambled order
    const ns = [
      { id: 'r', depth: 0 }, { id: 'a', depth: 1 }, { id: 'b', depth: 1 },
      { id: 'b1', depth: 2 }, { id: 'a2', depth: 2 }, { id: 'a1', depth: 2 }, { id: 'b2', depth: 2 },
    ];
    const es = [
      { source: 'r', target: 'a' }, { source: 'r', target: 'b' }, { source: 'b', target: 'b1' },
      { source: 'a', target: 'a2' }, { source: 'a', target: 'a1' }, { source: 'b2', target: 'b' },
    ];
    const result = radialLayout(ns, es);
    const rel = (id) => (angleOf(result.get(id)) + Math.PI / 2 + 4 * Math.PI) % (2 * Math.PI);
    const order = ['a1', 'a2', 'b1', 'b2'];
    const angles = order.map(rel);
    expect([...angles].sort((x, y) => x - y)).toEqual(angles);
  });

  it('picks the parent with the smallest id among depth-1 neighbours', () => {
    const ns = [
      { id: 'r', depth: 0 }, { id: 'a', depth: 1 }, { id: 'b', depth: 1 }, { id: 'c', depth: 1 },
      { id: 'x', depth: 2 }, { id: 'y', depth: 2 }, { id: 'z', depth: 2 },
    ];
    const es = [
      { source: 'r', target: 'a' }, { source: 'r', target: 'b' }, { source: 'r', target: 'c' },
      { source: 'x', target: 'c' }, { source: 'y', target: 'b' }, { source: 'z', target: 'a' },
      { source: 'x', target: 'a' }, // x has parents a and c -> a
    ];
    const result = radialLayout(ns, es);
    const rel = (id) => (angleOf(result.get(id)) + Math.PI / 2 + 4 * Math.PI) % (2 * Math.PI);
    // parent a < b < c in angle; x and z have parent a (ordered by id), y has b
    expect(rel('x')).toBeLessThan(rel('z'));
    expect(rel('z')).toBeLessThan(rel('y'));
  });

  it('puts nodes without a parent last, ordered by id', () => {
    const ns = [
      { id: 'r', depth: 0 }, { id: 'a', depth: 1 },
      { id: 'o2', depth: 2 }, { id: 'o1', depth: 2 }, { id: 'p', depth: 2 },
    ];
    const es = [{ source: 'r', target: 'a' }, { source: 'a', target: 'p' }];
    const result = radialLayout(ns, es);
    const rel = (id) => (angleOf(result.get(id)) + Math.PI / 2 + 4 * Math.PI) % (2 * Math.PI);
    expect(rel('p')).toBeLessThan(rel('o1'));
    expect(rel('o1')).toBeLessThan(rel('o2'));
  });

  it('never lets rings shrink or overlap', () => {
    const ns = [{ id: 'r', depth: 0 }];
    const es = [];
    for (let i = 0; i < 100; i += 1) { // crowded ring 1 pushes its radius far out
      ns.push({ id: `a${i}`, depth: 1 });
      es.push({ source: 'r', target: `a${i}` });
    }
    ns.push({ id: 'c', depth: 2 });
    es.push({ source: 'a0', target: 'c' });
    const result = radialLayout(ns, es);
    expect(dist(result.get('c'))).toBeGreaterThanOrEqual(dist(result.get('a0')) + 260 - 1e-6);
  });

  it('places nodes without depth on an extra outer ring', () => {
    const ns = [{ id: 'r', depth: 0 }, { id: 'a', depth: 1 }, { id: 'n1' }, { id: 'n2', depth: null }];
    const result = radialLayout(ns, [{ source: 'r', target: 'a' }]);
    expect(dist(result.get('n1'))).toBeCloseTo(dist(result.get('n2')), 6);
    expect(dist(result.get('n1'))).toBeGreaterThan(dist(result.get('a')));
  });

  it('lays out 500 nodes and 1500 seeded random edges in under 200 ms', () => {
    let seed = 42;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const ns = [{ id: 0, depth: 0 }];
    for (let i = 1; i < 500; i += 1) ns.push({ id: i, depth: 1 + Math.floor(rand() * 5) });
    const es = [];
    for (let i = 0; i < 1500; i += 1) {
      es.push({ source: Math.floor(rand() * 500), target: Math.floor(rand() * 500) });
    }
    const start = Date.now();
    const result = radialLayout(ns, es);
    expect(Date.now() - start).toBeLessThan(200);
    expect(result.size).toBe(500);
  });
});

describe('layoutElementGraph', () => {
  const W = 160;
  const H = 60;
  const MARGIN = 20;

  const makeRand = (seed0) => {
    let seed = seed0;
    return () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
  };

  const withDepth = (nodes, edges) => {
    const adj = new Map(nodes.map((n) => [n.id, []]));
    edges.forEach((e) => { adj.get(e.source).push(e.target); adj.get(e.target).push(e.source); });
    const depth = new Map([[nodes[0].id, 0]]);
    const queue = [nodes[0].id];
    while (queue.length > 0) {
      const cur = queue.shift();
      adj.get(cur).forEach((t) => { if (!depth.has(t)) { depth.set(t, depth.get(cur) + 1); queue.push(t); } });
    }
    return nodes.map((n) => ({ id: n.id, depth: depth.has(n.id) ? depth.get(n.id) : null }));
  };

  const chainGraph = () => {
    const ns = [];
    const es = [];
    for (let i = 0; i < 6; i += 1) { ns.push({ id: i }); if (i > 0) es.push({ source: i - 1, target: i }); }
    return { nodes: withDepth(ns, es), edges: es };
  };
  const starGraph = (leaves = 60) => {
    const ns = [{ id: 0 }];
    const es = [];
    for (let i = 1; i <= leaves; i += 1) { ns.push({ id: i }); es.push({ source: 0, target: i }); }
    return { nodes: withDepth(ns, es), edges: es };
  };
  const randomGraph = (n, extra, seed) => {
    const rand = makeRand(seed);
    const ns = [{ id: 0 }];
    const es = [];
    for (let i = 1; i < n; i += 1) { ns.push({ id: i }); es.push({ source: Math.floor(rand() * i), target: i }); }
    for (let i = 0; i < extra; i += 1) {
      es.push({ source: Math.floor(rand() * n), target: Math.floor(rand() * n) });
    }
    return { nodes: withDepth(ns, es), edges: es };
  };

  const overlaps = (pos) => {
    const pts = [...pos.values()];
    for (let i = 0; i < pts.length; i += 1) {
      for (let j = i + 1; j < pts.length; j += 1) {
        if (Math.abs(pts[i].x - pts[j].x) < W + MARGIN - 1e-6 && Math.abs(pts[i].y - pts[j].y) < H + MARGIN - 1e-6) {
          return true;
        }
      }
    }
    return false;
  };
  const bbox = (pos) => {
    const pts = [...pos.values()];
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const x0 = Math.min(...xs) - W / 2;
    const x1 = Math.max(...xs) + W / 2;
    const y0 = Math.min(...ys) - H / 2;
    const y1 = Math.max(...ys) + H / 2;
    return { w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
  };

  it('handles 0, 1 and 2 nodes', () => {
    expect(layoutElementGraph([], []).size).toBe(0);
    expect(layoutElementGraph([{ id: 1, depth: 0 }], []).get(1)).toEqual({ x: 0, y: 0 });
    const two = layoutElementGraph([{ id: 1, depth: 0 }, { id: 2, depth: 1 }], [{ source: 1, target: 2 }]);
    expect(two.size).toBe(2);
    expect(overlaps(two)).toBe(false);
  });

  it('ignores unknown ids, self loops and parallel edges, and handles missing depth', () => {
    const ns = [{ id: 'r', depth: 0 }, { id: 'a', depth: 1 }, { id: 'x' }];
    const es = [
      { source: 'r', target: 'a' }, { source: 'a', target: 'r' }, { source: 'r', target: 'r' },
      { source: 'r', target: 'ghost' },
    ];
    const pos = layoutElementGraph(ns, es, { width: 1600, height: 900 });
    expect(pos.size).toBe(3);
    pos.forEach((p) => expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true));
    expect(overlaps(pos)).toBe(false);
  });

  it('is deterministic', () => {
    const g = randomGraph(100, 10, 3);
    const opts = { width: 1600, height: 900 };
    expect(layoutElementGraph(g.nodes, g.edges, opts)).toEqual(layoutElementGraph(g.nodes, g.edges, opts));
  });

  const cases = {
    chain: chainGraph(),
    'star of 60': starGraph(60),
    '200 random nodes': randomGraph(200, 20, 7),
  };

  Object.entries(cases).forEach(([name, g]) => {
    it(`does not overlap nodes: ${name}`, () => {
      [[16, 9], [4, 3], [1, 1]].forEach(([w, h]) => {
        expect(overlaps(layoutElementGraph(g.nodes, g.edges, { width: w, height: h }))).toBe(false);
      });
    });
  });

  ['star of 60', '200 random nodes'].forEach((name) => {
    [[16, 9], [4, 3], [1, 1]].forEach(([w, h]) => {
      it(`fills a ${w}:${h} canvas: ${name}`, () => {
        const g = cases[name];
        const box = bbox(layoutElementGraph(g.nodes, g.edges, { width: w * 100, height: h * 100 }));
        expect(Math.abs(box.w / box.h / (w / h) - 1)).toBeLessThan(0.25);
      });
    });
  });

  it('keeps the root near the centre of the bounding box', () => {
    ['star of 60', '200 random nodes'].forEach((name) => {
      const g = cases[name];
      const pos = layoutElementGraph(g.nodes, g.edges, { width: 1600, height: 900 });
      const box = bbox(pos);
      const root = pos.get(0);
      expect(Math.abs(root.x - box.cx)).toBeLessThan(box.w * 0.25);
      expect(Math.abs(root.y - box.cy)).toBeLessThan(box.h * 0.25);
    });
  });

  it('lays out 500 nodes and 600 edges in under 500 ms', () => {
    const g = randomGraph(500, 101, 11);
    const start = Date.now();
    const pos = layoutElementGraph(g.nodes, g.edges, { width: 1600, height: 900 });
    expect(Date.now() - start).toBeLessThan(500);
    expect(pos.size).toBe(500);
    expect(overlaps(pos)).toBe(false);
  });
});

describe('reaction roles', () => {
  // a reaction (root) with two starting materials, a reactant, a solvent and two products
  const nodes = [
    { id: 'reaction:1', depth: 0 },
    { id: 'sample:sm1', depth: 1 }, { id: 'sample:sm2', depth: 1 },
    { id: 'sample:re', depth: 1 }, { id: 'sample:so', depth: 1 },
    { id: 'sample:p1', depth: 1 }, { id: 'sample:p2', depth: 1 },
    { id: 'wellplate:1', depth: 2 },
  ];
  const edges = [
    { source: 'sample:sm1', target: 'reaction:1', relation: 'starting_material' },
    { source: 'sample:sm2', target: 'reaction:1', relation: 'starting_material' },
    { source: 'sample:re', target: 'reaction:1', relation: 'reactant' },
    { source: 'sample:so', target: 'reaction:1', relation: 'solvent' },
    { source: 'reaction:1', target: 'sample:p1', relation: 'product' },
    { source: 'reaction:1', target: 'sample:p2', relation: 'product' },
    { source: 'sample:p1', target: 'wellplate:1', relation: 'wellplate' },
  ];

  it('reactionConstraints maps the relations to the sample and reaction indices', () => {
    const index = new Map(nodes.map((n, i) => [n.id, i]));
    const roles = reactionConstraints(edges, index).map(({ r, s, role }) => [nodes[r].id, nodes[s].id, role]);
    expect(roles).toContainEqual(['reaction:1', 'sample:sm1', 'above']);
    expect(roles).toContainEqual(['reaction:1', 'sample:p1', 'below']);
    expect(roles).toContainEqual(['reaction:1', 'sample:re', 'left']);
    expect(roles).toContainEqual(['reaction:1', 'sample:so', 'right']);
    expect(roles.length).toBe(6);
  });

  [[16, 9], [4, 3], [1, 1], [3, 4]].forEach(([width, height]) => {
    it(`places starting materials above, products below, reactants left, solvents right (${width}:${height})`, () => {
      const pos = layoutElementGraph(nodes, edges, { width, height });
      const r = pos.get('reaction:1');
      ['sample:sm1', 'sample:sm2'].forEach((id) => expect(pos.get(id).y).toBeLessThan(r.y));
      ['sample:p1', 'sample:p2'].forEach((id) => expect(pos.get(id).y).toBeGreaterThan(r.y));
      expect(pos.get('sample:re').x).toBeLessThan(r.x);
      expect(pos.get('sample:so').x).toBeGreaterThan(r.x);
    });
  });
});
