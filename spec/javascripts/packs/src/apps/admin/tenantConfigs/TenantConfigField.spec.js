import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import Enzyme, { mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import TenantConfigField, {
  initialDraft, parseDraft, valueKind
} from 'src/apps/admin/tenantConfigs/TenantConfigField';

Enzyme.configure({ adapter: new Adapter() });

const entryWith = (overrides = {}) => ({
  key: 'url',
  value: 'http://converter:4000',
  description: '',
  read_only: false,
  secret: false,
  secret_clearable: false,
  type: 'String',
  ...overrides,
});

// The whole mocha run shares one jsdom — every mount has to be torn down.
const mounted = [];

const render = (entry, props = {}) => {
  const draft = initialDraft(valueKind(entry), entry.value);
  const wrapper = mount(<TenantConfigField entry={entry} draft={draft} {...props} />);
  mounted.push(wrapper);
  return wrapper;
};

const secretState = (wrapper) => wrapper.find('.tenant-config-field__secret-state').hostNodes();

describe('TenantConfigField', () => {
  afterEach(() => {
    while (mounted.length > 0) mounted.pop().unmount();
  });

  describe('editable state', () => {
    it('renders the draft and no buttons of its own (the section form saves)', () => {
      const wrapper = render(entryWith());

      expect(wrapper.find('input').prop('value')).toEqual('http://converter:4000');
      expect(wrapper.find('button')).toHaveLength(0);
    });

    it('reports a change with the key and the typed value', () => {
      const onChange = sinon.spy();
      const wrapper = render(entryWith(), { onChange });

      wrapper.find('input').simulate('change', { target: { value: 'http://other:4000' } });

      expect(onChange.calledWith('url', 'http://other:4000')).toBe(true);
    });

    it('shows the description', () => {
      const wrapper = render(entryWith({ description: 'Converter service URL' }));

      expect(wrapper.text()).toContain('Converter service URL');
    });

    it('marks the field invalid and shows the message it is given', () => {
      const wrapper = render(entryWith({ key: 'services', value: { a: 1 }, type: 'JSON' }), { error: 'invalid JSON' });

      expect(wrapper.find('textarea').hasClass('is-invalid')).toBe(true);
      expect(wrapper.text()).toContain('invalid JSON');
    });

    it('locks the field while the form is saving', () => {
      const wrapper = render(entryWith(), { disabled: true });

      expect(wrapper.find('input').prop('disabled')).toBe(true);
    });
  });

  describe('declared types (type in config/app_config.yml)', () => {
    it('renders a checkbox for a Boolean and reports the checked state', () => {
      const onChange = sinon.spy();
      const wrapper = render(entryWith({ key: 'disabled', value: false, type: 'Boolean' }), { onChange });

      expect(wrapper.find('input[type="checkbox"]')).toHaveLength(1);
      wrapper.find('input').simulate('change', { target: { checked: true } });
      expect(onChange.calledWith('disabled', true)).toBe(true);
    });

    it('renders an unset Boolean as an unchecked checkbox', () => {
      const wrapper = render(entryWith({ key: 'new_account_inactive', value: null, type: 'Boolean' }));

      expect(wrapper.find('input[type="checkbox"]').prop('checked')).toBe(false);
    });

    it('renders a whole-number field for an Integer, empty when unset', () => {
      const wrapper = render(entryWith({ key: 'allow_unconfirmed', value: null, type: 'Integer' }));

      const input = wrapper.find('input');
      expect(input.prop('type')).toEqual('number');
      expect(input.prop('step')).toEqual(1);
      expect(input.prop('value')).toEqual('');
    });

    it('renders JSON and Array values as a JSON textarea, empty when unset', () => {
      const json = render(entryWith({ key: 'services', value: { a: 1 }, type: 'JSON' }));
      const array = render(entryWith({ key: 'allowed_uids', value: null, type: 'Array' }));

      expect(json.find('textarea').prop('value')).toEqual(JSON.stringify({ a: 1 }, null, 2));
      expect(array.find('textarea').prop('value')).toEqual('');
    });

    it('renders String and Regexp as a text field', () => {
      expect(render(entryWith({ type: 'String' })).find('input').prop('type')).toEqual('text');
      expect(render(entryWith({ value: '.*', type: 'Regexp' })).find('input').prop('type')).toEqual('text');
    });
  });

  describe('read-only state (not tenant-settable or set by the operator)', () => {
    it('disables the control and shows the lock with the operator hint and the description', () => {
      const wrapper = render(entryWith({ read_only: true, description: 'Converter service URL' }));

      expect(wrapper.find('input').prop('disabled')).toBe(true);
      expect(wrapper.find('i.fa-lock')).toHaveLength(1);
      expect(wrapper.text()).toContain('Managed by the operator');
      expect(wrapper.text()).toContain('Converter service URL');
    });
  });

  describe('secret state (write-only: set / not set, never the value)', () => {
    const secretEntry = (overrides = {}) => entryWith({
      key: 'secret_key', value: '********', secret: true, secret_clearable: true, ...overrides,
    });
    const clearButton = (wrapper) => wrapper.find('button').filterWhere((button) => button.text() === 'Clear');

    it('renders an empty password field and says the secret is set', () => {
      const wrapper = render(secretEntry());

      const input = wrapper.find('input');
      expect(input.prop('type')).toEqual('password');
      expect(input.prop('value')).toEqual('');
      expect(secretState(wrapper).text()).toContain('Set');
    });

    it('says "Not set" and offers no Clear when the server reports no value', () => {
      const wrapper = render(secretEntry({ value: null, secret_clearable: false }));

      expect(secretState(wrapper).text()).toContain('Not set');
      expect(clearButton(wrapper)).toHaveLength(0);
    });

    it('marks a tenant value for clearing via Clear', () => {
      const onChange = sinon.spy();
      const wrapper = render(secretEntry(), { onChange });

      clearButton(wrapper).simulate('click');

      expect(onChange.calledWith('secret_key', null)).toBe(true);
    });

    it('shows the pending removal and offers Undo while the draft is null', () => {
      const onChange = sinon.spy();
      const wrapper = mount(<TenantConfigField entry={secretEntry()} draft={null} onChange={onChange} />);
      mounted.push(wrapper);

      expect(secretState(wrapper).text()).toContain('removed');
      expect(wrapper.find('input').prop('disabled')).toBe(true);
      wrapper.find('button').filterWhere((button) => button.text() === 'Undo').simulate('click');
      expect(onChange.calledWith('secret_key', '')).toBe(true);
    });

    it('offers no Clear for a secret that is set but not a tenant value (ENV or default)', () => {
      const wrapper = render(secretEntry({ secret_clearable: false }));

      expect(secretState(wrapper).text()).toContain('Set');
      expect(clearButton(wrapper)).toHaveLength(0);
    });

    it('shows neither the state line nor Clear for a read-only secret', () => {
      const wrapper = render(secretEntry({ read_only: true }));

      expect(secretState(wrapper)).toHaveLength(0);
      expect(clearButton(wrapper)).toHaveLength(0);
      expect(wrapper.text()).toContain('Managed by the operator');
    });
  });

  describe('label', () => {
    it('labels the field with its key, linked to the editor', () => {
      const wrapper = render(entryWith());

      const label = wrapper.find('label');
      expect(label.text()).toContain('url');
      expect(label.prop('htmlFor')).toEqual(wrapper.find('input').prop('id'));
    });

    it('puts the label next to a checkbox, not above it', () => {
      const wrapper = render(entryWith({ key: 'disabled', value: true, type: 'Boolean' }));

      expect(wrapper.find('.form-check label').text()).toContain('disabled');
      expect(wrapper.find('label')).toHaveLength(1);
    });
  });

  describe('valueKind', () => {
    it('maps the declared type, secrets always to the password editor', () => {
      expect(valueKind(entryWith({ type: 'Boolean' }))).toEqual('boolean');
      expect(valueKind(entryWith({ type: 'Integer' }))).toEqual('integer');
      expect(valueKind(entryWith({ type: 'Array' }))).toEqual('json');
      expect(valueKind(entryWith({ type: 'JSON' }))).toEqual('json');
      expect(valueKind(entryWith({ type: 'Regexp' }))).toEqual('text');
      expect(valueKind(entryWith({ type: 'String' }))).toEqual('text');
      expect(valueKind(entryWith({ type: 'String', secret: true }))).toEqual('secret');
    });
  });

  describe('parseDraft', () => {
    it('submits an integer draft as a number', () => {
      expect(parseDraft('integer', '2525')).toEqual({ value: 2525 });
    });

    it('refuses a fraction and garbage for an integer', () => {
      expect(parseDraft('integer', '2.5').error).toBeTruthy();
      expect(parseDraft('integer', 'abc').error).toBeTruthy();
    });

    it('submits an empty integer / JSON / text field as null (removes the tenant value)', () => {
      expect(parseDraft('integer', '')).toEqual({ value: null });
      expect(parseDraft('json', '  ')).toEqual({ value: null });
      expect(parseDraft('text', '')).toEqual({ value: null });
    });

    it('passes a secret through, null when marked for clearing', () => {
      expect(parseDraft('secret', null)).toEqual({ value: null });
      expect(parseDraft('secret', 'typed')).toEqual({ value: 'typed' });
    });

    it('refuses an unparsable JSON draft', () => {
      expect(parseDraft('json', '{ not json').error).toContain('invalid JSON');
      expect(parseDraft('json', '{"a": 2}')).toEqual({ value: { a: 2 } });
    });
  });
});
