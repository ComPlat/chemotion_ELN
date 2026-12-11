/* global describe, it */
import React from 'react';
import expect from 'expect';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import ReactFlow from 'reactflow';
import ResearchplanFlowDisplay from 'src/apps/mydb/elements/details/screens/ResearchplanFlowDisplay';

configure({ adapter: new Adapter() });

// MCP edit_screen_contents checks only that nodes is an array of objects, and POST /screens takes
// component_graph_data as any JSON: nodes without a position, null nodes, nodes as an object, and edges to
// nodes that are not there can be stored. React Flow reads node.position.x and throws on them.
describe('ResearchplanFlowDisplay with a component graph of another shape', () => {
  const flowConfiguration = { preview: { onNodeDoubleClick: () => {} }, editor: { onSave: () => {} } };
  const flowProps = (initialData) => shallow(
    <ResearchplanFlowDisplay
      initialData={initialData}
      researchplans={[{ id: 5, name: 'Plan 5' }]}
      flowConfiguration={flowConfiguration}
      readOnly
    />
  ).find(ReactFlow).props();

  it('gives a node without a position the origin and drops null nodes', () => {
    const { nodes } = flowProps({ nodes: [{ id: '5' }, null, { id: '6', position: { x: 3, y: 4 } }], edges: [] });
    expect(nodes.map(({ id, position }) => [id, position])).toEqual([
      ['5', { x: 0, y: 0 }], ['6', { x: 3, y: 4 }],
    ]);
  });

  it('takes nodes and edges that are not lists as empty', () => {
    const { nodes, edges } = flowProps({ nodes: {}, edges: 'none' });
    expect(nodes).toEqual([]);
    expect(edges).toEqual([]);
  });

  it('drops edges to nodes that are not there', () => {
    const { edges } = flowProps({
      nodes: [{ id: '5', position: { x: 0, y: 0 } }, { id: '6', position: { x: 1, y: 1 } }],
      edges: [{ id: 'a', source: '5', target: '6' }, { id: 'b', source: '5', target: '9' }, null],
    });
    expect(edges.map(({ id }) => id)).toEqual(['a']);
  });
});
