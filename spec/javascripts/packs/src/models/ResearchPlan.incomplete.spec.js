/* global describe, it */
import expect from 'expect';
import ResearchPlan from 'src/models/ResearchPlan';

// POST /api/v1/research_plans takes body as optional, so a plan created without one has body NULL,
// and the list renders element.svgPath for every research plan.
describe('ResearchPlan with incomplete records', () => {
  it('svgPath falls back to the placeholder when body is null', () => {
    const researchPlan = new ResearchPlan({ id: 1, name: 'rp', body: null });
    expect(researchPlan.svgPath).toEqual('/images/wild_card/no_image_180.svg');
  });

  it('svgPath does not throw for a ketcher field without a value', () => {
    const researchPlan = new ResearchPlan({ id: 1, name: 'rp', body: [{ id: 'f1', type: 'ketcher', value: null }] });
    expect(() => researchPlan.svgPath).not.toThrow();
  });

  it('adds a field to a plan whose body is null', () => {
    const researchPlan = new ResearchPlan({ id: 1, name: 'rp', body: null });
    researchPlan.addBodyField('richtext');
    expect(researchPlan.body.map((field) => field.type)).toEqual(['richtext']);
  });

  it('saves a plan whose body is null or has an image field without a value', () => {
    [null, [{ id: 'f1', type: 'image', value: null }]].forEach((body) => {
      const researchPlan = new ResearchPlan({ id: 1, name: 'rp', body });
      expect(() => researchPlan.convertTemporaryImageFieldsInBody()).not.toThrow();
    });
  });

  // PUT /api/v1/research_plans/:id takes body as an Array of anything, so it can hold null entries.
  it('reads a body that holds null entries', () => {
    const researchPlan = new ResearchPlan({
      id: 1, name: 'rp', body: [null, { id: 'f1', type: 'ketcher', value: { svg_file: 'k.svg' } }],
    });
    expect(researchPlan.svgPath).toEqual('/images/research_plans/k.svg');
    expect(researchPlan.body.map((field) => field.id)).toEqual(['f1']);
    expect(researchPlan.isPendingToSave).toBeFalsy();
  });
});
