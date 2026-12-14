import expect from 'expect';
import layoutElementGraph from 'src/apps/mydb/elements/details/elementGraph/elementGraphLayout';

const dist = (p) => Math.hypot(p.x, p.y);
const angleOf = (p) => Math.atan2(p.y, p.x);

describe('layoutElementGraph', () => {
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
    expect(layoutElementGraph([], []).size).toBe(0);
    const single = layoutElementGraph([{ id: 1, depth: 0 }], []);
    expect(single.get(1)).toEqual({ x: 0, y: 0 });
  });

  it('puts the root at the origin and positions every node', () => {
    const result = layoutElementGraph(nodes, edges);
    expect(result.get('r')).toEqual({ x: 0, y: 0 });
    nodes.forEach((n) => {
      const p = result.get(n.id);
      expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
    });
    expect(result.size).toBe(nodes.length);
  });

  it('gives nodes of the same depth the same distance from the origin', () => {
    const result = layoutElementGraph(nodes, edges);
    expect(dist(result.get('a'))).toBeCloseTo(dist(result.get('b')), 6);
    expect(dist(result.get('a'))).toBeCloseTo(dist(result.get('c')), 6);
    expect(dist(result.get('a1'))).toBeCloseTo(dist(result.get('c1')), 6);
    expect(dist(result.get('a'))).toBeCloseTo(260, 6);
    expect(dist(result.get('a1'))).toBeCloseTo(520, 6);
  });

  it('is deterministic', () => {
    expect(layoutElementGraph(nodes, edges)).toEqual(layoutElementGraph(nodes, edges));
  });

  it('keeps 200 nodes of one ring at least minArcGap - 1 apart', () => {
    const many = [{ id: 0, depth: 0 }];
    const manyEdges = [];
    for (let i = 1; i <= 200; i += 1) {
      many.push({ id: i, depth: 1 });
      manyEdges.push({ source: 0, target: i });
    }
    const result = layoutElementGraph(many, manyEdges);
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
    const result = layoutElementGraph(ns, es);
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
    const result = layoutElementGraph(ns, es);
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
    const result = layoutElementGraph(ns, es);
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
    const result = layoutElementGraph(ns, es);
    expect(dist(result.get('c'))).toBeGreaterThanOrEqual(dist(result.get('a0')) + 260 - 1e-6);
  });

  it('places nodes without depth on an extra outer ring', () => {
    const ns = [{ id: 'r', depth: 0 }, { id: 'a', depth: 1 }, { id: 'n1' }, { id: 'n2', depth: null }];
    const result = layoutElementGraph(ns, [{ source: 'r', target: 'a' }]);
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
    const result = layoutElementGraph(ns, es);
    expect(Date.now() - start).toBeLessThan(200);
    expect(result.size).toBe(500);
  });
});
