/* global describe, it */
import expect from 'expect';
import Sample from 'src/models/Sample';

// samples.xref is a nullable jsonb column (default {}), and POST/PUT /api/v1/samples take xref as an optional Hash.
describe('Sample with incomplete records', () => {
  it('reads the inventory label of a sample whose xref is null', () => {
    const sample = new Sample({ id: 1, short_label: 'S-1', inventory_sample: true, xref: null });
    expect(() => sample.inventory_label).not.toThrow();
  });
});
