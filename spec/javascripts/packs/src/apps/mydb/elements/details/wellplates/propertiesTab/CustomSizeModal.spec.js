/* eslint-disable import/no-unresolved, no-undef */

import React from 'react';
import expect from 'expect';
import sinon, { spy } from 'sinon';
import { configure, shallow, mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import CustomSizeModal from 'src/apps/mydb/elements/details/wellplates/propertiesTab/CustomSizeModal';
import wellplate2x3EmptyJson from 'fixture/wellplates/wellplate_2_3_empty';
import Wellplate from 'src/models/Wellplate';

configure({ adapter: new Adapter() });

function emptyFunction() {}

const defaultProps = {
  showCustomSizeModal: true,
  triggerUIUpdate: emptyFunction,
  handleClose: emptyFunction,
};

function createElement(props) {
  return React.createElement(
    CustomSizeModal,
    {
      ...defaultProps,
      ...props,
    },
  );
}

function shallowWrap(props) {
  return shallow(createElement(props));
}

function mountElement(props) {
  return mount(createElement(props));
}

// SKIP TESTS as they are outdated
// instance() returns null
// state() can t be used on functional components
// triggerUIUpdate is not a prop of CustomSizeModal

describe.skip('CustomSizeModal', () => {
  const wellplate = new Wellplate(wellplate2x3EmptyJson);
  const wrapper = shallowWrap({ wellplate });
  describe('constructor()', () => {
    context('when wellplate size 2x3 is passed', () => {
      it('the width and height are initalized accordingly to the dimensions', async () => {
        expect(wrapper.width).toEqual(2);
        expect(wrapper.height).toEqual(3);
      });
    });
  });

  describe.skip('applySizeChange()', () => {
    context('when wellplate size 2x3 is passed and the size is changed to 4x3', () => {

      it('the wellplate properties were changed', async () => {
        const instance = shallowWrap({ wellplate, handleClose: spy }).instance();
        instance.state.width = 4;
        instance.state.height = 3;
        instance.applySizeChange();
        expect(wellplate.size).toEqual(12);
        expect(wellplate.height).toEqual(3);
        expect(wellplate.width).toEqual(4);
        expect(wellplate.wells.length).toEqual(12);
      });

      it('calls the handleClose() function', async () => {
        expect(spy.callCount).toEqual(1);
      });
    });
  });

  describe.skip('updateDimension()', () => {
    const instance = shallowWrap({ wellplate }).instance();
    describe('called with change the width to a valid value', () => {
      it('changes the state', async () => {
      instance.updateDimension('width', 4);
        expect(instance.state.width).toEqual(4);
      });
    });
    describe('called with something else than a positive integer', () => {
      it('NaN not changes the state', async () => {
      instance.updateDimension('width', NaN);
        expect(instance.state.width).toEqual(3);
      });

      it('string not changes the state', async () => {
      wrapper.instance().updateDimension('width', 'abc');
        expect(instance.state.width).toEqual(3);
      });

      it('2.4 not changes the state', async () => {
      wrapper.instance().updateDimension('width', 2.4);
        expect(instance.state.width).toEqual(3);
      });

      it('0 not changes the state', async () => {
      wrapper.instance().updateDimension('width', 0);
        expect(instance.state.width).toEqual(3);
      });

      it('-5 not changes the state', async () => {
      wrapper.instance().updateDimension('width', -5);
        expect(instance.state.width).toEqual(3);
      });
    });
  });

  describe('render()', () => {
    context('when width was set to 100', () => {
      const mountedElement = mountElement({ wellplate });

      it('the apply button is disabled', async () => {
        wrapper.instance().updateDimension('width', 100);
        expect(mountedElement.html().includes(
          '<button type="button" class="btn btn-default" disabled="">Apply</button>'
        )).toBeTruthy();
      });

      it('the width textbox has red border', async () => {
        expect(mountedElement.html().includes(
          '<input type="text" class="invalid-wellplate-size form-control"'
        )).toBeTruthy();
      });

      it('an error message appears in the width area', async () => {
        expect(mountedElement.html().includes(
          '<div class="invalid-wellplate-size-text">Size must be smaller than 100.</div>'
        )).toBeTruthy();
      });
    });
  });
});

describe('CustomSizeModal (functional component)', () => {
  let mounted = [];

  // An open react-bootstrap Modal renders into document.body and keeps
  // pulling focus back into itself (enforceFocus). Unmount every modal so
  // later specs that rely on DOM focus start from a clean document.
  afterEach(() => {
    mounted.forEach((wrapper) => wrapper.unmount());
    mounted = [];
  });

  function mountModal(props) {
    const wrapper = mount(
      <CustomSizeModal
        show
        handleClose={emptyFunction}
        updateWellplate={emptyFunction}
        {...props}
      />
    );
    mounted.push(wrapper);
    return wrapper;
  }

  function widthInput(wrapper) {
    return wrapper.find('input').first();
  }

  it('resyncs its fields to the wellplate size whenever it is reopened', () => {
    const wellplate = Wellplate.buildEmpty(1); // 0x0
    const wrapper = mountModal({ show: false, wellplate });

    // size changed elsewhere (e.g. via the size dropdown) while the modal was closed
    wellplate.changeSize(12, 8);
    wrapper.setProps({ show: true, wellplate });
    wrapper.update();

    expect(widthInput(wrapper).props().value).toEqual(12);
  });

  it('discards an unapplied edit when the modal is closed and reopened', () => {
    const wellplate = Wellplate.buildEmpty(1);
    wellplate.changeSize(12, 8);
    const wrapper = mountModal({ wellplate });

    widthInput(wrapper).simulate('change', { target: { value: '55' } });
    wrapper.update();
    expect(widthInput(wrapper).props().value).toEqual('55');

    wrapper.setProps({ show: false });
    wrapper.setProps({ show: true });
    wrapper.update();

    expect(widthInput(wrapper).props().value).toEqual(12);
  });

  it('applies a valid custom size via updateWellplate', () => {
    const wellplate = Wellplate.buildEmpty(1);
    const updateWellplate = spy();
    const wrapper = mountModal({ wellplate, updateWellplate });

    widthInput(wrapper).simulate('change', { target: { value: '5' } });
    wrapper.find('input').at(1).simulate('change', { target: { value: '7' } });
    wrapper.update();

    const applyButton = wrapper.find('button').filterWhere((b) => b.text() === 'Apply');
    expect(applyButton.props().disabled).toEqual(false);
    applyButton.simulate('click');

    // Numbers, not the raw input strings: the model and the API both want integers.
    expect(updateWellplate.calledWith({ type: 'size', value: { width: 5, height: 7 } })).toEqual(true);
  });

  // These are the boundary cases the old (skipped) updateDimension() block
  // covered. Without the integer check, 'abc' and '5.5' validated and
  // changeSize handed Array() a NaN length, throwing a RangeError out of a
  // React handler and taking the detail view down with it.
  describe('rejects a dimension that is not a positive integer', () => {
    [
      ['a non-numeric string', 'abc'],
      ['a decimal', '5.5'],
      ['zero', '0'],
      ['a negative number', '-5'],
      ['an empty value', ''],
      ['a value above the maximum', '101'],
    ].forEach(([description, value]) => {
      it(`keeps Apply disabled for ${description}`, () => {
        const wellplate = Wellplate.buildEmpty(1);
        const wrapper = mountModal({ wellplate });

        widthInput(wrapper).simulate('change', { target: { value } });
        wrapper.update();

        const applyButton = wrapper.find('button').filterWhere((b) => b.text() === 'Apply');
        expect(applyButton.props().disabled).toEqual(true);
      });
    });
  });

  it('accepts the maximum dimension', () => {
    const wellplate = Wellplate.buildEmpty(1);
    const wrapper = mountModal({ wellplate });

    widthInput(wrapper).simulate('change', { target: { value: '100' } });
    wrapper.update();

    const applyButton = wrapper.find('button').filterWhere((b) => b.text() === 'Apply');
    expect(applyButton.props().disabled).toEqual(false);
  });

  it('seeds a default size instead of 0 so an unsized wellplate opens without errors', () => {
    const wellplate = Wellplate.buildEmpty(1); // 0x0
    const wrapper = mountModal({ wellplate });

    expect(widthInput(wrapper).props().value).toEqual(12);
    expect(wrapper.find('.invalid-wellplate-size-text').length).toEqual(0);
  });

  it('refuses a size that would delete wells holding data', () => {
    const wellplate = new Wellplate({ ...wellplate2x3EmptyJson, is_new: false });
    wellplate.changeSize(2, 3);
    // C2 sits outside a 1x1 grid and carries a readout.
    wellplate.wells[5].readouts = [{ value: '42', unit: 'nM' }];

    const wrapper = mountModal({ wellplate });
    widthInput(wrapper).simulate('change', { target: { value: '1' } });
    wrapper.find('input').at(1).simulate('change', { target: { value: '1' } });
    wrapper.update();

    const applyButton = wrapper.find('button').filterWhere((b) => b.text() === 'Apply');
    expect(applyButton.props().disabled).toEqual(true);
    expect(wrapper.text()).toContain('Empty them and save before resizing');
  });
});
