/* global describe, it, afterEach */
import expect from 'expect';
import sinon from 'sinon';

import CellLinesFetcher from 'src/fetchers/CellLinesFetcher';
import SamplesFetcher from 'src/fetchers/SamplesFetcher';

// One record a model cannot be built from (a cell line sample whose material is gone, a record stored by the API
// in a shape the model does not expect) made the whole list request resolve to nothing, so the list of that type
// stayed empty for the collection.
describe('list fetchers with one record the model cannot be built from', () => {
  afterEach(() => sinon.restore());

  const respond = (json) => sinon.stub(global, 'fetch').resolves({
    ok: true,
    status: 200,
    headers: { get: (name) => ({ 'X-Total': '2', 'X-Page': '1', 'X-Total-Pages': '1', 'X-Per-Page': '15' }[name]) },
    json: () => Promise.resolve(json),
  });

  it('lists the other cell line samples', () => {
    sinon.stub(console, 'error');
    respond({
      cell_lines: [
        { id: 1, name: 'without material', cellline_material: null, container: null },
        { id: 2, name: 'complete', cellline_material: { name: 'HeLa' }, container: null },
      ],
    });
    return CellLinesFetcher.fetchByCollectionId(5).then((result) => {
      expect(result.elements.map(({ id }) => id)).toEqual(['2']);
    });
  });

  it('still lists all samples that can be built', () => {
    respond({ samples: [{ id: 1, short_label: 'S-1' }, { id: 2, short_label: 'S-2' }] });
    return SamplesFetcher.fetchByCollectionId(5).then((result) => {
      expect(result.elements.map(({ id }) => id)).toEqual([1, 2]);
    });
  });
});
