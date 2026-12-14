/* global describe, it */
import React from 'react';
import expect from 'expect';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';

import ResearchPlanDetailsBody
  from 'src/apps/mydb/elements/details/researchPlans/researchPlanTab/ResearchPlanDetailsBody';
import ResearchPlanDetailsField
  from 'src/apps/mydb/elements/details/researchPlans/researchPlanTab/ResearchPlanDetailsField';
import ResearchPlanDetailsFieldTable
  from 'src/apps/mydb/elements/details/researchPlans/researchPlanTab/ResearchPlanDetailsFieldTable';

configure({ adapter: new Adapter() });

const noop = () => {};
const handlers = {
  onChange: noop, onDrop: noop, onAdd: noop, onDelete: noop, onExport: noop, onCopyToMetadata: noop,
};

describe('ResearchPlanDetailsBody with incomplete records', () => {
  it('renders a research plan whose body is null', () => {
    expect(() => shallow(<ResearchPlanDetailsBody body={null} edit={false} {...handlers} />)).not.toThrow();
  });
});

describe('ResearchPlanDetailsField with incomplete records', () => {
  it('renders a table field whose value has no columns', () => {
    const field = { id: 'f1', type: 'table', value: { rows: [] } };
    expect(() => shallow(<ResearchPlanDetailsField field={field} index={0} edit={false} {...handlers} />))
      .not.toThrow();
  });

  it('renders a table field whose value is null', () => {
    const field = { id: 'f1', type: 'table', value: null };
    expect(() => shallow(<ResearchPlanDetailsField field={field} index={0} edit={false} {...handlers} />))
      .not.toThrow();
  });
});

describe('ResearchPlanDetailsFieldTable with incomplete records', () => {
  [false, true].forEach((edit) => {
    it(`renders a table whose value is null (edit: ${edit})`, () => {
      const field = { id: 'f1', type: 'table', value: null };
      expect(() => shallow(<ResearchPlanDetailsFieldTable field={field} index={0} edit={edit} {...handlers} />))
        .not.toThrow();
    });

    it(`renders a table whose value has no columns or rows (edit: ${edit})`, () => {
      const field = { id: 'f1', type: 'table', value: {} };
      expect(() => shallow(<ResearchPlanDetailsFieldTable field={field} index={0} edit={edit} {...handlers} />))
        .not.toThrow();
    });
  });
});
