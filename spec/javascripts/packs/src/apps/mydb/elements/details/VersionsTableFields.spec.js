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

  it('shows a title, a column name or a cell that is an object as its JSON', () => {
    const cell = renderCell([[
      { title: { de: 'Text' }, kind: 'string', content: 'x' },
      {
        title: 'Table',
        kind: 'table',
        content: { columns: [{ colId: 'a', headerName: { name: 'A' } }], rows: [{ a: { value: 'x1' } }] },
      },
    ]]);
    expect(cell.text()).toContain('{"de":"Text"}');
    expect(cell.text()).toContain('{"name":"A"}');
    expect(cell.text()).toContain('{"value":"x1"}');
  });

  it('still shows a table', () => {
    const cell = renderCell([[{
      title: 'Table', kind: 'table', content: { columns: [{ colId: 'a', headerName: 'A' }], rows: [{ a: 'x1' }] },
    }]]);
    expect(cell.text()).toContain('x1');
  });
});

// PUT /reactions takes temperature as a Hash without a schema, so its data points can be null (the reaction
// detail skips them, see Reaction#temperature_display).
describe('VersionsTableFields with a reaction temperature whose data holds null points', () => {
  const renderTemperature = (value) => {
    const wrapper = shallow(
      <VersionsTableFields fields={[]} renderRevertView={false} setCheckboxTick={() => {}} />
    );
    const column = wrapper.find(AgGridReact).prop('columnDefs').find(({ field }) => field === 'newValue');
    return mount(<div>{column.cellRenderer({ value, data: { kind: 'temperature', label: 'Temperature' } })}</div>);
  };

  it('shows the other points', () => {
    const cell = renderTemperature({
      userText: '', valueUnit: '°C', data: [null, { time: '00:01:00', value: '21' }],
    });
    expect(cell.text()).toContain('00:01:00');
    expect(cell.text()).toContain('21');
  });

  it('shows a temperature with only null points as its text', () => {
    const cell = renderTemperature({ userText: '25', valueUnit: '°C', data: [null] });
    expect(cell.text()).toContain('25');
    expect(cell.find('table').exists()).toBe(false);
  });
});

// PUT /reactions, /wellplates and /screens take the description (and a reaction's observation) as a Hash without a
// schema, so its ops can be something other than a list, or hold null.
describe('VersionsTableFields with a Quill description of another shape', () => {
  const renderQuill = (value) => {
    const wrapper = shallow(
      <VersionsTableFields fields={[]} renderRevertView={false} setCheckboxTick={() => {}} />
    );
    const column = wrapper.find(AgGridReact).prop('columnDefs').find(({ field }) => field === 'newValue');
    return mount(<div>{column.cellRenderer({ value, data: { kind: 'quill', label: 'Description' } })}</div>);
  };

  it('shows a description whose ops are not a list or hold null', () => {
    expect(() => renderQuill({ ops: 'text' })).not.toThrow();
    expect(() => renderQuill({ ops: [null, { insert: 'text' }] })).not.toThrow();
  });

  it('still shows the text of a description', () => {
    expect(renderQuill({ ops: [{ insert: 'stirred' }] }).text()).toContain('stirred');
  });
});
