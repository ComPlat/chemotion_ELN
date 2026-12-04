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
      it(`asks the server to draw ${label} from the molfile`, async () => {
        const wrapper = render();
        wrapper.setState({ showStructureEditor: true });

        wrapper.instance().handleStructureEditorSave('new molfile', svg);
        await settle();

        expect(updateSVGFile.calledOnceWith('', false, 'new molfile')).toBe(true);
        expect(onChange.firstCall.args).toEqual([{ sdf_file: 'new molfile', svg_file: 'new.svg' }, 'f1']);
        expect(wrapper.state('loadingMolecule')).toBe(false);
        expect(wrapper.state('showStructureEditor')).toBe(false);
      });

      it(`keeps the field as it is for ${label} and no molfile`, async () => {
        const wrapper = render();
        wrapper.setState({ showStructureEditor: true });

        wrapper.instance().handleStructureEditorSave('', svg);
        await settle();

        expect(updateSVGFile.called).toBe(false);
        expect(onChange.called).toBe(false);
        expect(field.value).toEqual({ sdf_file: 'old molfile', svg_file: 'previous.svg' });
        expect(wrapper.state('showStructureEditor')).toBe(false);
      });
    });

    describe('for a drawing with shapes', () => {
      const shapes = 'molfile\nM  END\n> <PolymersList>\n0/95/1.00-1.00\n$$$$\n';

      it('asks the server for the picture even when the editor gives none', async () => {
        const wrapper = render();

        wrapper.instance().handleStructureEditorSave(shapes, null);
        await settle();

        expect(updateSVGFile.calledOnceWith('', false, shapes)).toBe(true);
        expect(onChange.firstCall.args).toEqual([{ sdf_file: shapes, svg_file: 'new.svg' }, 'f1']);
      });

      it('shows no picture when the server cannot draw it', async () => {
        updateSVGFile.returns(Promise.resolve({ svg_path: null }));
        const wrapper = render();

        wrapper.instance().handleStructureEditorSave(shapes, '<svg></svg>');
        await settle();

        expect(onChange.firstCall.args).toEqual([{ sdf_file: shapes, svg_file: null }, 'f1']);
        expect(wrapper.state('loadingMolecule')).toBe(false);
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
