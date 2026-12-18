import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import NumeralInputWithUnitsCompo from 'src/apps/mydb/elements/details/NumeralInputWithUnitsCompo';

configure({ adapter: new Adapter() });

describe('NumeralInputWithUnitsCompo', () => {
  const clearAndBlur = (props) => {
    const onChange = sinon.spy();
    const wrapper = shallow(
      <NumeralInputWithUnitsCompo value={0.5} unit="n" metricPrefix="n" metricPrefixes={['n']} onChange={onChange} {...props} />
    );
    const input = { value: '', selectionStart: 0, focus: () => {} };
    wrapper.instance()._handleInputValueChange({ target: input });
    // The parent stores the value typed so far, which the blur then reads back from props.
    wrapper.setProps({ value: onChange.lastCall.args[0].value });
    wrapper.instance()._handleInputValueBlur();
    return onChange.lastCall.args[0].value;
  };

  it('reports a number after the field is cleared and left', () => {
    expect(clearAndBlur({})).toEqual(0);
  });

  it('reports no value after the field is cleared and left when empty values are allowed', () => {
    expect(clearAndBlur({ allowEmpty: true })).toBe(null);
  });
});
