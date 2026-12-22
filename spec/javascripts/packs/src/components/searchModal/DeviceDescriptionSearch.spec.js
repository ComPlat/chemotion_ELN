import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { afterEach, beforeEach, describe, it } from 'mocha';
import { configure, mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { StoreContext } from 'src/stores/mobx/RootStore';
import DetailSearch from 'src/components/searchModal/forms/DetailSearch';
import AdvancedSearchRow from 'src/components/searchModal/forms/AdvancedSearchRow';
import DeviceDescriptionData from 'src/components/searchModal/forms/DeviceDescriptionData';
import { Select } from 'src/components/common/Select';
import UserStore from 'src/stores/alt/stores/UserStore';
import UIStore from 'src/stores/alt/stores/UIStore';

configure({ adapter: new Adapter() });

describe('Device software and data search controls', () => {
  let wrapper;
  let search;

  beforeEach(() => {
    search = {
      searchElement: { table: 'device_descriptions', element_table: 'device_descriptions', element_id: 0 },
      detailSearchValues: [],
      advancedSearchValues: [{ link: '', match: 'ILIKE', field: {}, value: '', unit: '' }],
      activeTabKey: 0,
      addDetailSearchValue: sinon.spy(),
      removeDetailSearchValue: sinon.spy(),
      addAdvancedSearchValue: sinon.spy(),
      removeErrorMessage: sinon.spy(),
    };
    sinon.stub(UserStore, 'getState').returns({
      chmos: [], bao: [], rxnos: [], unitsSystem: [], segmentKlasses: [], genericEls: [], dsKlasses: [],
      profile: { data: { layout_detail_device_description: { properties: 1 } } },
    });
    sinon.stub(UIStore, 'getState').returns({ currentCollection: {} });
  });

  afterEach(() => {
    if (wrapper) wrapper.unmount();
    sinon.restore();
  });

  const render = (component) => {
    wrapper = mount(<StoreContext.Provider value={{ search }}>{component}</StoreContext.Provider>);
  };

  it('renders the new section and gives software and storage subfields separate identities', () => {
    render(<DetailSearch />);

    expect(wrapper.text()).toContain('Software and data');
    ['software_name', 'software_version', 'data_formats', 'data_storage_locations_location',
      'data_storage_locations_link', 'instrument_web_page'].forEach((key) => {
      expect(wrapper.find(`input#input_${key}`).length).toBe(1);
    });
    ['application_name', 'application_version', 'vendor_url'].forEach((key) => {
      expect(wrapper.find(`input#input_${key}`).length).toBe(0);
    });
  });

  [
    ['software_name', 'software', 'name', 'Velox'],
    ['software_version', 'software', 'version', '3.2'],
    ['data_formats', 'data_formats', undefined, 'TIFF'],
    ['data_storage_locations_location', 'data_storage_locations', 'location', '/backup'],
    ['data_storage_locations_link', 'data_storage_locations', 'link', 'https://archive.example'],
    ['instrument_web_page', 'instrument_web_page', undefined, 'https://instrument.example'],
  ].forEach(([key, column, opt, value]) => {
    it(`submits the current ${key} field in detailed search`, () => {
      render(<DetailSearch />);
      wrapper.find(`input#input_${key}`).simulate('change', { target: { value } });

      const [storedKey, filter] = search.addDetailSearchValue.firstCall.args;
      expect(storedKey).toBe(key);
      expect(filter.field).toMatchObject({ column, table: 'device_descriptions' });
      expect(filter.field.opt).toBe(opt);
      expect(filter.value).toBe(value);
    });
  });

  it('offers the current software and data fields in advanced search and retains their JSON keys', () => {
    render(<AdvancedSearchRow idx={0} />);
    const select = wrapper.find(Select).findWhere((node) => node.prop('className') === 'field-select-options');
    const options = select.prop('options');

    ['Software name', 'Software version', 'Data formats', 'Storage location', 'Storage link',
      'Instrument web page'].forEach((label) => {
      expect(options.some((option) => option.label === label)).toBe(true);
    });
    const nameOption = options.find((option) => option.label === 'Software name');
    select.prop('onChange')(nameOption);
    expect(search.addAdvancedSearchValue.firstCall.args[1].field).toMatchObject({
      column: 'software', opt: 'name', table: 'device_descriptions',
    });
    expect(DeviceDescriptionData.device_descriptions.some((option) => option.label === 'Application name')).toBe(false);
  });
});
