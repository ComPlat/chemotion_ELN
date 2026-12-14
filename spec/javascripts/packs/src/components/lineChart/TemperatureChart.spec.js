/* global describe, it, document */
import React from 'react';
import expect from 'expect';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';

import { LineChart } from 'src/components/lineChart/LineChart';
import EditableTable from 'src/components/lineChart/EditableTable';

configure({ adapter: new Adapter() });

// PUT /reactions takes temperature as a Hash and stores its data as sent: data can be another value than a list,
// hold null points, or times that are numbers or have no seconds. The reaction's temperature chart and table
// show this data.
describe('reaction temperature chart and table with data of another shape', () => {
  const draw = (data) => () => LineChart.create({
    data: { valueUnit: '°C', userText: '', data }, el: document.createElement('div'), xAxisLabel: 'h', yAxisLabel: 'T',
  });

  it('draws data that is not a list, null points and times without seconds or as numbers', () => {
    expect(draw({})).not.toThrow();
    expect(draw([null, { time: '00:30', value: '20' }, { time: 90, value: '25' }])).not.toThrow();
  });

  it('lists data that is not a list or holds null points', () => {
    [{}, null, [null, { time: '00:30:00', value: '20' }]].forEach((data) => {
      expect(() => shallow(
        <EditableTable temperature={{ valueUnit: '°C', userText: '', data }} updateTemperature={() => {}} />
      )).not.toThrow();
    });
  });
});
