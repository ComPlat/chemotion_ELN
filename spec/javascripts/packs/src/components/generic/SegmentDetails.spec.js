import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import Enzyme, { shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
// Loaded first: importing the component before the root store hits a circular import.
import 'src/stores/mobx/RootStore';
import { List } from 'immutable';
import {
  PropertiesSegments, addSegmentTabs, SegmentTabs, hiddenSegmentsWithInput
} from 'src/components/generic/SegmentDetails';
import GenericSGDetails from 'src/components/generic/GenericSGDetails';
import { getArrayFromLayout } from 'src/utilities/CollectionTabsHelper';
import UIStore from 'src/stores/alt/stores/UIStore';
import UserStore from 'src/stores/alt/stores/UserStore';

Enzyme.configure({ adapter: new Adapter() });

const klass = (id, tab) => ({
  id,
  label: `Segment ${id}`,
  is_active: true,
  element_klass: { name: 'sample' },
  properties_release: { layers: {} },
  metadata_release: { element: { tab, type: '' } },
});

const sample = (canUpdate) => ({
  id: 1, type: 'sample', segments: [], can_update: canUpdate,
});

const segmentDetails = (element) => {
  const inline = shallow(<PropertiesSegments element={element} onChange={() => {}} />)
    .find(GenericSGDetails);
  const tabs = {};
  addSegmentTabs(element, () => {}, tabs);
  const own = Object.values(tabs).map((tab) => shallow(<div>{tab}</div>).find(GenericSGDetails));
  const generic = Object.values(SegmentTabs(element, () => {}))
    .map((tab) => shallow(<div>{tab()}</div>).find(GenericSGDetails));
  return [inline, ...own, ...generic];
};

describe('SegmentDetails', () => {
  beforeEach(() => {
    // Turns the user's segment feature on: matrix bit 1 is the 'segment' entry.
    sinon.stub(UIStore, 'getState').returns({ matrices: { segment: 1 } });
    sinon.stub(UserStore, 'getState').returns({
      currentUser: { matrix: 3 },
      segmentKlasses: [klass(1, 'properties'), klass(2, '')],
    });
  });

  afterEach(() => sinon.restore());

  it('renders the segments of a read-only host read-only', () => {
    const details = segmentDetails(sample(false));

    expect(details).toHaveLength(3);
    details.forEach((d) => {
      expect(d).toHaveLength(1);
      expect(d.prop('readOnly')).toBe(true);
    });
  });

  it('keeps the segments of an editable or unsaved host editable', () => {
    [true, undefined].forEach((canUpdate) => {
      segmentDetails(sample(canUpdate)).forEach((d) => {
        expect(d).toHaveLength(1);
        expect(d.prop('readOnly')).toBe(false);
      });
    });
  });
});

describe('SegmentTabs', () => {
  const catalKlass = (id, label, isActive) => ({
    id,
    label,
    is_active: isActive,
    element_klass: { name: 'catal' },
    properties_release: { layers: {} },
  });

  beforeEach(() => {
    sinon.stub(UIStore, 'getState').returns({ matrices: { segment: 1 } });
    sinon.stub(UserStore, 'getState').returns({
      currentUser: { matrix: 2 },
      segmentKlasses: [catalKlass(1, 'active', true), catalKlass(2, 'inactive', false)],
    });
  });

  afterEach(() => { sinon.restore(); });

  it('leaves out an inactive segment the element has no data for', () => {
    const tabs = SegmentTabs({ type: 'catal', segments: [] }, () => {});

    expect(Object.keys(tabs)).toEqual(['active']);
  });

  it('keeps an inactive segment the element already has data for', () => {
    const element = {
      type: 'catal',
      segments: [{ segment_klass_id: 2, properties: { layers: {} } }],
    };

    const tabs = SegmentTabs(element, () => {});

    expect(Object.keys(tabs)).toEqual(['active', 'inactive']);
  });
});

describe('hiddenSegmentsWithInput', () => {
  const segment = (klassId, properties) => ({ segment_klass_id: klassId, properties });
  const element = (segments) => ({ id: 1, type: 'sample', segments });

  beforeEach(() => {
    sinon.stub(UserStore, 'getState').returns({
      currentUser: { matrix: 3 },
      segmentKlasses: [klass(1, ''), klass(2, ''), klass(3, 'properties')],
    });
  });

  afterEach(() => sinon.restore());

  it('shows a hidden segment the record has with user input', () => {
    const el = element([segment(1, { layers: {}, u_flag: true })]);

    expect(hiddenSegmentsWithInput(el, List(['properties']))).toEqual(['Segment 1']);
  });

  it('keeps a hidden segment hidden when its u_flag is false', () => {
    const el = element([segment(1, { layers: {}, u_flag: false })]);

    expect(hiddenSegmentsWithInput(el, List(['properties']))).toEqual([]);
  });

  it('shows a hidden segment without u_flag, saved before the flag existed', () => {
    const el = element([segment(1, { layers: {} }), segment(2, undefined)]);

    expect(hiddenSegmentsWithInput(el, List(['properties']))).toEqual(['Segment 1', 'Segment 2']);
  });

  it('leaves a segment the layout shows to the visible tabs', () => {
    const el = element([
      segment(1, { layers: {}, u_flag: true }),
      segment(2, { layers: {}, u_flag: false }),
    ]);

    expect(hiddenSegmentsWithInput(el, List(['properties', 'Segment 1', 'Segment 2']))).toEqual([]);
  });

  it('keeps a hidden segment the record does not have hidden', () => {
    expect(hiddenSegmentsWithInput(element([]), List(['properties']))).toEqual([]);
  });

  it('matches the klasses of the given kind only, own-tab ones by default', () => {
    const el = element([segment(1, { layers: {} }), segment(3, { layers: {} })]);

    expect(hiddenSegmentsWithInput(el, List())).toEqual(['Segment 1']);
    expect(hiddenSegmentsWithInput(el, List(), 'properties')).toEqual(['Segment 3']);
  });

  it('matches a klass for one sample type only on samples of that type', () => {
    const mixtureOnly = {
      ...klass(4, 'properties'), metadata_release: { element: { tab: 'properties', type: 'Mixture' } },
    };
    UserStore.getState.returns({ currentUser: { matrix: 3 }, segmentKlasses: [mixtureOnly] });
    const el = element([segment(4, { layers: {}, u_flag: true })]);

    expect(hiddenSegmentsWithInput({ ...el, sample_type: 'Micromolecule' }, List(), 'properties')).toEqual([]);
    expect(hiddenSegmentsWithInput({ ...el, sample_type: 'Mixture' }, List(), 'properties')).toEqual(['Segment 4']);
  });

  it('shows a hidden segment of an inactive klass the record has with user input', () => {
    const inactive = { ...klass(1, ''), is_active: false };
    UserStore.getState.returns({ currentUser: { matrix: 3 }, segmentKlasses: [inactive] });
    const el = element([segment(1, { layers: {}, u_flag: true })]);

    expect(hiddenSegmentsWithInput(el, List(['properties']))).toEqual(['Segment 1']);
  });
});

describe('embedded segments in the Tab Layout', () => {
  const segment = (klassId, properties) => ({ segment_klass_id: klassId, properties });
  const embedded = (id, overrides = {}) => ({ ...klass(id, 'properties'), ...overrides });
  const sampleWith = (segments) => ({ id: 1, type: 'sample', segments });
  // The klass labels PropertiesSegments renders for this element and Tab Layout list.
  const rendered = (element, props = {}) => shallow(
    <PropertiesSegments element={element} onChange={() => {}} {...props} />
  ).find(GenericSGDetails).map((d) => d.prop('klass').label);

  let klasses;

  beforeEach(() => {
    klasses = [klass(1, ''), embedded(2), embedded(3)];
    sinon.stub(UIStore, 'getState').returns({ matrices: { segment: 1 } });
    sinon.stub(UserStore, 'getState').callsFake(() => ({
      currentUser: { matrix: 3 },
      segmentKlasses: klasses,
    }));
  });

  afterEach(() => sinon.restore());

  describe('addSegmentTabs', () => {
    it('lists the embedded segments under their labels, with no tab content', () => {
      const tabs = { properties: 'host tab' };
      addSegmentTabs(sampleWith([]), () => {}, tabs, 'properties');

      expect(Object.keys(tabs)).toEqual(['properties', 'Segment 1', 'Segment 2', 'Segment 3']);
      expect(tabs['Segment 1']).toBeTruthy();
      expect(tabs['Segment 2']).toBe(null);
      expect(tabs['Segment 3']).toBe(null);
    });

    it('lists own-tab segments only without an embed tab', () => {
      const tabs = {};
      addSegmentTabs(sampleWith([]), () => {}, tabs);

      expect(Object.keys(tabs)).toEqual(['Segment 1']);
    });

    it('lists an inactive embedded segment only when the record has it', () => {
      klasses = [embedded(2, { is_active: false })];
      const without = {};
      addSegmentTabs(sampleWith([]), () => {}, without, 'properties');
      const withIt = {};
      addSegmentTabs(sampleWith([segment(2, { layers: {} })]), () => {}, withIt, 'properties');

      expect(Object.keys(without)).toEqual([]);
      expect(Object.keys(withIt)).toEqual(['Segment 2']);
    });

    it('keeps the content of a tab with the same name', () => {
      klasses = [embedded(2, { label: 'analyses' })];
      const tabs = { analyses: 'host tab' };
      const titles = {};
      addSegmentTabs(sampleWith([]), () => {}, tabs, 'properties', titles);

      expect(tabs.analyses).toEqual('host tab');
      expect(titles).toEqual({});
    });

    it('titles the embedded segments with their host tab in small text', () => {
      const titles = {};
      addSegmentTabs(sampleWith([]), () => {}, {}, 'properties', titles);
      const title = shallow(<div>{titles['Segment 2']}</div>);

      expect(Object.keys(titles)).toEqual(['Segment 2', 'Segment 3']);
      expect(title.text()).toEqual('Segment 2 (in Properties tab)');
      expect(title.find('small').text()).toEqual('(in Properties tab)');
    });

    it('names the Scheme tab for a reaction', () => {
      klasses = [{ ...klass(2, 'scheme'), element_klass: { name: 'reaction' } }];
      const titles = {};
      addSegmentTabs({ id: 1, type: 'reaction', segments: [] }, () => {}, {}, 'scheme', titles);

      expect(shallow(<div>{titles['Segment 2']}</div>).find('small').text()).toEqual('(in Scheme tab)');
    });

    it('leaves out the device description segments placed in the Details tab', () => {
      const dd = (id, tab) => ({ ...klass(id, tab), element_klass: { name: 'device_description' } });
      klasses = [dd(1, ''), dd(2, 'properties'), dd(3, 'detail')];
      const tabs = {};
      addSegmentTabs({ id: 1, type: 'device_description', segments: [] }, () => {}, tabs, 'properties');

      expect(Object.keys(tabs)).toEqual(['Segment 1', 'Segment 2']);
    });

    it('hides an embedded label the layout does not hold and shows one with a positive order', () => {
      const tabs = { properties: 'host tab', analyses: 'host tab' };
      addSegmentTabs(sampleWith([]), () => {}, tabs, 'properties');

      const { visible, hidden } = getArrayFromLayout(
        { properties: 1, 'Segment 2': 2, analyses: 3 },
        'sample',
        false,
        Object.keys(tabs),
      );

      expect(visible.toArray()).toEqual(['properties', 'Segment 2', 'analyses']);
      expect(hidden.toArray()).toEqual(['Segment 1', 'Segment 3']);
    });
  });

  describe('PropertiesSegments', () => {
    it('skips an embedded segment the layout hides', () => {
      expect(rendered(sampleWith([]), { visible: List(['properties', 'Segment 2']) }))
        .toEqual(['Segment 2']);
    });

    it('shows a hidden embedded segment the record has with user input', () => {
      const el = sampleWith([segment(3, { layers: {}, u_flag: true })]);

      expect(rendered(el, { visible: List(['properties']) })).toEqual(['Segment 3']);
    });

    it('shows a hidden embedded segment the record has without u_flag', () => {
      const el = sampleWith([segment(3, { layers: {} })]);

      expect(rendered(el, { visible: List(['properties']) })).toEqual(['Segment 3']);
    });

    it('keeps a hidden embedded segment hidden when its u_flag is false', () => {
      const el = sampleWith([segment(3, { layers: {}, u_flag: false })]);

      expect(rendered(el, { visible: List(['properties']) })).toEqual([]);
    });

    it('keeps a hidden segment hidden without the user-input exception', () => {
      const el = sampleWith([segment(3, { layers: {}, u_flag: true })]);

      expect(rendered(el, { visible: List(['properties']), showHiddenWithInput: false })).toEqual([]);
      expect(rendered(el, { visible: List(['Segment 3']), showHiddenWithInput: false }))
        .toEqual(['Segment 3']);
    });

    it('follows the order of the layout', () => {
      const visible = List(['Segment 3', 'properties', 'Segment 1', 'Segment 2']);

      expect(rendered(sampleWith([]), { visible })).toEqual(['Segment 3', 'Segment 2']);
      expect(rendered(sampleWith([]), { visible, showHiddenWithInput: false }))
        .toEqual(['Segment 3', 'Segment 2']);
    });

    it('puts the hidden segments with user input after the ones the layout shows', () => {
      klasses = [embedded(2), embedded(3), embedded(4), embedded(5)];
      const el = sampleWith([segment(3, { layers: {}, u_flag: true }), segment(2, { layers: {} })]);

      expect(rendered(el, { visible: List(['Segment 5', 'properties', 'Segment 4']) }))
        .toEqual(['Segment 5', 'Segment 4', 'Segment 2', 'Segment 3']);
    });

    it('shows every embedded segment in klass order when no list is passed', () => {
      expect(rendered(sampleWith([]))).toEqual(['Segment 2', 'Segment 3']);
    });
  });
});
