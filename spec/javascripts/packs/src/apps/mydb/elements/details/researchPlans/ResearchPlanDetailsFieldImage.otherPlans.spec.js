/* global describe, it, afterEach */
import React from 'react';
import expect from 'expect';
import Enzyme, { shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import sinon from 'sinon';

import ResearchPlanDetailsFieldImage
  from 'src/apps/mydb/elements/details/researchPlans/researchPlanTab/ResearchPlanDetailsFieldImage';
import ResearchPlan from 'src/models/ResearchPlan';

Enzyme.configure({ adapter: new Adapter() });

// POST /api/v1/research_plans takes body as optional, so a plan created without one has body NULL. An image field
// of an open plan looks for itself in every open research plan whenever the element store changes.
describe('ResearchPlanDetailsFieldImage with another open plan whose body is null', () => {
  afterEach(() => sinon.restore());

  it('finds no field in a plan whose body is null', () => {
    const plan = new ResearchPlan({ id: 2, name: 'rp', body: null });
    expect(plan.getBodyElementById('f1')).toBe(undefined);
  });

  it('follows the element store when such a plan is opened', () => {
    const field = { id: 'f1', type: 'image', value: { public_name: 'old.png' } };
    const own = new ResearchPlan({ id: 1, type: 'research_plan', name: 'rp1', body: [field] });
    const other = new ResearchPlan({ id: 2, type: 'research_plan', name: 'rp2', body: null });
    const wrapper = shallow(
      <ResearchPlanDetailsFieldImage field={field} attachments={[]} researchPlan={own} />
    );
    field.value.public_name = 'new.png';
    expect(() => wrapper.instance().onElementStoreChange({ selecteds: [other, own] })).not.toThrow();
    expect(wrapper.state('imageSrc')).toEqual('/images/research_plans/new.png');
  });
});
