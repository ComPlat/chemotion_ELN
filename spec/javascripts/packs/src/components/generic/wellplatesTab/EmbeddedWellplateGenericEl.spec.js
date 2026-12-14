/* global describe, it */
import expect from 'expect';

import EmbeddedWellplateGenericEl from 'src/components/generic/wellplatesTab/EmbeddedWellplateGenericEl';

// SampleEntity sends molarity_value as '***' to a user who has the sample below full detail level, and older
// values can be strings (as the list tab of a wellplate already handles).
describe('EmbeddedWellplateGenericEl#renderMolarity', () => {
  const molarity = (value) => EmbeddedWellplateGenericEl.prototype.renderMolarity
    .call({}, { data: { sample: { molarity_value: value } } });

  it('shows a molarity that is not a number as it is', () => {
    expect(molarity('***')).toEqual('***');
  });

  it('shows a number stored as a string', () => {
    expect(molarity('0.123456')).toEqual(0.1235);
  });

  it('rounds a number', () => {
    expect(molarity(0.123456)).toEqual(0.1235);
  });
});
