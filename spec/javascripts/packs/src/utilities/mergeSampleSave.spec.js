import expect from 'expect';
import { cloneDeep } from 'lodash';
import 'src/stores/mobx/RootStore';
import Sample from 'src/models/Sample';
import mergeSampleSave from 'src/utilities/mergeSampleSave';

describe('merging sample edits made during saving', () => {
  it('retains the saved model, checksum and context when there are no later edits', () => {
    const submitted = new Sample({ id: 42, name: 'Sent' });
    const draft = cloneDeep(submitted);
    draft.belongTo = { id: 1, type: 'reaction' };
    const saved = new Sample({ id: 42, name: 'Saved', updated_at: 'new timestamp' });
    const merged = mergeSampleSave(saved, submitted, draft);
    expect(merged instanceof Sample).toBe(true);
    expect(merged.updated_at).toBe('new timestamp');
    expect(merged.name).toBe('Saved');
    expect(merged.belongTo).toBe(draft.belongTo);
    expect(merged.isPendingToSave).toBe(false);
  });

  it('keeps array additions, removals and reordered rows while adopting generated IDs', () => {
    const submitted = new Sample({
      id: 42, rows: [{ id: 1, name: 'First' }, { id: 2, name: 'Remove' }, { id: 'temporary', name: 'New' }],
    });
    const saved = new Sample({
      id: 42, rows: [{ id: 1, name: 'First' }, { id: 2, name: 'Remove' }, { id: 3, name: 'New' }],
    });
    const draft = cloneDeep(submitted);
    draft.rows = [draft.rows[2], draft.rows[0], { id: 'later', name: 'Added later' }];
    draft.rows[0].name = 'Edited later';
    const merged = mergeSampleSave(saved, submitted, draft);
    expect(merged.rows).toEqual([
      { id: 3, name: 'Edited later' }, { id: 1, name: 'First' }, { id: 'later', name: 'Added later' },
    ]);
    expect(saved.rows[2].name).toBe('New');
    expect(merged.isPendingToSave).toBe(true);
  });

  it('preserves explicit clears and deletions alongside server-added metadata', () => {
    const submitted = new Sample({ id: 42, xref: { color: 'Blue', cas: 'old' }, description: 'Old' });
    const draft = cloneDeep(submitted);
    draft.description = '';
    delete draft.xref.cas;
    const saved = new Sample({ id: 42, xref: { color: 'Blue', cas: 'old', server_field: 'new' }, description: 'Old' });
    const merged = mergeSampleSave(saved, submitted, draft);
    expect(merged.description).toBe('');
    expect(merged.xref).toEqual({ color: 'Blue', server_field: 'new' });
    expect(merged.isPendingToSave).toBe(true);
  });

  it('matches reordered server rows by identity without reviving later deletions', () => {
    const submitted = new Sample({ id: 42, rows: [{ id: 'temporary', name: 'New' }, { id: 1, name: 'Existing' }] });
    const saved = new Sample({ id: 42, rows: [{ id: 1, name: 'Existing' }, { id: 2, name: 'New' }, { id: 3, name: 'Server-added' }] });
    const draft = cloneDeep(submitted);
    draft.rows = [draft.rows[0]];
    draft.rows[0].name = 'Later edit';
    const merged = mergeSampleSave(saved, submitted, draft);
    expect(merged.rows).toEqual([{ id: 2, name: 'Later edit' }, { id: 3, name: 'Server-added' }]);
  });

  it('does not apply an edit to another row when the server removed a persisted row', () => {
    const submitted = new Sample({ id: 42, rows: [{ id: 1, name: 'Removed' }, { id: 2, name: 'Kept' }] });
    const saved = new Sample({ id: 42, rows: [{ id: 2, name: 'Kept' }] });
    const draft = cloneDeep(submitted);
    draft.rows[1].name = 'Later edit';
    expect(mergeSampleSave(saved, submitted, draft).rows).toEqual([{ id: 2, name: 'Later edit' }]);
  });
});
