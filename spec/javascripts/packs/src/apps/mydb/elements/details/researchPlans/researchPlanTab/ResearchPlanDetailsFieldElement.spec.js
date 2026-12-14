/* global describe, it */
import expect from 'expect';
import sinon from 'sinon';

import ResearchPlanDetailsFieldSample
  from 'src/apps/mydb/elements/details/researchPlans/researchPlanTab/ResearchPlanDetailsFieldSample';
import ResearchPlanDetailsFieldReaction
  from 'src/apps/mydb/elements/details/researchPlans/researchPlanTab/ResearchPlanDetailsFieldReaction';

// The API stores body fields as sent, so a sample or reaction field can hold its id as a string ("5"). The
// fetched element has the number 5: comparing them strictly fetched the element again after every update.
describe('research plan sample and reaction fields with the id stored as a string', () => {
  [
    [ResearchPlanDetailsFieldSample, 'sample_id', 'sample'],
    [ResearchPlanDetailsFieldReaction, 'reaction_id', 'reaction'],
  ].forEach(([Field, key, stateKey]) => {
    it(`does not fetch the ${stateKey} again once it is shown`, () => {
      const setState = sinon.spy();
      const self = {
        props: { field: { id: 'f1', type: stateKey, value: { [key]: '5' } } },
        state: { idle: true, [stateKey]: { id: 5 } },
        setState,
      };
      Field.DecoratedComponent.prototype.componentDidUpdate.call(self);
      expect(setState.called).toBe(false);
    });
  });
});
