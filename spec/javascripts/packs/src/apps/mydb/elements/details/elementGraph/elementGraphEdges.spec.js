/* eslint-disable import/no-unresolved, no-undef */
import expect from 'expect';
import {
  pickHandles, edgesWithHandles, nextLayoutSize,
} from 'src/apps/mydb/elements/details/elementGraph/elementGraphEdges';

describe('pickHandles', () => {
  const o = { x: 0, y: 0 };
  it('faces the four directions', () => {
    expect(pickHandles(o, { x: 300, y: 0 }, 160, 60)).toEqual({ sourceHandle: 's-right', targetHandle: 't-left' });
    expect(pickHandles(o, { x: -300, y: 0 }, 160, 60)).toEqual({ sourceHandle: 's-left', targetHandle: 't-right' });
    expect(pickHandles(o, { x: 0, y: 200 }, 160, 60)).toEqual({ sourceHandle: 's-bottom', targetHandle: 't-top' });
    expect(pickHandles(o, { x: 0, y: -200 }, 160, 60)).toEqual({ sourceHandle: 's-top', targetHandle: 't-bottom' });
  });

  it('compares dx and dy relative to the node size on diagonals', () => {
    // dx/w = 0.5, dy/h = 1 -> vertical
    expect(pickHandles(o, { x: 80, y: 60 }, 160, 60).sourceHandle).toBe('s-bottom');
    // dx/w = 1, dy/h = 0.5 -> horizontal
    expect(pickHandles(o, { x: 160, y: 30 }, 160, 60).sourceHandle).toBe('s-right');
    // wide-but-flat offset is still vertical when dy dominates in node units
    expect(pickHandles(o, { x: 100, y: -90 }, 160, 60).sourceHandle).toBe('s-top');
  });
});

describe('edgesWithHandles', () => {
  it('derives handles from top-left positions', () => {
    const nodes = [
      { id: 'a', position: { x: 0, y: 0 } },
      { id: 'b', position: { x: 400, y: 0 } },
    ];
    const edges = [{ id: 'e', source: 'a', target: 'b' }, { id: 'f', source: 'a', target: 'zz' }];
    const out = edgesWithHandles(edges, nodes, 160, 60);
    expect(out[0]).toMatchObject({ sourceHandle: 's-right', targetHandle: 't-left' });
    expect(out[1].sourceHandle).toBeUndefined();
  });

  it('prefers the measured node size', () => {
    const nodes = [
      { id: 'a', position: { x: 0, y: 0 }, width: 160, height: 60 },
      { id: 'b', position: { x: 0, y: 100 }, width: 160, height: 200 },
    ];
    // centres (80,30) and (80,200): vertical
    expect(edgesWithHandles([{ source: 'a', target: 'b' }], nodes, 160, 60)[0].sourceHandle).toBe('s-bottom');
  });
});

describe('nextLayoutSize', () => {
  const last = { width: 800, height: 600 };
  it('takes the first valid measurement', () => {
    expect(nextLayoutSize(null, { width: 400, height: 300 })).toEqual({ width: 400, height: 300 });
  });
  it('ignores empty measurements', () => {
    expect(nextLayoutSize(last, { width: 0, height: 0 })).toBe(last);
    expect(nextLayoutSize(null, null)).toBeNull();
  });
  it('keeps the size for small ratio changes', () => {
    expect(nextLayoutSize(last, { width: 850, height: 600 })).toBe(last);
    expect(nextLayoutSize(last, { width: 1000, height: 750 })).toBe(last);
  });
  it('switches when the ratio changes by more than 15 %', () => {
    expect(nextLayoutSize(last, { width: 1920, height: 1000 })).toEqual({ width: 1920, height: 1000 });
  });
});
