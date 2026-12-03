/* global describe, it, beforeEach, afterEach */

import React from 'react';
import expect from 'expect';
import Enzyme, { shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import sinon from 'sinon';
// Loaded first: Component extends Sample through a circular import, which only resolves in this order.
import 'src/models/Component';
import ResearchPlanDetailsFieldKetcher from 'src/apps/mydb/elements/details/researchPlans/researchPlanTab/ResearchPlanDetailsFieldKetcher';
import ResearchPlansFetcher from 'src/fetchers/ResearchPlansFetcher';

Enzyme.configure({ adapter: new Adapter() });

describe('ResearchPlanDetailsFieldKetcher', () => {
  describe('.handleStructureEditorSave()', () => {
    let updateSVGFile;
    let onChange;
    let field;

    const render = () => shallow(React.createElement(ResearchPlanDetailsFieldKetcher, {
      field, index: 0, disabled: false, onChange, edit: true,
    }));
    const settle = () => new Promise((resolve) => { setTimeout(resolve, 0); });

    beforeEach(() => {
      updateSVGFile = sinon.stub(ResearchPlansFetcher, 'updateSVGFile')
        .returns(Promise.resolve({ svg_path: 'new.svg' }));
      onChange = sinon.spy();
      field = { id: 'f1', type: 'ketcher', value: { sdf_file: 'old molfile', svg_file: 'previous.svg' } };
    });

    afterEach(() => {
      updateSVGFile.restore();
    });

    [['an empty picture', ''], ['a blank picture', '  \n'], ['no picture', null]].forEach(([label, svg]) => {
      it(`keeps the previous picture and sends nothing for ${label}`, async () => {
        const wrapper = render();
        wrapper.setState({ showStructureEditor: true });

        wrapper.instance().handleStructureEditorSave('new molfile', svg);
        await settle();

        expect(updateSVGFile.called).toBe(false);
        expect(onChange.calledOnce).toBe(true);
        expect(onChange.firstCall.args).toEqual([{ sdf_file: 'new molfile', svg_file: 'previous.svg' }, 'f1']);
        expect(wrapper.state('loadingMolecule')).toBe(false);
        expect(wrapper.state('showStructureEditor')).toBe(false);
      });
    });

    it('stores a picture the editor provides', async () => {
      const wrapper = render();

      wrapper.instance().handleStructureEditorSave('new molfile', '<svg></svg>');
      await settle();

      expect(updateSVGFile.calledOnceWith('<svg></svg>', false, 'new molfile')).toBe(true);
      expect(onChange.firstCall.args).toEqual([{ sdf_file: 'new molfile', svg_file: 'new.svg' }, 'f1']);
    });
  });
});
