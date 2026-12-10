/* global describe, it, beforeEach, afterEach */
import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { configure, mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';

import TextTemplateActions from 'src/stores/alt/actions/TextTemplateActions';
import { StoreContext } from 'src/stores/mobx/RootStore';
import DeviceDescriptionAnalyses
  from 'src/apps/mydb/elements/details/deviceDescriptions/analysesTab/AnalysesContainer';
import SbmmSampleAnalyses
  from 'src/apps/mydb/elements/details/sequenceBasedMacromoleculeSamples/analysesTab/AnalysesContainer';

configure({ adapter: new Adapter() });

// POST /api/v1/sequence_based_macromolecule_samples takes the container as optional and saves the sample without one
// when none is sent; POST /device_descriptions did the same before it was given a root container on create, so
// such rows exist. The entities send container null for them.
describe('analyses tab of an element stored without container', () => {
  const mountWith = (stores, node) => mount(<StoreContext.Provider value={stores}>{node}</StoreContext.Provider>);

  beforeEach(() => sinon.stub(TextTemplateActions, 'fetchTextTemplates'));
  afterEach(() => sinon.restore());

  it('shows the analyses tab of a device description', () => {
    const deviceDescriptions = {
      device_description: { id: 1, container: null },
      analysis_mode: 'edit',
      analysis_comment_box: false,
    };
    const tab = mountWith({ deviceDescriptions }, <DeviceDescriptionAnalyses readonly={false} />);
    expect(tab.text()).toContain('There are currently no Analyses.');
  });

  it('shows the analyses tab of a sequence based macromolecule sample', () => {
    const sequenceBasedMacromoleculeSamples = {
      sequence_based_macromolecule_sample: { id: 1, container: null },
      analysis_mode: 'edit',
      analysis_comment_box: false,
    };
    const tab = mountWith({ sequenceBasedMacromoleculeSamples }, <SbmmSampleAnalyses readonly={false} />);
    expect(tab.text()).toContain('There are currently no Analyses.');
  });
});
