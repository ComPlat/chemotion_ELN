/* global describe, it */
import expect from 'expect';
import NmrSimTab from 'src/apps/mydb/elements/details/samples/nmrSimTab/NmrSimTab';

// POST /samples saves a sample without molecule when it has neither molfile nor molecule_id.
describe('NmrSimTab of a sample without molecule', () => {
  it('updates without a molecule', () => {
    const sample = { id: 1, molecule: null };
    expect(() => NmrSimTab.prototype.componentDidUpdate.call({ props: { sample } }, { sample })).not.toThrow();
  });
});
