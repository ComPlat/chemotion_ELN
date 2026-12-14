/* global describe, it */
import React from 'react';
import expect from 'expect';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';

import SampleForm from 'src/apps/mydb/elements/details/samples/propertiesTab/SampleForm';
import { AnalysesHeader } from 'src/apps/mydb/elements/details/samples/analysesTab/SampleDetailsContainersAux';
import Container from 'src/models/Container';
import Sample from 'src/models/Sample';

configure({ adapter: new Adapter() });

// POST /samples with neither molfile nor molecule_id (and decoupled false) saves molecule_id NULL; SampleEntity then
// sends molecule null and molecule_name_hash {}.
const sampleWithoutMolecule = () => new Sample({
  id: 7, short_label: 'S-7', name: 'S', molecule: null, molfile: null, decoupled: false, stereo: null,
  molecule_name_hash: {}, molecule_names: [], can_update: true, xref: {}, container: Container.init(),
});

describe('a sample without molecule', () => {
  it('shows the molecule name input of its properties tab', () => {
    const form = new SampleForm({
      sample: sampleWithoutMolecule(),
      handleSampleChanged: () => {},
      showStructureEditor: () => {},
      customizableField: () => {},
      decoupleMolecule: () => {},
    });
    form.state = { ...form.state, isMolNameLoading: false, moleculeNameInputValue: '' };
    expect(() => shallow(<div>{form.moleculeInput()}</div>)).not.toThrow();
  });

  ['other', null, 'CHMO:0000470 | mass spectrometry (MS)', 'CHMO:0000593 | 1H nuclear magnetic resonance spectroscopy (1H NMR)']
    .forEach((kind) => {
      it(`shows the header of an analysis of kind ${kind}`, () => {
        const container = Container.buildAnalysis();
        container.extended_metadata.kind = kind;
        container.extended_metadata.status = 'Confirmed';
        expect(() => shallow(<AnalysesHeader container={container} sample={sampleWithoutMolecule()} />))
          .not.toThrow();
      });
    });
});
