/* global describe, it, beforeEach, afterEach */
import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { configure, mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';

import ElementStore from 'src/stores/alt/stores/ElementStore';
import Container from 'src/models/Container';
import TextTemplateActions from 'src/stores/alt/actions/TextTemplateActions';
import { StoreContext } from 'src/stores/mobx/RootStore';
import DeviceDescriptionAnalyses
  from 'src/apps/mydb/elements/details/deviceDescriptions/analysesTab/AnalysesContainer';
import SbmmSampleAnalyses
  from 'src/apps/mydb/elements/details/sequenceBasedMacromoleculeSamples/analysesTab/AnalysesContainer';
import CellLineAnalyses from 'src/apps/mydb/elements/details/cellLines/analysesTab/AnalysesContainer';

configure({ adapter: new Adapter() });

// POST /api/v1/device_descriptions, /cell_lines and /sequence_based_macromolecule_samples store the root container
// as sent, so a container without children gives a root container without analyses container.
describe('analyses tab of an element whose root container has no children', () => {
  const rootWithoutChildren = () => ({ id: 7, container_type: 'root', description: '', children: [] });
  const mountWith = (stores, node) => mount(<StoreContext.Provider value={stores}>{node}</StoreContext.Provider>);

  beforeEach(() => sinon.stub(TextTemplateActions, 'fetchTextTemplates'));
  afterEach(() => sinon.restore());

  it('shows the analyses tab of a device description', () => {
    const deviceDescriptions = {
      device_description: { id: 1, container: rootWithoutChildren() },
      analysis_mode: 'edit',
      analysis_comment_box: false,
    };
    const tab = mountWith({ deviceDescriptions }, <DeviceDescriptionAnalyses readonly={false} />);
    expect(tab.text()).toContain('There are currently no Analyses.');
  });

  it('shows the analyses tab of a sequence based macromolecule sample', () => {
    const sequenceBasedMacromoleculeSamples = {
      sequence_based_macromolecule_sample: { id: 1, container: rootWithoutChildren() },
      analysis_mode: 'edit',
      analysis_comment_box: false,
    };
    const tab = mountWith({ sequenceBasedMacromoleculeSamples }, <SbmmSampleAnalyses readonly={false} />);
    expect(tab.text()).toContain('There are currently no Analyses.');
  });

  it('shows the analyses tab of a cell line and adds an analysis', () => {
    const cellLine = { id: 'c1', container: rootWithoutChildren() };
    sinon.stub(ElementStore, 'getState').returns({ currentElement: cellLine });
    const cellLineDetailsStore = {
      addEmptyContainer: () => Container.buildAnalysis(),
      cellLines: () => ({ setChanged: () => {} }),
    };
    const tab = mountWith(
      { cellLineDetailsStore },
      <CellLineAnalyses item={{ id: 'c1' }} readOnly={false} setToDirty={() => {}} />
    );
    expect(tab.text()).toContain('There are currently no analyses');

    // the new analysis renders with drag and drop, which this spec does not set up
    const analysesTab = tab.find('AnalysesContainer').instance();
    tab.unmount();
    analysesTab.handleAdd();
    expect(cellLine.container.children.map((c) => c.container_type)).toEqual(['analyses']);
    expect(cellLine.container.children[0].children.map((c) => c.container_type)).toEqual(['analysis']);
  });
});
