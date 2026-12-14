/* global describe, it */
import expect from 'expect';
import {
  contentToText, rmDeltaRedundantSpaceBreak, rmOpsRedundantSpaceBreak, stripImages,
} from 'src/utilities/quillFormat';

// reactions.description and observation are serialized Hashes that the API stores as sent: {} (no ops), ops that
// are not a list, embeds (inserts that are not text) and ops without an insert. Reports and analysis messages
// read them through these helpers.
describe('quillFormat with deltas of another shape', () => {
  it('rmDeltaRedundantSpaceBreak takes a delta without ops as empty', () => {
    expect(rmDeltaRedundantSpaceBreak({})).toEqual({ ops: [] });
    expect(rmDeltaRedundantSpaceBreak(null)).toEqual({ ops: [] });
  });

  it('rmOpsRedundantSpaceBreak keeps embeds and ops without an insert', () => {
    const embed = { insert: { image: 'x.png' } };
    expect(rmOpsRedundantSpaceBreak([{ insert: 'a\n  b' }, embed, { retain: 1 }, null]))
      .toEqual([{ insert: 'a b' }, embed, { retain: 1 }, null]);
  });

  // the Quill viewers and editors set their contents through stripImages, and Quill fails on a null op
  it('stripImages reads ops that are not a list as empty and drops null ops', () => {
    expect(stripImages({ ops: 'text' })).toEqual({ ops: [] });
    expect(stripImages({ ops: { insert: 'x' } })).toEqual({ ops: [] });
    expect(stripImages({ ops: [null, { insert: 'NMR' }] })).toEqual({ ops: [{ insert: 'NMR' }] });
    expect(stripImages([null, { insert: 'NMR' }])).toEqual([{ insert: 'NMR' }]);
  });

  it('contentToText reads ops that are not a list as empty and skips null ops', () => {
    expect(contentToText({ ops: {} })).toEqual('');
    expect(contentToText({ ops: [null, { insert: 'NMR' }] })).toEqual(' NMR');
  });
});
