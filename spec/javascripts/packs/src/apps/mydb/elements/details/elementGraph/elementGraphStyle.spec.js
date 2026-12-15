import expect from 'expect';
import {
  NODE_STYLE, EDGE_STYLE, RELATION_GROUPS, nodeIcon, toReactFlow, EDGE_COLOR,
} from 'src/apps/mydb/elements/details/elementGraph/elementGraphStyle';

const RELATIONS = [
  'split', 'starting_material', 'reactant', 'solvent', 'purification_solvent', 'product', 'well',
  'research_plan_sample', 'research_plan_reaction', 'research_plan_table_sample',
  'research_plan_table_reaction', 'research_plan_wellplate', 'screen_wellplate', 'research_plan_screen',
  'generic_sample', 'generic_wellplate', 'generic_child', 'reference',
];
const NODE_TYPES = [
  'sample', 'reaction', 'wellplate', 'research_plan', 'screen', 'element', 'literature', 'cell_line',
  'device_description', 'vessel', 'sequence_based_macromolecule_sample',
];

describe('elementGraphStyle', () => {
  it('styles every relation', () => {
    RELATIONS.forEach((r) => {
      expect(EDGE_STYLE[r]).toBeDefined();
      expect(typeof EDGE_STYLE[r].label).toBe('string');
      expect(typeof EDGE_STYLE[r].dashed).toBe('boolean');
    });
    expect(EDGE_STYLE.research_plan_table_sample.dashed).toBe(true);
    expect(EDGE_STYLE.reference.dashed).toBe(true);
    expect(EDGE_STYLE.well.label).toBe('in wellplate');
  });

  it('styles every node type', () => {
    NODE_TYPES.forEach((t) => {
      expect(NODE_STYLE[t].color).toBeTruthy();
      expect(NODE_STYLE[t].icon).toBeTruthy();
    });
  });

  it('puts every relation in exactly one group', () => {
    const all = Object.values(RELATION_GROUPS).flat();
    expect([...all].sort()).toEqual([...RELATIONS].sort());
    expect(new Set(all).size).toBe(all.length);
    expect(RELATION_GROUPS.screens).toContain('research_plan_screen');
  });

  it('nodeIcon uses icon_name for generic elements with fallback', () => {
    expect(nodeIcon({ type: 'element', icon_name: 'icon-mof' })).toBe('icon-mof');
    expect(nodeIcon({ type: 'element' })).toBe('fa fa-cube');
    expect(nodeIcon({ type: 'sample' })).toBe('icon-sample');
  });

  describe('toReactFlow', () => {
    const graph = {
      root: 'sample:1',
      nodes: [{ id: 'sample:1', type: 'sample' }, { id: 'reaction:2', type: 'reaction' }],
      edges: [{ id: 'sample:1->reaction:2:reactant', source: 'sample:1', target: 'reaction:2', relation: 'reactant' }],
    };
    const positions = new Map([['sample:1', { x: 0, y: 0 }], ['reaction:2', { x: 260, y: 0 }]]);

    it('keeps ids, marks the root and applies positions', () => {
      const { nodes, edges } = toReactFlow(graph, positions);
      expect(nodes.map((n) => n.id)).toEqual(['sample:1', 'reaction:2']);
      expect(nodes[0].type).toBe('elementNode');
      expect(nodes[0].data.isRoot).toBe(true);
      expect(nodes[1].data.isRoot).toBe(false);
      expect(nodes[1].position).toEqual({ x: 260, y: 0 });
      expect(edges[0]).toMatchObject({
        id: 'sample:1->reaction:2:reactant', source: 'sample:1', target: 'reaction:2',
        label: 'reactant', animated: false, markerEnd: { type: 'arrowclosed' },
      });
    });

    it('dashes dashed relations', () => {
      const g = { ...graph, edges: [{ ...graph.edges[0], relation: 'reference' }] };
      expect(toReactFlow(g, positions).edges[0].style.strokeDasharray).toBeTruthy();
    });

    it('styles edges and labels inline so that the image export keeps them', () => {
      const [edge] = toReactFlow(graph, positions).edges;
      expect(edge.style).toMatchObject({ stroke: EDGE_COLOR, fill: 'none' });
      expect(edge.labelBgStyle).toEqual({ fill: '#ffffff' });
      expect(edge.labelStyle.fontSize).toBe(10);
    });
  });
});
