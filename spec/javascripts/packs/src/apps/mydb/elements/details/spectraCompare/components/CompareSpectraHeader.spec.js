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

  it('prefers the names of the compared files, without the combined image', () => {
    const saved = {
      extended_metadata: { analyses_compared: [{ file: { id: 10 } }, { file: { id: 11 } }] },
      comparable_info: {
        list_attachments: [
          { id: 10, filename: 'a_compared_2026.jdx' },
          { id: 11, filename: 'b_compared_2026.jdx' },
          { id: 12, filename: 'combined_image.png' },
        ],
      },
    };

    expect(comparedSpectraNames(saved)).toEqual(['a_compared_2026.jdx', 'b_compared_2026.jdx']);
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
