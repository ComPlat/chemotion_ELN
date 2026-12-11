/* global describe, it, afterEach */
import expect from 'expect';
import sinon from 'sinon';

import SearchFetcher from 'src/fetchers/SearchFetcher';

// A cell line sample whose material is gone cannot be built by its model (see ListFetchersIncomplete.spec.js). Search
// results are built the same way as the list pages.
describe('search results with one record the model cannot be built from', () => {
  afterEach(() => sinon.restore());

  it('lists the other results', () => {
    sinon.stub(console, 'error');
    const result = SearchFetcher.getResultByKey({
      cell_lines: {
        elements: [
          { id: 1, name: 'without material', cellline_material: null, container: null },
          { id: 2, name: 'complete', cellline_material: { name: 'HeLa' }, container: null },
        ],
        ids: [1, 2],
        totalElements: 2,
      },
      samples: { elements: [{ id: 3, short_label: 'S-3' }], ids: [3], totalElements: 1 },
    }, 5);

    expect(result.cell_lines.elements.map(({ id }) => id)).toEqual(['2']);
    expect(result.samples.elements.map(({ id }) => id)).toEqual([3]);
  });
});
