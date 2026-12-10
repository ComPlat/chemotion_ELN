import React from 'react';
import expect from 'expect';
import { describe, it } from 'mocha';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { Badge } from 'react-bootstrap';

import CompareSpectraHeader, {
  comparedSpectraNames,
} from 'src/apps/mydb/elements/details/spectraCompare/components/CompareSpectraHeader';

configure({ adapter: new Adapter() });

const container = {
  extended_metadata: {
    analyses_compared: [
      { file: { id: 1, name: 'a.peak.jdx' } },
      { file: { id: 2, name: 'b.peak.jdx' } },
      { file: { id: 3 } },
    ],
  },
};

describe('CompareSpectraHeader', () => {
  it('lists the names of the compared spectra in curve order', () => {
    expect(comparedSpectraNames(container)).toEqual(['a.peak.jdx', 'b.peak.jdx']);
  });

  it('returns no names without a comparison', () => {
    expect(comparedSpectraNames(null)).toEqual([]);
    expect(comparedSpectraNames({ extended_metadata: {} })).toEqual([]);
  });

  it('shows every compared spectrum without a way to change the selection', () => {
    const wrapper = shallow(<CompareSpectraHeader container={container} />);

    expect(wrapper.find(Badge).map((b) => b.children().text())).toEqual(['a.peak.jdx', 'b.peak.jdx']);
    expect(wrapper.find('TreeSelect').exists()).toBe(false);
    expect(wrapper.find('button').exists()).toBe(false);
  });
});
