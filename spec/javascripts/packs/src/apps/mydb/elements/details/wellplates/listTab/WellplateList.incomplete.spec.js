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

  // POST /samples without molfile or molecule_id saves a sample with molecule_id NULL; it can sit in a well.
  it('renders the molecule cell of a well whose sample has no molecule', () => {
    const wells = [{ id: 1, readouts: [], sample: { id: 9, molecule: null } }];
    const molecule = column(gridOf(wells, []), 'Molecule');
    expect(() => molecule.cellRenderer({ data: wells[0] })).not.toThrow();
    expect(molecule.cellRenderer({ data: wells[0] })).toBe(null);
  });

  // MCP create_wellplate gives its wells readouts: [] whatever readout_titles it is given.
  it('edits a readout cell of a well with fewer readouts than titles', () => {
    const wells = [{ id: 1, readouts: [], sample: { id: 9 } }];
    const grid = gridOf(wells, ['Yield', 'Purity']);
    const valueColumn = column(grid, 'Purity Value');

    expect(() => grid.prop('onCellEditRequest')({ data: wells[0], colDef: valueColumn, newValue: '42' }))
      .not.toThrow();
    expect(wells[0].readouts[1]).toEqual({ value: '42', unit: '' });
  });

  it('sets a readout cell through the column setter of a well with fewer readouts than titles', () => {
    const wells = [{ id: 1, readouts: [], sample: { id: 9 } }];
    const grid = gridOf(wells, ['Yield']);
    const unitColumn = column(grid, 'Yield Unit');

    expect(() => unitColumn.valueSetter({ data: wells[0], newValue: '%' })).not.toThrow();
    expect(wells[0].readouts[0]).toEqual({ value: '', unit: '%' });
  });

  // A hole would be saved as null, which the readout readers (e.g. ImportWellplateAsTable) do not expect.
  it('gives the readouts before an edited one a blank entry instead of leaving a hole', () => {
    const wells = [{ id: 1, readouts: [], sample: { id: 9 } }];
    const grid = gridOf(wells, ['Yield', 'Purity', 'Conversion']);
    const valueColumn = column(grid, 'Conversion Value');

    grid.prop('onCellEditRequest')({ data: wells[0], colDef: valueColumn, newValue: '7' });
    expect(JSON.parse(JSON.stringify(wells[0].readouts))).toEqual([
      { value: '', unit: '' }, { value: '', unit: '' }, { value: '7', unit: '' },
    ]);
  });
});
