/* global describe, it */
import React from 'react';
import expect from 'expect';
import { configure, shallow, mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { AgGridReact } from 'ag-grid-react';

import VersionsTableFields from 'src/apps/mydb/elements/details/VersionsTableFields';

configure({ adapter: new Adapter() });

// The history of a research plan shows its body (kind json) as stored: PUT /research_plans takes body as an Array
// without a schema for its fields, so a field's value can be null, or a table without columns or with null rows.
describe('VersionsTableFields with research plan body values of another shape', () => {
  const renderCell = (value) => {
    const wrapper = shallow(
      <VersionsTableFields fields={[]} renderRevertView={false} setCheckboxTick={() => {}} />
    );
    const column = wrapper.find(AgGridReact).prop('columnDefs').find(({ field }) => field === 'newValue');
    const cell = column.cellRenderer({ value, data: { kind: 'json', label: 'Body' } });
    return mount(<div>{cell}</div>);
  };

  it('shows a field whose content is null', () => {
    expect(() => renderCell([[{ title: 'Text', kind: 'string', content: null }]])).not.toThrow();
    expect(() => renderCell([[{ title: 'Table', kind: 'table', content: null }]])).not.toThrow();
  });

  it('shows a table without columns or with null rows', () => {
    expect(() => renderCell([[{ title: 'Table', kind: 'table', content: { rows: [{ a: 1 }] } }]])).not.toThrow();
    expect(() => renderCell([[{
      title: 'Table', kind: 'table', content: { columns: [{ colId: 'a', headerName: 'A' }], rows: [null] },
    }]])).not.toThrow();
  });

  it('shows a null field', () => {
    expect(() => renderCell([[null]])).not.toThrow();
  });

  it('still shows a table', () => {
    const cell = renderCell([[{
      title: 'Table', kind: 'table', content: { columns: [{ colId: 'a', headerName: 'A' }], rows: [{ a: 'x1' }] },
    }]]);
    expect(cell.text()).toContain('x1');
  });
});
