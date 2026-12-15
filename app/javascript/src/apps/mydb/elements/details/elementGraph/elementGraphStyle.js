export const NODE_STYLE = {
  sample: { color: '#2e7d32', icon: 'icon-sample' },
  reaction: { color: '#1565c0', icon: 'icon-reaction' },
  wellplate: { color: '#6a1b9a', icon: 'icon-wellplate' },
  research_plan: { color: '#ef6c00', icon: 'icon-research_plan' },
  screen: { color: '#00838f', icon: 'icon-screen' },
  element: { color: '#546e7a', icon: 'fa fa-cube' },
  literature: { color: '#795548', icon: 'fa fa-book' },
  cell_line: { color: '#ad1457', icon: 'icon-cell_line' },
  device_description: { color: '#3949ab', icon: 'icon-device_description' },
  vessel: { color: '#00695c', icon: 'icon-vessel' },
  sequence_based_macromolecule_sample: { color: '#9e9d24', icon: 'icon-sequence_based_macromolecule_sample' },
};

export const EDGE_STYLE = {
  split: { label: 'split', dashed: false },
  starting_material: { label: 'starting material', dashed: false },
  reactant: { label: 'reactant', dashed: false },
  solvent: { label: 'solvent', dashed: false },
  purification_solvent: { label: 'purification solvent', dashed: false },
  product: { label: 'product', dashed: false },
  well: { label: 'in wellplate', dashed: false },
  research_plan_sample: { label: 'in research plan', dashed: false },
  research_plan_reaction: { label: 'in research plan', dashed: false },
  research_plan_table_sample: { label: 'in research plan table', dashed: true },
  research_plan_table_reaction: { label: 'in research plan table', dashed: true },
  research_plan_wellplate: { label: 'in research plan', dashed: false },
  screen_wellplate: { label: 'in screen', dashed: false },
  research_plan_screen: { label: 'in research plan', dashed: false },
  generic_sample: { label: 'linked', dashed: false },
  generic_wellplate: { label: 'linked', dashed: false },
  generic_child: { label: 'child', dashed: false },
  reference: { label: 'reference', dashed: true },
};

// Every relation belongs to exactly one group (used by the relation filter).
export const RELATION_GROUPS = {
  splits: ['split', 'generic_child'],
  reactions: ['starting_material', 'reactant', 'solvent', 'purification_solvent', 'product'],
  wellplates: ['well'],
  researchPlans: [
    'research_plan_sample',
    'research_plan_reaction',
    'research_plan_table_sample',
    'research_plan_table_reaction',
    'research_plan_wellplate',
  ],
  screens: ['screen_wellplate', 'research_plan_screen'],
  genericElements: ['generic_sample', 'generic_wellplate'],
  references: ['reference'],
};

const DEFAULT_NODE_STYLE = { color: '#757575', icon: 'fa fa-file-o' };
export const EDGE_COLOR = '#9e9e9e';

const DEFAULT_EDGE_STYLE = { label: '', dashed: false };

export function nodeStyle(node) {
  return NODE_STYLE[node?.type] || DEFAULT_NODE_STYLE;
}

export function nodeIcon(node) {
  if (node?.type === 'element') {
    return node.icon_name || NODE_STYLE.element.icon;
  }
  return nodeStyle(node).icon;
}

export function toReactFlow(graph, positions) {
  const { root, nodes = [], edges = [] } = graph || {};

  return {
    nodes: nodes.map((node) => ({
      id: node.id,
      type: 'elementNode',
      position: positions?.get(node.id) || { x: 0, y: 0 },
      data: { ...node, isRoot: node.id === root },
    })),
    edges: edges.map((edge) => {
      const { label, dashed } = EDGE_STYLE[edge.relation] || DEFAULT_EDGE_STYLE;
      return {
        id: edge.id,
        source: edge.source,
        target: edge.target,
        label,
        animated: false,
        // Inline SVG styles instead of the reactflow stylesheet: the image export clones the edge
        // SVG without its CSS classes, so class-based styles (stroke, label background) are lost.
        markerEnd: { type: 'arrowclosed', color: EDGE_COLOR },
        style: {
          stroke: EDGE_COLOR, strokeWidth: 1, fill: 'none', ...(dashed ? { strokeDasharray: '5 4' } : {}),
        },
        labelStyle: { fill: '#424242', fontSize: 10 },
        labelBgStyle: { fill: '#ffffff' },
      };
    }),
  };
}
