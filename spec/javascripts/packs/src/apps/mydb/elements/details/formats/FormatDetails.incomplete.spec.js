/* global describe, it, beforeEach, afterEach */
import React from 'react';
import expect from 'expect';
import Enzyme, { mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import sinon from 'sinon';

import QuillViewer from 'src/components/QuillViewer';
import FormatDetails from 'src/apps/mydb/elements/details/formats/FormatDetails';
import { formatAnalysisContent } from 'src/utilities/ElementUtils';

Enzyme.configure({ adapter: new Adapter() });

// ContainerEntity leaves content out of an analysis's extended_metadata when none is stored, as for an analysis
// saved through PUT /containers or an older or imported one.
describe('analyses formatting of an analysis without content', () => {
  const analysis = () => ({ id: 5, name: 'NMR 1', extended_metadata: { kind: 'CHMO:0000593 | 1H NMR' } });
  const sample = () => ({
    type: 'Sample', id: 1, short_label: 'S1', analyses: [analysis()], children: [],
  });

  beforeEach(() => sinon.stub(QuillViewer.prototype, 'initQuill'));
  afterEach(() => sinon.restore());

  it('lists the analysis', () => {
    const details = mount(
      <FormatDetails list={[sample()]} onSave={() => {}} onFormat={() => {}} onClose={() => {}} />
    );
    expect(details.text()).toContain('Analysis name: NMR 1');
  });

  it('formats the analysis as empty', () => {
    expect(formatAnalysisContent(analysis()).ops).toEqual([{ insert: '\n' }]);
  });

  it('formats an analysis whose content has no text', () => {
    const empty = { ...analysis(), extended_metadata: { kind: 'NMR', content: { ops: [] } } };
    expect(formatAnalysisContent(empty).ops).toEqual([{ insert: '\n' }]);
  });

  it('formats the empty content a new analysis gets', () => {
    const blank = { ...analysis(), extended_metadata: { kind: 'NMR', content: { ops: [{ insert: '\n' }] } } };
    expect(formatAnalysisContent(blank).ops).toEqual([{ insert: '\n' }]);
  });
});
