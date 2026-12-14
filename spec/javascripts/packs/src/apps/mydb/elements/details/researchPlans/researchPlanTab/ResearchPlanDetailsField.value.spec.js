/* global describe, it */
import React from 'react';
import expect from 'expect';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';

import ResearchPlanDetailsField
  from 'src/apps/mydb/elements/details/researchPlans/researchPlanTab/ResearchPlanDetailsField';
import ResearchPlanDetailsFieldImage
  from 'src/apps/mydb/elements/details/researchPlans/researchPlanTab/ResearchPlanDetailsFieldImage';
import ResearchPlanDetailsFieldKetcher
  from 'src/apps/mydb/elements/details/researchPlans/researchPlanTab/ResearchPlanDetailsFieldKetcher';
import ResearchPlan from 'src/models/ResearchPlan';

configure({ adapter: new Adapter() });

const noop = () => {};
const handlers = {
  onChange: noop, onDrop: noop, onAdd: noop, onDelete: noop, onExport: noop, onCopyToMetadata: noop,
};

// PUT /api/v1/research_plans takes body as an Array without a schema for its fields, so a field can be stored
// without a value, or with a value of another shape.
describe('ResearchPlanDetailsField with a field stored without a value', () => {
  const fieldComponent = (field, edit) => {
    const researchPlan = new ResearchPlan({ id: 1, body: [field], attachments: [] });
    const wrapper = shallow(
      <ResearchPlanDetailsField
        field={field}
        index={0}
        edit={edit}
        researchPlan={researchPlan}
        attachments={[]}
        {...handlers}
      />
    );
    return wrapper.findWhere((node) => node.prop('field') && node.prop('field').type === field.type).first();
  };

  ['image', 'ketcher', 'sample', 'reaction'].forEach((type) => {
    it(`gives a ${type} field whose value is null an empty value`, () => {
      expect(fieldComponent({ id: 'f1', type, value: null }, false).prop('field').value).toEqual({});
    });
  });

  [false, true].forEach((edit) => {
    it(`renders an image and a ketcher field whose value is null (edit: ${edit})`, () => {
      [ResearchPlanDetailsFieldImage, ResearchPlanDetailsFieldKetcher].forEach((Component) => {
        const type = Component === ResearchPlanDetailsFieldImage ? 'image' : 'ketcher';
        const { field } = fieldComponent({ id: 'f1', type, value: null }, edit).props();
        const researchPlan = new ResearchPlan({ id: 1, body: [field], attachments: [] });
        expect(() => shallow(
          <Component field={field} index={0} edit={edit} researchPlan={researchPlan} attachments={[]}
            onChange={noop} disabled={false} />
        )).not.toThrow();
      });
    });
  });

  [false, true].forEach((edit) => {
    it(`renders an image field whose public name is not a string (edit: ${edit})`, () => {
      const field = { id: 'f1', type: 'image', value: { public_name: 42 } };
      const researchPlan = new ResearchPlan({ id: 1, body: [field], attachments: [] });
      expect(() => shallow(
        <ResearchPlanDetailsFieldImage field={field} index={0} edit={edit} researchPlan={researchPlan}
          attachments={[]} onChange={noop} disabled={false} />
      )).not.toThrow();
    });
  });
});
