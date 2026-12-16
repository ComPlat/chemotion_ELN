import expect from 'expect';
import sinon from 'sinon';
import { afterEach, beforeEach, describe, it } from 'mocha';
// Initialize the existing circular imports before loading the search store.
import 'src/stores/mobx/RootStore';
import { SearchStore } from 'src/stores/mobx/SearchStore';
import SearchFetcher from 'src/fetchers/SearchFetcher';
import { handleSearch } from 'src/components/searchModal/forms/SearchModalFunctions';
import DeviceDescriptionData from 'src/components/searchModal/forms/DeviceDescriptionData';

describe('Device search summaries', () => {
  let sandbox;
  let store;
  let request;

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    store = SearchStore.create();
    request = sandbox.stub(SearchFetcher, 'fetchBasedOnSearchSelectionAndCollection').resolves({});
    sandbox.stub(console, 'log');
  });

  afterEach(() => sandbox.restore());

  [
    ['software', 'name', 'Velox', 'software name'],
    ['software', 'version', '3.2', 'software version'],
    ['data_storage_locations', 'location', '/backup', 'storage location'],
    ['data_storage_locations', 'link', 'https://archive.example', 'storage link'],
    ['operators', 'name', 'Alice', 'operators name'],
    ['instrument_web_page', undefined, 'https://instrument.example', 'instrument web page'],
  ].forEach(([column, opt, value, label]) => {
    it(`shows ${label} and preserves the submitted filter`, () => {
      const { value: field } = DeviceDescriptionData.device_descriptions.find(
        (option) => option.value.column === column && option.value.opt === opt
      );
      store.addAdvancedSearchValue(0, {
        link: '', match: 'ILIKE', table: 'device_descriptions', field, value, unit: '',
      });

      handleSearch(store, { currentCollection: { id: 42 }, number_of_results: 15 });

      expect(store.searchValues.map((summary) => summary.trim())).toEqual([
        `Device description ${label} ILIKE ${value}`,
      ]);
      sinon.assert.calledOnce(request);
      expect(request.firstCall.args[0].selection.advanced_params[0]).toMatchObject({
        match: 'ILIKE', table: 'device_descriptions', field, value,
      });
    });
  });
});
