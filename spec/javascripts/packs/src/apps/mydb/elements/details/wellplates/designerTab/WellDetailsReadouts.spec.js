/* global describe, it */
import React from 'react';
import expect from 'expect';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';

import WellDetails from 'src/apps/mydb/elements/details/wellplates/designerTab/WellDetails';

configure({ adapter: new Adapter() });

// PUT /wellplates stores a well's readouts as sent (WellplateUpdater), so they can be an object instead of a list.
describe('WellDetails of a well whose readouts are not a list', () => {
  it('shows the well without readouts', () => {
    const well = { id: 1, alphanumericPosition: 'A1', readouts: { value: 1, unit: 'mg' }, label: '', color_code: null };
    expect(() => shallow(
      <WellDetails well={well} readoutTitles={['Mass']} handleClose={() => {}} onChange={() => {}} readOnly />
    )).not.toThrow();
  });
});
