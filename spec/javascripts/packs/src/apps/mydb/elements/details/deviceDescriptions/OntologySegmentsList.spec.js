import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import Enzyme, { shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { GenInterface, GenUIProvider } from 'chem-generic-ui';
// RootStore first to avoid the pre-existing circular-import crash through src/models/Component.js.
import 'src/stores/mobx/RootStore';
import OntologySegmentsList from 'src/apps/mydb/elements/details/deviceDescriptions/OntologySegmentsList';
import GenericSGDetails from 'src/components/generic/GenericSGDetails';
import UserStore from 'src/stores/alt/stores/UserStore';

Enzyme.configure({ adapter: new Adapter() });

// Placed in the Details tab: only those klasses render in this list.
const klass = (id, label) => ({
  id,
  label,
  element_klass: { name: 'device_description' },
  properties_release: { layers: {} },
  metadata_release: { element: { tab: 'detail', type: '' } },
});

const buildElement = (segments) => ({
  type: 'device_description',
  ontologies: [{ index: 0, data: { label: 'electron microscopy' }, segments }],
  segments: [],
});

const buildStore = () => ({
  ontology_index_for_edit: -1,
  toggable_segments: [],
  changeDeviceDescription: sinon.spy(),
  toggleSegment: () => {},
});

describe('OntologySegmentsList', () => {
  let sandbox;

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    sandbox.stub(UserStore, 'getState').returns({ segmentKlasses: [klass(1, 'TEM'), klass(2, 'SEM')] });
  });

  afterEach(() => sandbox.restore());

  it('renders each Details form through GenericSGDetails so toolbar settings reach the form', () => {
    const element = buildElement([{ segment_klass_id: 1 }, { segment_klass_id: 2, show: false }]);
    const wrapper = shallow(<OntologySegmentsList store={buildStore()} element={element} />);

    const details = wrapper.find(GenericSGDetails);
    expect(details).toHaveLength(1);
    expect(details.prop('klass').label).toEqual('TEM');
    expect(details.prop('defaultShowOverview')).toBe(false);
  });

  it('writes form changes back to the device description segments', () => {
    const store = buildStore();
    const element = buildElement([{ segment_klass_id: 1 }]);
    const wrapper = shallow(<OntologySegmentsList store={store} element={element} />);

    const segment = { segment_klass_id: 1, properties: {} };
    wrapper.find(GenericSGDetails).prop('onChange')(segment);
    expect(store.changeDeviceDescription.calledWith('segments', [segment])).toBe(true);
  });

  it('wraps the selection-mode forms in a GenUIProvider', () => {
    const element = buildElement([{ segment_klass_id: 1 }, { segment_klass_id: 2, show: false }]);
    const wrapper = shallow(<OntologySegmentsList store={buildStore()} element={element} isSelection />);

    expect(wrapper.find(GenUIProvider)).toHaveLength(2);
    expect(wrapper.find(GenUIProvider).first().find(GenInterface)).toHaveLength(1);
  });

  it('keeps the selection-mode form layers collapsed', () => {
    const element = buildElement([{ segment_klass_id: 1 }]);
    const wrapper = shallow(<OntologySegmentsList store={buildStore()} element={element} isSelection />);

    expect(wrapper.find(GenInterface).prop('expandAll')).toBe(false);
  });

  it('renders the forms of a read-only device description read-only', () => {
    const element = { ...buildElement([{ segment_klass_id: 1 }]), can_update: false };

    const details = shallow(<OntologySegmentsList store={buildStore()} element={element} />);
    expect(details.find(GenericSGDetails).prop('readOnly')).toBe(true);

    const selection = shallow(<OntologySegmentsList store={buildStore()} element={element} isSelection />);
    expect(selection.find(GenInterface).prop('editMode')).toBe(false);
  });

  it('keeps the forms of an editable device description editable', () => {
    const element = { ...buildElement([{ segment_klass_id: 1 }]), can_update: true };

    const details = shallow(<OntologySegmentsList store={buildStore()} element={element} />);
    expect(details.find(GenericSGDetails).prop('readOnly')).toBe(false);

    const selection = shallow(<OntologySegmentsList store={buildStore()} element={element} isSelection />);
    expect(selection.find(GenInterface).prop('editMode')).toBe(undefined);
  });

  it('skips forms whose klass is not in the user store', () => {
    const element = buildElement([{ segment_klass_id: 1 }, { segment_klass_id: 99 }]);

    const details = shallow(<OntologySegmentsList store={buildStore()} element={element} />);
    expect(details.find(GenericSGDetails)).toHaveLength(1);

    const selection = shallow(<OntologySegmentsList store={buildStore()} element={element} isSelection />);
    expect(selection.find(GenUIProvider)).toHaveLength(1);
  });
});
