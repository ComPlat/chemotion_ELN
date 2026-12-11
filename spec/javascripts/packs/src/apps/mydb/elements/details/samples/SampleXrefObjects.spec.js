/* global describe, it */
import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { configure, mount, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';

// eslint-disable-next-line no-unused-vars
import ElementStore from 'src/stores/alt/stores/ElementStore';
import SampleDetails from 'src/apps/mydb/elements/details/samples/SampleDetails';
import SampleGroupItem from 'src/apps/mydb/elements/list/sample/SampleGroupItem';
import Sample from 'src/models/Sample';

configure({ adapter: new Adapter() });

// PUT /api/v1/samples/:id takes xref as any Hash, so its inventory label and CAS number can be stored as objects.
describe('sample whose xref holds objects', () => {
  const sampleWith = (xref) => new Sample({
    id: 8, short_label: 'S-8', name: 'n', molecule: { id: 1, cas: [] }, inventory_sample: true, xref,
  });

  [{}, { label: 'x' }, []].forEach((label) => {
    it(`lists an inventory sample whose inventory label is ${JSON.stringify(label)}`, () => {
      const badges = shallow(<SampleGroupItem sample={sampleWith({ inventory_label: label })} showDetails={() => {}} />)
        .find('Badge');

      // the list row mounts each badge; an object as its child throws
      badges.forEach((badge) => expect(() => mount(badge.getElement()).unmount()).not.toThrow());
    });
  });

  it('lists the inventory label of an inventory sample', () => {
    const wrapper = shallow(<SampleGroupItem sample={sampleWith({ inventory_label: 'CHI-1' })} showDetails={() => {}} />);

    expect(wrapper.find('Badge').filterWhere((b) => b.prop('children') === 'CHI-1').length).toBe(1);
  });

  [{}, { cas: '50-00-0' }].forEach((cas) => {
    it(`shows the CAS field of a sample whose CAS number is ${JSON.stringify(cas)}`, () => {
      const self = {
        state: { sample: sampleWith({ cas }), isCasLoading: false, validCas: true, casInputValue: '' },
        updateCas: sinon.stub(),
        onCasSelectOpen: sinon.stub(),
        isCASNumberValid: sinon.stub(),
      };
      const wrapper = mount(SampleDetails.prototype.moleculeCas.call(self));

      expect(wrapper.find('input').length).toBeGreaterThan(0);
      wrapper.unmount();
    });
  });

  it('shows the CAS number of a sample', () => {
    const self = {
      state: { sample: sampleWith({ cas: '50-00-0' }), isCasLoading: false, validCas: true, casInputValue: '' },
      updateCas: sinon.stub(),
      onCasSelectOpen: sinon.stub(),
      isCASNumberValid: sinon.stub(),
    };
    const wrapper = mount(SampleDetails.prototype.moleculeCas.call(self));

    expect(wrapper.text()).toContain('50-00-0');
    wrapper.unmount();
  });
});
