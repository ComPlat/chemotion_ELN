// Pure helpers for side-aware edges and canvas-size driven re-layout.

export const RATIO_TOLERANCE = 0.15;

// Picks the sides of source and target that face each other.
export const pickHandles = (sourceCenter, targetCenter, nodeWidth, nodeHeight) => {
  const dx = targetCenter.x - sourceCenter.x;
  const dy = targetCenter.y - sourceCenter.y;
  if (Math.abs(dx) / nodeWidth > Math.abs(dy) / nodeHeight) {
    return dx >= 0
      ? { sourceHandle: 's-right', targetHandle: 't-left' }
      : { sourceHandle: 's-left', targetHandle: 't-right' };
  }
  return dy >= 0
    ? { sourceHandle: 's-bottom', targetHandle: 't-top' }
    : { sourceHandle: 's-top', targetHandle: 't-bottom' };
};

const centerOf = (node, nodeWidth, nodeHeight) => ({
  x: node.position.x + (node.width || nodeWidth) / 2,
  y: node.position.y + (node.height || nodeHeight) / 2,
});

// Adds sourceHandle/targetHandle to the edges from the current (top-left) node positions.
export const edgesWithHandles = (edges, nodes, nodeWidth, nodeHeight) => {
  const centers = new Map(nodes.map((n) => [n.id, centerOf(n, nodeWidth, nodeHeight)]));
  return edges.map((edge) => {
    const s = centers.get(edge.source);
    const t = centers.get(edge.target);
    if (!s || !t) return edge;
    return { ...edge, ...pickHandles(s, t, nodeWidth, nodeHeight) };
  });
};

// Returns the size to lay out for: keeps `last` unless the aspect ratio changed by more than `tolerance`.
export const nextLayoutSize = (last, measured, tolerance = RATIO_TOLERANCE) => {
  if (!measured || !(measured.width > 0) || !(measured.height > 0)) return last;
  if (!last) return { width: measured.width, height: measured.height };
  const lastRatio = last.width / last.height;
  const ratio = measured.width / measured.height;
  return Math.abs(ratio - lastRatio) / lastRatio > tolerance
    ? { width: measured.width, height: measured.height }
    : last;
};
