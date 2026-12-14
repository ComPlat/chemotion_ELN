import { RELATION_GROUPS } from 'src/apps/mydb/elements/details/elementGraph/elementGraphStyle';

export const STORAGE_KEY = 'elementGraph.hiddenRelations';

const GROUP_BY_RELATION = Object.entries(RELATION_GROUPS).reduce((acc, [group, relations]) => {
  relations.forEach((relation) => { acc[relation] = group; });
  return acc;
}, {});

/**
 * Removes edges of hidden relation groups, then everything no longer connected to the root
 * (edges treated as undirected). Returns the same object when nothing is hidden.
 */
export function filterGraph(graph, hiddenGroups) {
  if (!graph || !hiddenGroups || hiddenGroups.length === 0) return graph;

  const hidden = new Set(hiddenGroups);
  const edges = (graph.edges || []).filter((e) => !hidden.has(GROUP_BY_RELATION[e.relation]));

  const adjacency = new Map();
  const link = (a, b) => {
    if (!adjacency.has(a)) adjacency.set(a, []);
    adjacency.get(a).push(b);
  };
  edges.forEach((e) => { link(e.source, e.target); link(e.target, e.source); });

  const reachable = new Set([graph.root]);
  const queue = [graph.root];
  while (queue.length > 0) {
    const current = queue.shift();
    (adjacency.get(current) || []).forEach((next) => {
      if (!reachable.has(next)) {
        reachable.add(next);
        queue.push(next);
      }
    });
  }

  return {
    ...graph,
    nodes: graph.nodes.filter((n) => reachable.has(n.id)),
    edges: edges.filter((e) => reachable.has(e.source) && reachable.has(e.target)),
  };
}

export function loadHiddenGroups() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY));
    if (!Array.isArray(parsed)) return [];
    return Object.keys(RELATION_GROUPS).filter((g) => parsed.includes(g));
  } catch (e) {
    return [];
  }
}

export function saveHiddenGroups(groups) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(groups));
  } catch (e) {
    // storage unavailable: the preference just is not persisted
  }
}
