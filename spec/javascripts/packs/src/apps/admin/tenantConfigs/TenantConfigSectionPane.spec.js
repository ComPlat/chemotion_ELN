import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import Enzyme, { mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import TenantConfigSectionPane, { groupEntries } from 'src/apps/admin/tenantConfigs/TenantConfigSectionPane';

Enzyme.configure({ adapter: new Adapter() });

const entry = (key, overrides = {}) => ({
  key,
  value: null,
  description: '',
  read_only: false,
  secret: false,
  secret_clearable: false,
  type: 'String',
  ...overrides,
});

const deviseEntries = () => [
  entry('devise.sign_up_enabled', { value: true, type: 'Boolean' }),
  entry('devise.allow_unconfirmed', { type: 'Integer' }),
  entry('devise.sender', { value: 'eln@example.org', read_only: true }),
];

const mounted = [];

const render = (props = {}) => {
  const wrapper = mount(<TenantConfigSectionPane sectionName="devise" entries={deviseEntries()} {...props} />);
  mounted.push(wrapper);
  return wrapper;
};

const flushPromises = () => new Promise((resolve) => { setTimeout(resolve, 0); });

// fields are labelled with the key's last segment, '_' shown as ' '
const row = (wrapper, label) => wrapper.find('.tenant-config-field').hostNodes()
  .filterWhere((field) => field.find('.tenant-config-field__key').text() === label);
const button = (wrapper, text) => wrapper.find('button').filterWhere((b) => b.text() === text);
const saveButton = (wrapper) => wrapper.find('button').filterWhere((b) => /^Sav/.test(b.text()));
const save = async (wrapper) => {
  saveButton(wrapper).simulate('click');
  await flushPromises();
  wrapper.update();
};

describe('TenantConfigSectionPane', () => {
  afterEach(() => {
    while (mounted.length > 0) mounted.pop().unmount();
  });

  it('renders the section as one form, two fields per row, with a single Save', () => {
    const wrapper = render();

    expect(wrapper.find('h4').text()).toEqual('devise');
    expect(wrapper.find('form')).toHaveLength(1);
    expect(wrapper.find('.tenant-config-field').hostNodes()).toHaveLength(3);
    expect(wrapper.find('.col-md-6').hostNodes()).toHaveLength(3);
    expect(wrapper.find('button').map((b) => b.text())).toEqual(['Reset', 'Save']);
    expect(saveButton(wrapper).prop('disabled')).toBe(true);
  });

  it('shows the section name with spaces instead of underscores', () => {
    const wrapper = mount(<TenantConfigSectionPane sectionName="compute_config" entries={[entry('compute_config.server')]} />);
    mounted.push(wrapper);

    expect(wrapper.find('h4').text()).toEqual('compute config');
  });

  it('saves every changed field in one call, typed, and leaves read-only fields out', async () => {
    const onSave = sinon.stub().resolves({ saved: true, errors: {} });
    const wrapper = render({ onSave });

    row(wrapper, 'sign up enabled').find('input').simulate('change', { target: { checked: false } });
    row(wrapper, 'allow unconfirmed').find('input').simulate('change', { target: { value: '3' } });
    wrapper.update();
    expect(saveButton(wrapper).prop('disabled')).toBe(false);

    await save(wrapper);

    expect(onSave.calledOnce).toBe(true);
    expect(onSave.firstCall.args[0]).toEqual({ 'devise.sign_up_enabled': false, 'devise.allow_unconfirmed': 3 });
  });

  it('does not save on Enter (form submit), only through the Save button', async () => {
    const onSave = sinon.stub().resolves({ saved: true, errors: {} });
    const wrapper = render({ onSave });

    row(wrapper, 'allow unconfirmed').find('input').simulate('change', { target: { value: '3' } });
    wrapper.find('form').simulate('submit');
    await flushPromises();

    expect(onSave.called).toBe(false);
  });

  it('submits an emptied text field as null (removes the tenant value)', async () => {
    const onSave = sinon.stub().resolves({ saved: true, errors: {} });
    const wrapper = mount(
      <TenantConfigSectionPane sectionName="editors" entries={[entry('editors.info.name', { value: 'ELN' })]} onSave={onSave} />
    );
    mounted.push(wrapper);

    wrapper.find('input').simulate('change', { target: { value: '' } });
    wrapper.update();
    await save(wrapper);

    expect(onSave.firstCall.args[0]).toEqual({ 'editors.info.name': null });
  });

  it('blocks the save on a field that does not parse and marks it', async () => {
    const onSave = sinon.stub().resolves({ saved: true, errors: {} });
    const wrapper = render({ onSave });

    row(wrapper, 'allow unconfirmed').find('input').simulate('change', { target: { value: '2.5' } });
    wrapper.update();
    await save(wrapper);

    expect(onSave.called).toBe(false);
    expect(row(wrapper, 'allow unconfirmed').find('input').hasClass('is-invalid')).toBe(true);
  });

  it('marks the fields the server rejected and keeps the drafts', async () => {
    const onSave = sinon.stub().resolves({ saved: false, errors: { 'devise.allow_unconfirmed': 'must be a Integer' } });
    const wrapper = render({ onSave });

    row(wrapper, 'allow unconfirmed').find('input').simulate('change', { target: { value: '4' } });
    wrapper.update();
    await save(wrapper);

    const field = row(wrapper, 'allow unconfirmed');
    expect(field.find('input').hasClass('is-invalid')).toBe(true);
    expect(field.text()).toContain('must be a Integer');
    expect(field.find('input').prop('value')).toEqual('4');
  });

  it('enables Save on a change, and Reset restores every field at once', () => {
    const wrapper = render();

    row(wrapper, 'allow unconfirmed').find('input').simulate('change', { target: { value: '5' } });
    wrapper.update();
    expect(saveButton(wrapper).prop('disabled')).toBe(false);

    button(wrapper, 'Reset').simulate('click');
    wrapper.update();

    expect(row(wrapper, 'allow unconfirmed').find('input').prop('value')).toEqual('');
    expect(saveButton(wrapper).prop('disabled')).toBe(true);
  });

  it('locks fields and buttons while the save runs', async () => {
    let finish;
    const onSave = sinon.stub().returns(new Promise((resolve) => { finish = resolve; }));
    const wrapper = render({ onSave });

    row(wrapper, 'allow unconfirmed').find('input').simulate('change', { target: { value: '6' } });
    wrapper.update();
    saveButton(wrapper).simulate('click');
    wrapper.update();

    expect(row(wrapper, 'allow unconfirmed').find('input').prop('disabled')).toBe(true);
    expect(saveButton(wrapper).text()).toEqual('Saving…');
    expect(saveButton(wrapper).prop('disabled')).toBe(true);

    finish({ saved: true, errors: {} });
    await flushPromises();
    wrapper.update();
    expect(saveButton(wrapper).text()).toEqual('Save');
  });

  describe('secrets', () => {
    const secretEntries = [entry('converter.secret_key', {
      value: '********', secret: true, secret_clearable: true,
    })];
    const renderSecret = (props) => {
      const wrapper = mount(<TenantConfigSectionPane sectionName="converter" entries={secretEntries} {...props} />);
      mounted.push(wrapper);
      return wrapper;
    };

    it('passes a typed secret only to onSave and empties the field again after the save', async () => {
      const onSave = sinon.stub().resolves({ saved: true, errors: {} });
      const wrapper = renderSecret({ onSave });

      expect(wrapper.find('input').prop('value')).toEqual('');
      wrapper.find('input').simulate('change', { target: { value: 'new-secret-value' } });
      wrapper.update();

      await save(wrapper);

      expect(onSave.firstCall.args[0]).toEqual({ 'converter.secret_key': 'new-secret-value' });
      expect(wrapper.find('input').prop('value')).toEqual('');
    });

    it('submits null for a secret marked with Clear, and nothing for an untouched one', async () => {
      const onSave = sinon.stub().resolves({ saved: true, errors: {} });
      const wrapper = renderSecret({ onSave });
      expect(saveButton(wrapper).prop('disabled')).toBe(true);

      button(wrapper, 'Clear').simulate('click');
      wrapper.update();
      expect(saveButton(wrapper).prop('disabled')).toBe(false);
      await save(wrapper);

      expect(onSave.firstCall.args[0]).toEqual({ 'converter.secret_key': null });
    });
  });

  describe('grouping nested keys', () => {
    it('drops the section segment, groups by parent path and shows "_" as " "', () => {
      const groups = groupEntries(['profile_default.layout.sample', 'profile_default.layout_detail_generic.properties',
        'profile_default.layout_detail_generic.analyses'].map((key) => entry(key)));

      expect(groups.map((group) => group.heading)).toEqual(['layout', 'layout detail generic']);
      expect(groups[1].items.map((item) => item.label)).toEqual(['properties', 'analyses']);
      expect(groups[1].items[0].entry.key).toEqual('profile_default.layout_detail_generic.properties');
    });

    it('puts keys without a parent first, without a headline', () => {
      const groups = groupEntries(['editors.docserver.uri', 'editors.enable', 'editors.info.title']
        .map((key) => entry(key)));

      expect(groups.map((group) => group.heading)).toEqual(['', 'docserver', 'info']);
      expect(groups[0].items[0].label).toEqual('enable');
    });

    it('labels a key without any dot with the whole key', () => {
      const groups = groupEntries([entry('otp_secret_key')]);

      expect(groups).toEqual([{ heading: '', items: [{ entry: entry('otp_secret_key'), label: 'otp secret key' }] }]);
    });

    it('renders the headlines and labels the fields with the last segment, saving under the full key', async () => {
      const onSave = sinon.stub().resolves({ saved: true, errors: {} });
      const wrapper = mount(
        <TenantConfigSectionPane
          sectionName="profile_default"
          entries={['profile_default.layout.sample', 'profile_default.layout_detail_generic.properties']
            .map((key) => entry(key, { value: 1, type: 'Integer' }))}
          onSave={onSave}
        />
      );
      mounted.push(wrapper);

      expect(wrapper.find('h5').map((heading) => heading.text())).toEqual(['layout', 'layout detail generic']);
      expect(row(wrapper, 'properties')).toHaveLength(1);

      row(wrapper, 'properties').find('input').simulate('change', { target: { value: '7' } });
      wrapper.update();
      await save(wrapper);

      expect(onSave.firstCall.args[0]).toEqual({ 'profile_default.layout_detail_generic.properties': 7 });
    });
  });
});
