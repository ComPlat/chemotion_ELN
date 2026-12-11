/* global describe, it */
import expect from 'expect';
import Screen from 'src/models/Screen';

describe('Screen (incomplete records)', () => {
  describe('componentGraphData', () => {
    // create_elements (MCP) and the ELN create route store component_graph_data as null,
    // and edit_screen_contents clears it with null.
    it('gives an empty graph when component_graph_data is null', () => {
      const screen = new Screen({ id: 1, name: 'Screen', type: 'screen', component_graph_data: null });
      expect(screen.componentGraphData.nodes).toEqual([]);
      expect(screen.componentGraphData.edges).toEqual([]);
    });
  });
});
