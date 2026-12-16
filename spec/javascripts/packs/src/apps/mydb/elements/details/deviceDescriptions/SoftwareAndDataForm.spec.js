import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { afterEach, describe, it } from 'mocha';
import { configure, mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import DatePicker from 'react-datepicker';
import { Select } from 'src/components/common/Select';
import SoftwareAndDataForm from 'src/apps/mydb/elements/details/deviceDescriptions/propertiesTab/SoftwareAndDataForm';

configure({ adapter: new Adapter() });

describe('SoftwareAndDataForm', () => {
  let wrapper;
  let device;
  let store;
  let host;

  const render = (software = [], fields = {}, readonly = false) => {
    device = {
      type: 'device_description', software, data_formats: [], data_formats_other: '', remote_service_access: '',
      vendor_url: 'https://vendor.example', data_storage_location: '', data_storage_valid_from: '',
      data_storage_locations: [], data_storage_comment: '', instrument_web_page: '', ...fields,
    };
    store = {
      key_prefix: 'test',
      multiRowFields: [],
      changeDeviceDescription: sinon.spy((field, value) => {
        device = { ...device, [field]: value };
        wrapper.setProps({
          children: <SoftwareAndDataForm deviceDescription={device} store={store} readonly={readonly} />,
        });
      }),
    };
    host = document.createElement('div');
    document.body.appendChild(host);
    wrapper = mount(
      <DndProvider backend={HTML5Backend} context={window}>
        <SoftwareAndDataForm deviceDescription={device} store={store} readonly={readonly} />
      </DndProvider>,
      { attachTo: host }
    );
  };

  const button = (label) => wrapper.find(`button[aria-label="${label}"]`);
  const input = (label) => wrapper.find(`input[aria-label="${label}"]`);
  const datePicker = (label) => wrapper.find(DatePicker)
    .filterWhere((node) => node.prop('customInput')?.props['aria-label'] === label);
  const select = (name) => wrapper.find(Select).filterWhere((node) => node.prop('name') === name);

  afterEach(() => {
    if (wrapper && wrapper.length) wrapper.unmount();
    if (host) host.remove();
    wrapper = null;
    host = null;
    sinon.restore();
  });

  it('starts empty and adds independent software entries', () => {
    render();
    expect(wrapper.text()).toContain('(No data)');
    button('Add software entry').simulate('click');
    button('Add software entry').simulate('click');
    input('Software name 1').simulate('change', { target: { value: 'TopSpin' } });
    input('Software version 1').simulate('change', { target: { value: '4.5' } });
    input('Software version 2').simulate('change', { target: { value: '4.0' } });

    expect(device.software[0]).toMatchObject({ name: 'TopSpin', version: '4.5', comment: '' });
    expect(device.software[1]).toMatchObject({ name: '', version: '4.0', comment: '' });
  });

  it('omits the comment column while preserving existing row comments during edits', () => {
    render([{ name: 'Control', comment: 'Existing installation details' }]);

    expect(wrapper.find('table').first().find('thead th').map((column) => column.text())).toEqual([
      '', 'Role', 'Name', 'Version', 'Installed', 'Deactivated',
    ]);
    expect(input('Software comment 1').length).toBe(0);
    input('Software name 1').simulate('change', { target: { value: 'Updated control' } });

    expect(device.software[0]).toEqual({ name: 'Updated control', comment: 'Existing installation details' });
    button('Remove software entry 1').simulate('click');
    expect(wrapper.find('table').first().find('tbody td').prop('colSpan')).toBe(6);
  });

  it('displays saved data with disabled controls and prevents read-only edits and reordering', () => {
    const rows = [{ name: 'Control', installed: '2026-12-11' }, { name: 'Analysis', deactivated: '2026-12-12' }];
    render(rows, {
      data_storage_locations: [{ location: '/archive', link: 'https://archive.example',
        valid_from: '2026-12-11T09:30:00Z' }],
      data_formats: ['other'], data_formats_other: '*.custom',
    }, true);

    expect(input('Software name 1').prop('value')).toBe('Control');
    expect(input('Software installed 1').prop('value')).toBe('11/12/2026');
    expect(wrapper.find('input[name="data_formats_other"]').prop('value')).toBe('*.custom');
    wrapper.find('input').forEach((control) => expect(control.prop('disabled')).toBe(true));
    wrapper.find(Select).forEach((control) => expect(control.prop('isDisabled')).toBe(true));
    wrapper.find('button').forEach((control) => {
      expect(control.prop('disabled')).toBe(true);
      control.getDOMNode().click();
    });
    expect(wrapper.find('button.react-datepicker__close-icon').length).toBe(0);
    button('Move software entry 1').simulate('keydown', { key: 'ArrowDown' });
    input('Software name 1').simulate('change', { target: { value: 'Changed' } });
    const dragStart = new window.MouseEvent('dragstart', { bubbles: true, cancelable: true });
    button('Move software entry 1').getDOMNode().dispatchEvent(dragStart);

    expect(dragStart.defaultPrevented).toBe(true);
    const storageDragStart = new window.MouseEvent('dragstart', { bubbles: true, cancelable: true });
    button('Move storage location 1').getDOMNode().dispatchEvent(storageDragStart);
    button('Move storage location 1').simulate('keydown', { key: 'ArrowDown' });
    input('Data storage location 1').simulate('change', { target: { value: 'Changed' } });
    expect(storageDragStart.defaultPrevented).toBe(true);
    expect(store.changeDeviceDescription.called).toBe(false);
    expect(device.software).toBe(rows);
    expect(wrapper.find('.react-datepicker').length).toBe(0);
  });

  it('disables adding software and storage rows on an empty read-only form', () => {
    render([], {}, true);

    ['Add software entry', 'Add storage location'].forEach((label) => {
      expect(button(label).prop('disabled')).toBe(true);
      button(label).getDOMNode().click();
    });

    expect(wrapper.text()).toContain('(No data)');
    expect(wrapper.find(DatePicker).length).toBe(0);
    expect(store.changeDeviceDescription.called).toBe(false);
  });

  it('still reorders editable rows through drag and drop', async () => {
    render([{ name: 'A' }, { name: 'B' }]);
    const dragStart = new window.MouseEvent('dragstart', { bubbles: true, cancelable: true });
    button('Move software entry 1').getDOMNode().dispatchEvent(dragStart);
    expect(dragStart.defaultPrevented).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    button('Move software entry 2').closest('tr').getDOMNode()
      .dispatchEvent(new window.MouseEvent('drop', { bubbles: true, cancelable: true }));

    expect(device.software.map((row) => row.name)).toEqual(['B', 'A']);
  });

  it('prevents a drop when the form becomes read-only during a drag', async () => {
    render([{ name: 'A' }, { name: 'B' }]);
    button('Move software entry 1').getDOMNode()
      .dispatchEvent(new window.MouseEvent('dragstart', { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    wrapper.setProps({ children: <SoftwareAndDataForm deviceDescription={device} store={store} readonly /> });
    button('Move software entry 2').closest('tr').getDOMNode()
      .dispatchEvent(new window.MouseEvent('drop', { bubbles: true, cancelable: true }));

    expect(store.changeDeviceDescription.called).toBe(false);
    expect(device.software.map((row) => row.name)).toEqual(['A', 'B']);
  });

  it('selects and clears a role using the screenshot choices', () => {
    render([{ name: 'Control', role: '' }]);
    const role = () => wrapper.find(Select).filterWhere((node) => node.prop('aria-label') === 'Software role 1');
    const options = role().prop('options');
    expect(options.map((option) => option.value)).toContain('operating system (support PC)');
    role().prop('onChange')(options[0]);
    expect(device.software[0].role).toBe('microscope control / user interface');
    role().prop('onChange')(null);
    expect(device.software[0].role).toBe('');
  });

  it('keeps installed and deactivated dates as calendar dates and allows clearing them', () => {
    render([{ name: 'Control', installed: '2026-12-11', deactivated: null }]);
    ['installed', 'deactivated'].forEach((field) => {
      expect(input(`Software ${field} 1`).prop('placeholder')).toBe('dd/mm/yyyy');
      expect(datePicker(`Software ${field} 1`).prop('showTimeSelect')).not.toBe(true);
    });
    expect(input('Software installed 1').prop('value')).toBe('11/12/2026');
    datePicker('Software deactivated 1').prop('onChange')(new Date(2026, 11, 12, 23, 30));
    datePicker('Software installed 1').find('button.react-datepicker__close-icon').simulate('click');
    expect(device.software[0]).toMatchObject({ installed: '', deactivated: '2026-12-12' });
  });

  it('rejects invalid date text and reads day before month in both software date controls', () => {
    // The shared setup creates a second window; match the constructor to these inputs.
    sinon.stub(global, 'HTMLInputElement').value(window.HTMLInputElement);
    render([{ name: 'Control', installed: '2026-12-11', deactivated: '2026-12-11' }]);
    ['installed', 'deactivated'].forEach((field) => {
      const control = input(`Software ${field} 1`).getDOMNode();
      ['unknown', 'spring 2020', 'v3 install', '2026-12-11', '30/02/2026', '1/2/2026'].forEach((value) => {
        control.value = value;
        input(`Software ${field} 1`).simulate('change', { target: control });
        expect(device.software[0][field]).toBe('2026-12-11');
      });
      control.value = '12/11/2026';
      input(`Software ${field} 1`).simulate('change', { target: control });
      expect(device.software[0][field]).toBe('2026-11-12');
      control.value = '29/02/2024';
      input(`Software ${field} 1`).simulate('change', { target: control });
      expect(device.software[0][field]).toBe('2024-02-29');
    });
  });

  it('removes just the selected row without mutating the original array', () => {
    const rows = Object.freeze([Object.freeze({ name: 'A' }), Object.freeze({ name: 'B' })]);
    render(rows);
    button('Remove software entry 1').simulate('click');
    expect(device.software).toEqual([{ name: 'B' }]);
    expect(rows.length).toBe(2);
    button('Remove software entry 1').simulate('click');
    expect(device.software).toEqual([]);
  });

  it('reorders rows with the handle keyboard controls and keeps moves within the table', () => {
    render([{ name: 'A' }, { name: 'B' }]);
    button('Move software entry 1').simulate('keydown', { key: 'ArrowUp' });
    expect(store.changeDeviceDescription.called).toBe(false);
    button('Move software entry 1').simulate('keydown', { key: 'ArrowDown' });
    expect(device.software.map((row) => row.name)).toEqual(['B', 'A']);
    button('Move software entry 2').simulate('keydown', { key: 'ArrowDown' });
    expect(store.changeDeviceDescription.callCount).toBe(1);
  });

  it('keeps focus on the same entry through repeated keyboard moves', () => {
    render([{ name: 'A' }, { name: 'B' }, { name: 'C' }]);
    const handle = button('Move software entry 1').getDOMNode();
    handle.focus();
    const pressKey = (key) => wrapper.find('button[aria-label^="Move software entry "]')
      .filterWhere((node) => node.getDOMNode() === document.activeElement)
      .simulate('keydown', { key });

    pressKey('ArrowDown');
    expect(device.software.map((row) => row.name)).toEqual(['B', 'A', 'C']);
    expect(document.activeElement).toBe(button('Move software entry 2').getDOMNode());
    pressKey('ArrowDown');
    expect(device.software.map((row) => row.name)).toEqual(['B', 'C', 'A']);
    expect(document.activeElement).toBe(button('Move software entry 3').getDOMNode());
    pressKey('ArrowUp');
    pressKey('ArrowUp');
    expect(device.software.map((row) => row.name)).toEqual(['A', 'B', 'C']);
    expect(document.activeElement).toBe(handle);
  });

  it('keeps the input mounted and focused while typing without adding identity fields to the data', () => {
    render([{ name: '' }]);
    const nameInput = input('Software name 1').getDOMNode();
    nameInput.focus();

    ['A', 'An', 'Analysis'].forEach((value) => {
      input('Software name 1').simulate('change', { target: { value } });
      expect(input('Software name 1').getDOMNode()).toBe(nameInput);
      expect(document.activeElement).toBe(nameInput);
    });

    expect(device.software).toEqual([{ name: 'Analysis' }]);
  });

  it('keeps a surviving row\'s role search when an identical preceding row is removed', () => {
    render([{ name: 'Control' }, { name: 'Control' }]);
    const roleSearch = (index) => wrapper.find(Select)
      .filterWhere((node) => node.prop('aria-label') === `Software role ${index}`)
      .find('input[role="combobox"]');
    const searchInput = roleSearch(2).getDOMNode();
    searchInput.focus();
    searchInput.value = 'microscope';
    roleSearch(2).simulate('change', { target: searchInput });
    expect(roleSearch(2).prop('value')).toBe('microscope');

    button('Remove software entry 1').simulate('click');

    expect(device.software).toEqual([{ name: 'Control' }]);
    expect(roleSearch(1).getDOMNode()).toBe(searchInput);
    expect(roleSearch(1).prop('value')).toBe('microscope');
  });

  it('selects and clears remote service access', () => {
    render();
    select('remote_service_access').prop('onChange')({ value: 'no', label: 'no' });
    expect(device.remote_service_access).toBe('no');
    select('remote_service_access').prop('onChange')(null);
    expect(device.remote_service_access).toBe('');
  });

  it('selects multiple data formats and clears them to an empty array', () => {
    render();
    const options = select('data_formats').prop('options');
    expect(options.map((option) => option.value)).toContain('Bruker Esprit (*.bcf)');
    select('data_formats').prop('onChange')(
      options.filter((option) => ['Velox (*.emd)', 'HDF5 (*.hdf5, *.h5)'].includes(option.value))
    );
    expect(device.data_formats).toEqual(['Velox (*.emd)', 'HDF5 (*.hdf5, *.h5)']);
    select('data_formats').prop('onChange')([]);
    expect(device.data_formats).toEqual([]);
  });

  it('places remote access and data formats in two thirds of the same row', () => {
    render();
    const remoteColumn = select('remote_service_access').parents('.col-md-4').first();
    const formatsColumn = select('data_formats').parents('.col-md-4').first();

    expect(remoteColumn.length).toBe(1);
    expect(formatsColumn.length).toBe(1);
    expect(remoteColumn.getDOMNode().parentElement).toBe(formatsColumn.getDOMNode().parentElement);
    expect(wrapper.find('input[name="data_formats_other"]').length).toBe(0);
  });

  it('puts all six generic formats at the top and keeps the existing instrument formats', () => {
    render();
    const values = select('data_formats').prop('options').map((option) => option.value);

    expect(values.slice(0, 6)).toEqual(['*.txt', '*.csv', '*.jcamp-dx', '*.xlsx', '*.raw', '*.zip']);
    expect(values.slice(6)).toContain('Velox (*.emd)');
    expect(values).toContain('other');
  });

  it('reveals the third column for other formats and retains its text when hidden and shown again', () => {
    render();
    const options = select('data_formats').prop('options');
    const other = options.find((option) => option.value === 'other');
    const csv = options.find((option) => option.value === '*.csv');
    select('data_formats').prop('onChange')([csv, other]);
    const control = () => wrapper.find('input[name="data_formats_other"]');
    const column = control().parents('.col-md-4').first();
    const row = column.getDOMNode().parentElement;
    expect(row).toBe(select('data_formats').parents('.col-md-4').first().getDOMNode().parentElement);
    expect(row.children.length).toBe(3);

    control().simulate('change', { target: { value: '*.custom, *.legacy' } });
    expect(device.data_formats_other).toBe('*.custom, *.legacy');
    expect(device.data_formats).toEqual(['*.csv', 'other']);
    select('data_formats').prop('onChange')([csv]);
    expect(control().length).toBe(0);
    expect(device.data_formats_other).toBe('*.custom, *.legacy');
    select('data_formats').prop('onChange')([csv, other]);
    expect(control().prop('value')).toBe('*.custom, *.legacy');
    control().simulate('change', { target: { value: '' } });
    expect(device.data_formats_other).toBe('');
  });

  it('restores saved custom formats in the text field without adding them to the selected formats', () => {
    render([], { data_formats: ['*.txt', 'other'], data_formats_other: '*.custom' });

    expect(wrapper.find('input[name="data_formats_other"]').prop('value')).toBe('*.custom');
    expect(select('data_formats').prop('value').map((option) => option.value)).toEqual(['*.txt', 'other']);
  });

  it('shows an empty text control for an existing other selection without saved custom text', () => {
    render([], { data_formats: ['other'], data_formats_other: null });

    expect(wrapper.find('input[name="data_formats_other"]').prop('value')).toBe('');
    wrapper.find('input[name="data_formats_other"]').simulate('change', { target: { value: '*.custom' } });
    expect(device.data_formats_other).toBe('*.custom');
  });

  it('reloads a timestamp as a Date and preserves the instant when selecting or clearing', () => {
    const timestamp = '2026-12-11T09:30:00.000Z';
    render([], { data_storage_locations: [{ location: '/archive', link: '', valid_from: timestamp }] });
    expect(wrapper.find(DatePicker).prop('selected')).toEqual(new Date(timestamp));
    expect(wrapper.find(DatePicker).prop('timeIntervals')).toBe(15);
    wrapper.find(DatePicker).prop('onChange')(new Date('2026-12-11T12:15:00+01:00'));
    expect(device.data_storage_locations[0].valid_from).toBe('2026-12-11T11:15:00.000Z');
    wrapper.find(DatePicker).prop('onChange')(null);
    expect(device.data_storage_locations[0].valid_from).toBe('');
    expect(wrapper.find(DatePicker).prop('selected')).toBe(null);
    expect(input('Storage valid from 1').prop('placeholder')).toBe('dd/MM/YYYY HH:mm');
  });

  it('shows the empty datetime input immediately with the muted date-and-time hint', () => {
    render();
    button('Add storage location').simulate('click');
    store.changeDeviceDescription.resetHistory();
    expect(input('Storage valid from 1').prop('value')).toBe('');
    expect(input('Storage valid from 1').prop('placeholder')).toBe('dd/MM/YYYY HH:mm');
    expect(wrapper.find('button[aria-label^="Record storage time"]').length).toBe(0);
    expect(wrapper.find(DatePicker).prop('selected')).toBe(null);
    expect(wrapper.find(DatePicker).prop('showTimeSelect')).toBe(true);
    expect(store.changeDeviceDescription.called).toBe(false);
    wrapper.find(DatePicker).prop('onChange')(new Date('2026-12-11T10:15:00Z'));
    expect(device.data_storage_locations[0].valid_from).toBe('2026-12-11T10:15:00.000Z');
  });

  it('adds and edits independent storage rows with exactly the three data columns', () => {
    render([{ name: 'Control' }]);
    const table = () => wrapper.find('table[aria-label="Data storage locations"]');
    expect(table().find('thead th').map((column) => column.text())).toEqual([
      '', 'Data storage location', 'Link to location', 'Valid from',
    ]);
    expect(table().find('tbody td').prop('colSpan')).toBe(4);
    button('Add storage location').simulate('click');
    button('Add storage location').simulate('click');
    const firstInput = input('Data storage location 1').getDOMNode();
    firstInput.focus();
    input('Data storage location 1').simulate('change', { target: { value: '/instrument' } });
    expect(input('Data storage location 1').getDOMNode()).toBe(firstInput);
    expect(document.activeElement).toBe(firstInput);
    input('Link to location 1').simulate('change', { target: { value: 'https://archive.example/instrument' } });
    input('Data storage location 2').simulate('change', { target: { value: '/backup' } });

    expect(device.data_storage_locations).toEqual([
      { location: '/instrument', link: 'https://archive.example/instrument', valid_from: null },
      { location: '/backup', link: '', valid_from: null },
    ]);
    expect(device.software).toEqual([{ name: 'Control' }]);
  });

  it('removes only the selected storage row without mutating saved rows', () => {
    const locations = Object.freeze([Object.freeze({ location: '/a' }), Object.freeze({ location: '/b' })]);
    render([], { data_storage_locations: locations });
    button('Remove storage location 1').simulate('click');

    expect(device.data_storage_locations).toEqual([{ location: '/b' }]);
    expect(locations.length).toBe(2);
    button('Remove storage location 1').simulate('click');
    expect(device.data_storage_locations).toEqual([]);
  });

  it('keeps focus and the timestamp picker on the same row through keyboard moves', () => {
    render([], { data_storage_locations: [{ location: '/a' }, { location: '/b' }] });
    button('Move storage location 1').simulate('keydown', { key: 'ArrowUp' });
    expect(store.changeDeviceDescription.called).toBe(false);
    const timestampInput = input('Storage valid from 2').getDOMNode();
    const handle = button('Move storage location 2').getDOMNode();
    handle.focus();
    button('Move storage location 2').simulate('keydown', { key: 'ArrowUp' });

    expect(device.data_storage_locations.map((row) => row.location)).toEqual(['/b', '/a']);
    expect(document.activeElement).toBe(button('Move storage location 1').getDOMNode());
    expect(datePicker('Storage valid from 1').length).toBe(1);
    expect(input('Storage valid from 1').getDOMNode()).toBe(timestampInput);
    button('Move storage location 1').simulate('keydown', { key: 'ArrowUp' });
    expect(store.changeDeviceDescription.callCount).toBe(1);
  });

  it('reorders storage rows through drag and drop independently of software', async () => {
    render([{ name: 'Control' }], { data_storage_locations: [{ location: '/a' }, { location: '/b' }] });
    button('Move storage location 1').getDOMNode()
      .dispatchEvent(new window.MouseEvent('dragstart', { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    button('Move storage location 2').closest('tr').getDOMNode()
      .dispatchEvent(new window.MouseEvent('drop', { bubbles: true, cancelable: true }));

    expect(device.data_storage_locations.map((row) => row.location)).toEqual(['/b', '/a']);
    expect(device.software).toEqual([{ name: 'Control' }]);
  });

  it('shows a disabled datetime input on a read-only blank storage row', () => {
    render([], { data_storage_locations: [{ location: '/archive', link: '', valid_from: null }] }, true);

    expect(input('Storage valid from 1').prop('disabled')).toBe(true);
    expect(input('Storage valid from 1').prop('placeholder')).toBe('dd/MM/YYYY HH:mm');
    input('Storage valid from 1').getDOMNode().click();
    expect(wrapper.find('.react-datepicker').length).toBe(0);
    expect(store.changeDeviceDescription.called).toBe(false);
  });

  it('edits the data fields without duplicating the original vendor URL input', () => {
    render();
    expect(wrapper.find('input[name="vendor_url"]').length).toBe(0);
    ['data_storage_comment', 'instrument_web_page'].forEach((field) => {
      wrapper.find(`input[name="${field}"]`).simulate('change', { target: { value: `value for ${field}` } });
      expect(device[field]).toBe(`value for ${field}`);
    });
  });
});
