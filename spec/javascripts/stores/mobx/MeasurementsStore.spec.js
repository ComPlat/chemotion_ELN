import expect from 'expect';
import sinon from 'sinon';
import { describe, it, afterEach } from 'mocha';
import { MeasurementsStore } from 'src/stores/mobx/MeasurementsStore';
import MeasurementsFetcher from 'src/fetchers/MeasurementsFetcher';

// GET /measurements returns each sample of the hierarchy with its name as stored; a sample created through the API
// or by an agent without a name has name null.
describe('MeasurementsStore#loadMeasurementsForSample with a sample without name', () => {
  afterEach(() => sinon.restore());

  it('stores the measurements and completes the load', async () => {
    sinon.stub(MeasurementsFetcher, 'fetchMeasurementHierarchy').resolves([{
      id: 3,
      name: null,
      short_label: 'CU1-1',
      measurements: [{
        id: 11, description: 'mass', value: 1.5, unit: 'g', source_type: 'research_plan', source_id: 5, metadata: {},
      }],
    }]);
    const store = MeasurementsStore.create({ measurements: {}, sampleHeaders: {} });

    await new Promise((resolve) => { store.loadMeasurementsForSample(3, resolve); });

    expect(store.dataForSampleAvailable(3)).toBe(true);
    expect(store.measurements.get(11).value).toBe(1.5);
  });
});
