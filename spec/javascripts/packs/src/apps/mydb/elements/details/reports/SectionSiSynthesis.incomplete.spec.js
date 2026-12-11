import React from 'react';
import expect from 'expect';
import Enzyme, { mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import sinon from 'sinon';

import QuillViewer from 'src/components/QuillViewer';

import SectionSiSynthesis from 'src/apps/mydb/elements/details/reports/SectionSiSynthesis';
import SectionSiSynthesisStdRxn from 'src/apps/mydb/elements/details/reports/SectionSiSynthesisStdRxn';

Enzyme.configure({ adapter: new Adapter() });

const reactionObj = (overrides = {}) => ({
  id: 1,
  type: 'reaction',
  role: null,
  name: 'R1',
  short_label: 'AB-R1',
  svgPath: '',
  products: [],
  starting_materials: [],
  reactants: [],
  solvents: [],
  purification_solvents: [],
  description: { ops: [] },
  observation: { ops: [] },
  dangerous_products: [],
  references: [],
  ...overrides,
});

const props = (obj) => ({
  previewObjs: [obj],
  configs: { Showallchemi: true },
  molSerials: [],
  settings: {},
});

[['SectionSiSynthesis', SectionSiSynthesis], ['SectionSiSynthesisStdRxn', SectionSiSynthesisStdRxn]]
  .forEach(([name, Section]) => {
    describe(`${name} with incomplete records`, () => {
      // Quill cannot create its blots in jsdom; the viewer content is not under test.
      beforeEach(() => sinon.stub(QuillViewer.prototype, 'initQuill'));
      afterEach(() => sinon.restore());

      it('renders a reaction with an empty dangerous_products list (control)', () => {
        expect(() => mount(<Section {...props(reactionObj())} />)).not.toThrow();
      });

      it('renders a reaction whose dangerous_products is null', () => {
        expect(() => mount(<Section {...props(reactionObj({ dangerous_products: null }))} />)).not.toThrow();
      });
    });
  });
