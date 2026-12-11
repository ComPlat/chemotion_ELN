/* global describe, it, beforeEach, afterEach */
import expect from 'expect';
import sinon from 'sinon';

import ResearchPlanDetails from 'src/apps/mydb/elements/details/researchPlans/ResearchPlanDetails';
import ResearchPlansFetcher from 'src/fetchers/ResearchPlansFetcher';

// Research plan bodies are free-form arrays in the API, so a text field can come without its Quill ops,
// and a plan created without a body has body NULL. "Copy to metadata" reads the field's first insert.
describe('ResearchPlanDetails#handleCopyToMetadata with incomplete records', () => {
  let post;
  beforeEach(() => { post = sinon.stub(ResearchPlansFetcher, 'postResearchPlanMetadata').returns(new Promise(() => {})); });
  afterEach(() => post.restore());

  const copy = (body, fieldName = 'subject') => {
    const researchPlan = { name: 'RP', body, research_plan_metadata: { research_plan_id: 1 } };
    ResearchPlanDetails.prototype.handleCopyToMetadata.call({ state: { researchPlan } }, 'f1', fieldName);
    return post.lastCall.args[0];
  };

  it('copies a text field whose value has no ops', () => {
    expect(() => copy([{ id: 'f1', type: 'richtext', value: {} }])).not.toThrow();
    expect(post.lastCall.args[0].subject).toEqual('');
  });

  it('copies from a plan whose body is null', () => {
    expect(() => copy(null)).not.toThrow();
  });

  it('keeps copying the first line of a complete text field', () => {
    expect(copy([{ id: 'f1', type: 'richtext', value: { ops: [{ insert: ' Hydrogenation \n' }] } }]).subject)
      .toEqual('Hydrogenation');
  });
});
