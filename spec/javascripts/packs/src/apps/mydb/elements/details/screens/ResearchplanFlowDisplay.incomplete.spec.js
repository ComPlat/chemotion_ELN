/* global describe, it */
import React from 'react';
import expect from 'expect';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import Screen from 'src/models/Screen';
import ResearchplanFlowDisplay from 'src/apps/mydb/elements/details/screens/ResearchplanFlowDisplay';

configure({ adapter: new Adapter() });

// MCP create_elements and the ELN create route store component_graph_data as null, and MCP
// edit_screen_contents clears it with null. ScreenDetails renders this graph on every screen it opens.
describe('ResearchplanFlowDisplay (incomplete records)', () => {
  const flowConfiguration = { preview: { onNodeDoubleClick: () => {} }, editor: { onSave: () => {} } };

  it('renders a screen whose component_graph_data is null', () => {
    const screen = new Screen({
      id: 7, name: 'Screen', type: 'screen', component_graph_data: null, research_plans: [], wellplates: [],
    });
    expect(() => shallow(
      <ResearchplanFlowDisplay
        initialData={screen.componentGraphData}
        researchplans={screen.research_plans}
        flowConfiguration={flowConfiguration}
        readOnly
      />
    )).not.toThrow();
  });

  it('renders when initialData itself is null', () => {
    expect(() => shallow(
      <ResearchplanFlowDisplay initialData={null} researchplans={[]} flowConfiguration={flowConfiguration} readOnly />
    )).not.toThrow();
  });
});
