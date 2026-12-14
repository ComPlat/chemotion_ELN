/* global describe, it */
import expect from 'expect';

import ResearchPlanDetailsAttachments
  from 'src/apps/mydb/elements/details/researchPlans/attachmentsTab/ResearchPlanDetailsAttachments';

// POST /research_plans stores body NULL when it is left out, and body fields as sent (an image field can come
// without a value). The attachments tab asks for every attachment whether the body shows it.
describe('ResearchPlanDetailsAttachments#isAttachmentInBody with incomplete records', () => {
  const inBody = (body) => ResearchPlanDetailsAttachments.prototype.isAttachmentInBody.call(
    { props: { researchPlan: { body } } },
    { identifier: 'abc' },
  );

  it('answers no for a plan whose body is null', () => {
    expect(inBody(null)).toBe(false);
  });

  it('skips an image field without a value', () => {
    expect(inBody([{ type: 'image', value: null }, { type: 'image', value: { public_name: 'abc' } }])).toBe(true);
  });
});
