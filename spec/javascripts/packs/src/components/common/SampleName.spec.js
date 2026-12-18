import React from 'react';
import expect from 'expect';
import Enzyme, { mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { describe, it } from 'mocha';
import SampleName from 'src/components/common/SampleName';

Enzyme.configure({ adapter: new Adapter() });

const polymerSample = (overrides = {}) => ({
  contains_residues: true,
  polymer_type: 'polystyrene',
  molecule_formula: 'C8H8',
  decoupled: false,
  stereo: null,
  components: [],
  molecule_name_label: '',
  isMixture: () => false,
  isHierarchicalMaterial: () => false,
  ...overrides,
});

describe('SampleName', () => {
  it('separates the polymer name from the formula with a space', () => {
    const wrapper = mount(<SampleName sample={polymerSample()} />);
    expect(wrapper.find('p').first().text()).toMatch(/^Polystyrene C8H8/);
  });
});
