/* global describe, it, afterEach */
import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { configure, mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';

import MttMeasurementsTable from 'src/apps/mydb/elements/details/samples/measurementsTab/MttMeasurementsTable';
import GenericElsFetcher from 'src/fetchers/GenericElsFetcher';

configure({ adapter: new Adapter() });

// The metadata of a measurement is stored as sent (POST /measurements/bulk_create_from_raw_data and MCP
// record_measurements take any object): a timestamp can be a number, and labels or problems can be objects.
describe('MttMeasurementsTable with metadata of another shape', () => {
  afterEach(() => sinon.restore());

  it('lists measurements whose timestamp is a number and whose labels and problems are objects', () => {
    sinon.stub(GenericElsFetcher, 'fetchById').returns(new Promise(() => {}));
    const measurement = (id, metadata) => ({
      id, header: { short_label: 'S-1' }, metadata: { analysis_type: 'mtt_output', ...metadata },
    });
    const measurements = [
      measurement(1, { analysis_timestamp: 1733840000, element_klass_label: { en: 'MTT' }, results: [{ Problems: { fit: 'bad' } }] }),
      measurement(2, { analysis_timestamp: '2026-12-10T10:00:00Z', element_short_label: ['G-1'], results: [{}] }),
    ];
    const wrapper = () => mount(<MttMeasurementsTable sample={{ id: 1 }} measurements={measurements} />);
    expect(wrapper).not.toThrow();
    expect(wrapper().text()).toContain('S-1');
  });
});
