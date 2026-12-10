/* global describe, it */
import React from 'react';
import expect from 'expect';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { AgGridReact } from 'ag-grid-react';

import WellplateList from 'src/apps/mydb/elements/details/wellplates/listTab/WellplateList';

configure({ adapter: new Adapter() });

// ag-grid draws no cells in jsdom, so these call the list tab's column renderers and its edit handler directly.
const gridOf = (wells, readoutTitles) => shallow(
  <WellplateList wells={wells} readoutTitles={readoutTitles} handleWellsChange={() => {}} readOnly={false} />
).find(AgGridReact);
const column = (grid, headerName) => grid.prop('columnDefs').find((c) => c.headerName === headerName);

describe('WellplateList with incomplete records', () => {
  // SampleEntity sends molarity_value as '***' to a user who has the sample below full detail level,
  // and older or imported values can be numeric strings.
  it('renders a molarity that is not a number', () => {
    const wells = [{ id: 1, readouts: [], sample: { molarity_value: '***' } }];
    const molarity = column(gridOf(wells, []), 'Molarity (M)');
    expect(() => molarity.cellRenderer({ data: wells[0] })).not.toThrow();
  });

  it('renders a molarity given as a numeric string', () => {
    const wells = [{ id: 1, readouts: [], sample: { molarity_value: '0.5' } }];
    const molarity = column(gridOf(wells, []), 'Molarity (M)');
    expect(() => molarity.cellRenderer({ data: wells[0] })).not.toThrow();
  });

  it('keeps formatting a numeric molarity', () => {
    const wells = [{ id: 1, readouts: [], sample: { molarity_value: 0.123456 } }];
    const molarity = column(gridOf(wells, []), 'Molarity (M)');
    const cell = shallow(molarity.cellRenderer({ data: wells[0] }));
    expect(cell.text()).toContain('0.1235');
  });
});
