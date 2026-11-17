import React from 'react';
import { Button, Form } from 'react-bootstrap';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import expect from 'expect';
import sinon from 'sinon';

import ReactionMaterialComponentsGroup
  from 'src/apps/mydb/elements/details/reactions/schemeTab/ReactionMaterialComponentsGroup';
import NumeralInputWithUnitsCompo from 'src/apps/mydb/elements/details/NumeralInputWithUnitsCompo';

configure({ adapter: new Adapter() });

describe('ReactionMaterialComponentsGroup mass display', () => {
  it('cycles display units without changing the stored mass or allowing amount edits', () => {
    const component = { id: 1, amount_g: 0.384615, reference: true };
    const onComponentMetricsChange = sinon.spy();
    const wrapper = shallow(
      <ReactionMaterialComponentsGroup
        sampleId={231}
        components={[component]}
        onComponentMetricsChange={onComponentMetricsChange}
      />
    );
    const massField = wrapper.find(NumeralInputWithUnitsCompo)
      .filterWhere((field) => field.prop('unit') === 'g').dive();

    try {
      expect(massField.find(Button).text()).toBe('g');
      expect(massField.find(Form.Control).prop('value')).toBe('0.384615');
      [['μg', '384615'], ['mg', '384.615'], ['g', '0.384615']].forEach(([unit, value]) => {
        expect(() => massField.find(Button).simulate('click')).not.toThrow();
        expect(massField.find(Button).text()).toBe(unit);
        expect(massField.find(Form.Control).prop('value')).toBe(value);
        expect(massField.find(Form.Control).prop('disabled')).toBe(true);
        expect(component.amount_g).toBe(0.384615);
      });
      sinon.assert.notCalled(onComponentMetricsChange);
    } finally {
      massField.unmount();
      wrapper.unmount();
    }
  });
});
