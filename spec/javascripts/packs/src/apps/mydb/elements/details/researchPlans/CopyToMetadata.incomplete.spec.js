/* global describe, it, beforeEach, afterEach */
import expect from 'expect';
import sinon from 'sinon';

import ResearchPlanDetails from 'src/apps/mydb/elements/details/researchPlans/ResearchPlanDetails';
import EmbeddedResearchPlanDetails
  from 'src/apps/mydb/elements/details/screens/researchPlansTab/EmbeddedResearchPlanDetails';
import ResearchPlansFetcher from 'src/fetchers/ResearchPlansFetcher';

// A research plan has research_plan_metadata only once GET /research_plans/:id filled it in; body fields are
// stored as the API was sent them (a text field without ops, body NULL).
describe('Copy to metadata with incomplete records', () => {
  let post;
  beforeEach(() => { post = sinon.stub(ResearchPlansFetcher, 'postResearchPlanMetadata').returns(new Promise(() => {})); });
  afterEach(() => post.restore());

  const copy = (Details, researchPlan, fieldName = 'subject') => () => Details.prototype.handleCopyToMetadata
    .call({ state: { researchPlan }, newItemByType: () => ({}) }, 'f1', fieldName);

  it('does nothing for a plan without metadata', () => {
    expect(copy(ResearchPlanDetails, { name: 'RP', body: [], research_plan_metadata: null })).not.toThrow();
    expect(post.called).toBe(false);
  });

  it('copies a text field without ops in a screen\'s research plan', () => {
    const researchPlan = {
      name: 'RP', body: [{ id: 'f1', type: 'richtext', value: {} }], research_plan_metadata: { research_plan_id: 1 },
    };
    expect(copy(EmbeddedResearchPlanDetails, researchPlan)).not.toThrow();
    expect(post.lastCall.args[0].subject).toEqual('');
  });

  it('copies from a screen\'s research plan whose body is null', () => {
    const researchPlan = { name: 'RP', body: null, research_plan_metadata: { research_plan_id: 1 } };
    expect(copy(EmbeddedResearchPlanDetails, researchPlan)).not.toThrow();
  });
});
