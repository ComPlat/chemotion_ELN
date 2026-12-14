/* eslint-disable no-undef */
import React from 'react';
import { Button } from 'react-bootstrap';
import Enzyme, { shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import expect from 'expect';
import sinon from 'sinon';
import NumericInputUnit from 'src/apps/mydb/elements/details/NumericInputUnit';

Enzyme.configure({ adapter: new Adapter() });

// PUT /chemicals stores chemical_data as sent, so an amount can come with a unit the unit toggle does not know.
describe('NumericInputUnit with a stored unit it cannot convert', () => {
  it('keeps the amount and its unit when the unit button is clicked', () => {
    const onInputChange = sinon.spy();
    const wrapper = shallow(
      <NumericInputUnit field="chemical_amount_in_g" unit="kg" numericValue={2} onInputChange={onInputChange} />
    );
    expect(() => wrapper.find(Button).simulate('click')).not.toThrow();
    expect(onInputChange.calledWith(2, 'kg')).toBe(true);
  });
});
