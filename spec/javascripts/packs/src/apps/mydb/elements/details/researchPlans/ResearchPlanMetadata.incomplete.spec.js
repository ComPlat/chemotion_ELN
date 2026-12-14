/* global describe, it */
import React from 'react';
import expect from 'expect';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';

import ResearchPlanMetadata from 'src/apps/mydb/elements/details/researchPlans/ResearchPlanMetadata';

configure({ adapter: new Adapter() });

// POST /research_plan_metadata takes the list fields (alternate_identifier, related_identifier, description,
// geo_location, funding_reference, dates) without a type, so one can be stored as a single value or with null
// entries.
describe('ResearchPlanMetadata with list fields of another shape', () => {
  it('renders list fields stored as single values or with null entries', () => {
    const researchPlan = {
      id: 1,
      research_plan_metadata: {
        alternate_identifier: 'doi:10.1/x',
        related_identifier: { relatedIdentifier: 'x' },
        description: 'A description',
        geo_location: [null],
        funding_reference: 7,
        dates: [null, { date: '2026-01-01', dateType: 'Created' }],
      },
    };
    expect(() => shallow(<ResearchPlanMetadata researchPlan={researchPlan} />)).not.toThrow();
  });
});
