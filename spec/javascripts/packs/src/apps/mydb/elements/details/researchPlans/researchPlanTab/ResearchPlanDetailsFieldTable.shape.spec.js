/* global describe, it */
import React from 'react';
import expect from 'expect';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';

import ResearchPlanDetailsField
  from 'src/apps/mydb/elements/details/researchPlans/researchPlanTab/ResearchPlanDetailsField';
import ResearchPlanDetailsFieldTable
  from 'src/apps/mydb/elements/details/researchPlans/researchPlanTab/ResearchPlanDetailsFieldTable';
import ResearchPlanDetailsFieldTableMeasurementExportModal
  from 'src/apps/mydb/elements/details/researchPlans/researchPlanTab/ResearchPlanDetailsFieldTableMeasurementExportModal';

configure({ adapter: new Adapter() });

const noop = () => {};
const handlers = {
  onChange: noop, onDrop: noop, onAdd: noop, onDelete: noop, onExport: noop, onCopyToMetadata: noop,
};

// The API stores research plan body fields as sent: a table can have columns or rows null, a null column, or a
// column without a header name.
describe('research plan table field of another shape', () => {
  const renderTable = (value, edit) => {
    const field = { id: 'f1', type: 'table', value };
    const wrapper = shallow(<ResearchPlanDetailsField field={field} index={0} edit={edit} {...handlers} />);
    const table = wrapper.find(ResearchPlanDetailsFieldTable);
    return shallow(<ResearchPlanDetailsFieldTable {...table.props()} />);
  };

  [false, true].forEach((edit) => {
    it(`renders a table whose columns and rows are null (edit: ${edit})`, () => {
      expect(() => renderTable({ columns: null, rows: null }, edit)).not.toThrow();
    });

    it(`renders a table with a null column and a null row (edit: ${edit})`, () => {
      expect(() => renderTable({ columns: [null, { headerName: 'A', field: 'a' }], rows: [null, { a: 1 }] }, edit))
        .not.toThrow();
    });
  });

  it('opens the measurement export of columns without a header name', () => {
    expect(() => shallow(
      <ResearchPlanDetailsFieldTableMeasurementExportModal
        show={false}
        onHide={noop}
        rows={[{ a: 1 }]}
        columns={[{ field: 'a' }, { headerName: 'x_value', field: 'b' }]}
      />
    )).not.toThrow();
  });
});
