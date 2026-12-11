/* global describe, it */
import React from 'react';
import expect from 'expect';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';

import Sample from 'src/models/Sample';
import PolymerSection from 'src/apps/mydb/elements/details/samples/propertiesTab/PolymerSection';

configure({ adapter: new Adapter() });

// POST and PUT /samples take residues as a list of hashes; a residue sent without custom_info is stored with
// custom_info NULL. The properties tab shows the amount in mol (from the loading) and the polymer section.
describe('a polymer sample whose residue has no custom_info', () => {
  const sample = () => new Sample({
    id: 3, short_label: 'S-3', molecule: { id: 1, molecular_weight: 100 }, _contains_residues: true,
    residues: [{ residue_type: 'polymer', custom_info: null }], elemental_compositions: [],
    amount_value: 1, amount_unit: 'g',
  });

  it('gives the amount in mol', () => {
    expect(() => sample().amount_mol).not.toThrow();
    expect(() => sample().convertToGram(1, 'mol')).not.toThrow();
  });

  it('renders the polymer section', () => {
    expect(() => shallow(
      <PolymerSection sample={sample()} parent={{ handleSampleChanged: () => {}, handleAmountChanged: () => {} }} />
    )).not.toThrow();
  });
});
