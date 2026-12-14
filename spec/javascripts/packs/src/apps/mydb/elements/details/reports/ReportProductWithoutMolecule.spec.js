/* global describe, it, beforeEach, afterEach */
import React from 'react';
import expect from 'expect';
import Enzyme, { mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import sinon from 'sinon';

import QuillViewer from 'src/components/QuillViewer';
import SectionSiSynthesis from 'src/apps/mydb/elements/details/reports/SectionSiSynthesis';
import SectionSiSynthesisStdRxn from 'src/apps/mydb/elements/details/reports/SectionSiSynthesisStdRxn';
import { SectionReaction } from 'src/apps/mydb/elements/details/reports/SectionReaction';
import SectionReactionList from 'src/apps/mydb/elements/details/reports/SectionReactionList';
import { UserSerial } from 'src/utilities/ReportHelper';

Enzyme.configure({ adapter: new Adapter() });

// POST /samples saves a sample without molecule when it has neither molfile nor molecule_id, and such a sample can
// be a product of a reaction. The report store collects these products (f1747db92); the report sections read them.
const productWithoutMolecule = () => ({
  id: 3,
  molecule: null,
  svgPath: '',
  xref: {},
  elemental_compositions: [],
  analyses: [],
  equivalent: 1,
  amount_g: 0.1,
  amount_mol: 0.001,
  showedName: () => 'P',
});

const reactionObj = (overrides = {}) => ({
  id: 1,
  type: 'reaction',
  role: null,
  name: 'R1',
  short_label: 'AB-R1',
  svgPath: '',
  products: [productWithoutMolecule()],
  starting_materials: [],
  reactants: [],
  solvents: [],
  purification_solvents: [],
  description: { ops: [] },
  observation: { ops: [] },
  dangerous_products: [],
  references: [],
  literatures: [],
  ...overrides,
});

// the serials of the molecules of the other reactions in the report
const molSerials = [{ mol: { id: 11 }, value: '1' }];
const settings = {
  Name: true, Formula: true, CAS: true, MolecularMas: true, ExactMass: true, EA: true, Smiles: true, InChI: true,
};

describe('report sections with a product without molecule', () => {
  beforeEach(() => sinon.stub(QuillViewer.prototype, 'initQuill'));
  afterEach(() => sinon.restore());

  it('gives no serial for a missing molecule', () => {
    expect(UserSerial(null, molSerials)).toEqual('xx');
  });

  [['SectionSiSynthesis', SectionSiSynthesis], ['SectionSiSynthesisStdRxn', SectionSiSynthesisStdRxn]]
    .forEach(([name, Section]) => {
      it(`renders ${name}`, () => {
        expect(() => mount(
          <Section previewObjs={[reactionObj()]} configs={{ Showallchemi: true }} molSerials={molSerials} settings={settings} />
        )).not.toThrow();
      });
    });

  it('renders the analyses of the product in the standard report', () => {
    const product = {
      ...productWithoutMolecule(),
      analysesPresent: () => true,
      analyses: [{ id: 5, kind: 'NMR', description: '', extended_metadata: { content: { ops: [] } } }],
    };
    const section = mount(
      <SectionReaction reaction={reactionObj({ products: [product] })} settings={{ analysis: true }} configs={{}} />
    );
    expect(section.text()).toContain('Analysis');
  });

  it('renders the reaction list', () => {
    const list = mount(<SectionReactionList objs={[reactionObj()]} molSerials={molSerials} />);
    expect(list.find('tbody tr').length).toEqual(1);
  });
});
