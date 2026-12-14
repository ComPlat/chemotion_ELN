/* global describe, it */
import React from 'react';
import expect from 'expect';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import WellplateModel from 'src/models/Wellplate';
import Wellplate from 'src/apps/mydb/elements/details/wellplates/designerTab/Wellplate';
import WellDetails from 'src/apps/mydb/elements/details/wellplates/designerTab/WellDetails';

configure({ adapter: new Adapter() });

const well = (id, x, y, extra = {}) => ({
  id, type: 'well', position: { x, y }, sample: null, readouts: [{ value: '', unit: '' }],
  additive: null, color_code: null, label: 'Molecular structure', ...extra,
});

const renderDesigner = (wellplate) => shallow(<Wellplate wellplate={wellplate} handleWellsChange={() => {}} />);

describe('designer Wellplate (incomplete records)', () => {
  // PUT /api/v1/wellplates/:id takes well positions unchecked, and wells.position_x/y are nullable.
  it('renders a wellplate holding a well below its last row', () => {
    const wellplate = new WellplateModel({
      id: 5, type: 'wellplate', width: 2, height: 1, readout_titles: ['Readout'],
      wells: [well(1, 1, 1), well(2, 2, 1), well(3, 1, 2)],
    });
    expect(() => renderDesigner(wellplate)).not.toThrow();
  });

  it('renders a wellplate holding a well without a position', () => {
    const wellplate = new WellplateModel({
      id: 6, type: 'wellplate', width: 1, height: 1, readout_titles: ['Readout'],
      wells: [well(1, 1, 1), well(2, null, null)],
    });
    expect(() => renderDesigner(wellplate)).not.toThrow();
  });
});

describe('WellDetails (incomplete records)', () => {
  // readout_titles is a nullable column that PUT /api/v1/wellplates/:id writes as sent.
  it('renders the readouts of a well when the wellplate has no readout titles', () => {
    const w = new WellplateModel({
      id: 7, type: 'wellplate', width: 1, height: 1, readout_titles: null,
      wells: [well(1, 1, 1, { readouts: [{ value: '3', unit: 'mM' }] })],
    }).wells[0];
    expect(() => shallow(
      <WellDetails well={w} readoutTitles={null} handleClose={() => {}} onChange={() => {}} readOnly />
    )).not.toThrow();
  });

  // wells.readouts is jsonb that the same route writes as sent.
  it('renders a well whose readouts hold a null entry', () => {
    const w = new WellplateModel({
      id: 8, type: 'wellplate', width: 1, height: 1, readout_titles: ['A', 'B'],
      wells: [well(1, 1, 1, { readouts: [null, { value: '3', unit: 'mM' }] })],
    }).wells[0];
    expect(() => shallow(
      <WellDetails well={w} readoutTitles={['A', 'B']} handleClose={() => {}} onChange={() => {}} readOnly />
    )).not.toThrow();
  });
});
