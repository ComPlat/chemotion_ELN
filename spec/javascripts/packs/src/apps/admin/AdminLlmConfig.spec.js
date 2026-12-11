import React from 'react';
import { configure, mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { act } from 'react-dom/test-utils';
import expect from 'expect';
import sinon from 'sinon';
import AdminLlmConfig from 'src/apps/admin/AdminLlmConfig';
import AdminFetcher from 'src/fetchers/AdminFetcher';

configure({ adapter: new Adapter() });

describe('AdminLlmConfig when a resource cannot be loaded', () => {
  let wrapper;
  const settle = async () => {
    await act(() => new Promise((resolve) => { setTimeout(resolve, 0); }));
    wrapper.update();
  };

  beforeEach(() => {
    sinon.stub(AdminFetcher, 'fetchLlmProviderProfiles').resolves([]);
    sinon.stub(AdminFetcher, 'fetchInstitutionLlmProviders').resolves([]);
  });

  afterEach(() => {
    wrapper.unmount();
    sinon.restore();
  });

  it('shows the error and a retry instead of empty gate forms', async () => {
    sinon.stub(AdminFetcher, 'fetchLlmConfig').rejects(new Error('HTTP 500'));
    wrapper = mount(<AdminLlmConfig />);
    await settle();

    expect(wrapper.text()).toContain('Failed to load the AI configuration: HTTP 500');
    expect(wrapper.find('input[type="checkbox"]').exists()).toBe(false);
  });

  it('does not report an empty provider list when the list failed', async () => {
    sinon.stub(AdminFetcher, 'fetchLlmConfig').resolves({});
    AdminFetcher.fetchInstitutionLlmProviders.rejects(new Error('HTTP 503'));
    wrapper = mount(<AdminLlmConfig />);
    await settle();

    expect(wrapper.text()).toContain('HTTP 503');
    expect(wrapper.text()).not.toContain('No institution provider yet');
  });

  it('renders the page once a retry succeeds', async () => {
    sinon.stub(AdminFetcher, 'fetchLlmConfig').rejects(new Error('HTTP 500'));
    wrapper = mount(<AdminLlmConfig />);
    await settle();

    AdminFetcher.fetchLlmConfig.resolves({});
    wrapper.find('button').filterWhere((b) => b.text() === 'Retry').simulate('click');
    await settle();

    expect(wrapper.text()).toContain('No institution provider yet');
  });
});
