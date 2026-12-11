/* global describe, it */
import React from 'react';
import expect from 'expect';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';

import SampleGroupMoleculeHeader from 'src/apps/mydb/elements/list/sample/SampleGroupMoleculeHeader';
import SampleGroupItem from 'src/apps/mydb/elements/list/sample/SampleGroupItem';
import Sample from 'src/models/Sample';

configure({ adapter: new Adapter() });

// POST /api/v1/samples with neither molfile nor molecule_id (and decoupled false) saves molecule_id NULL,
// and PUT /api/v1/samples/:id takes xref as an optional Hash, so it can be stored as null.
describe('sample list with incomplete records', () => {
  const sampleWithoutMolecule = () => new Sample({
    id: 7, short_label: 'S-7', molecule: null, molfile: null, decoupled: false, stereo: null,
  });

  it('groups a sample without a molecule', () => {
    expect(() => sampleWithoutMolecule().getMoleculeId()).not.toThrow();
  });

  it('renders the group header of a sample without a molecule', () => {
    expect(() => shallow(<SampleGroupMoleculeHeader sample={sampleWithoutMolecule()} />)).not.toThrow();
  });

  it('renders an inventory sample whose xref is null', () => {
    const sample = new Sample({
      id: 8, short_label: 'S-8', molecule: { id: 1 }, inventory_sample: true, xref: null,
    });
    expect(() => shallow(<SampleGroupItem sample={sample} showDetails={() => {}} />)).not.toThrow();
  });
});
