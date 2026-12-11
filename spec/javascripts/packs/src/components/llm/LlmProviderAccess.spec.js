import React from 'react';
import { configure, mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { act } from 'react-dom/test-utils';
import expect from 'expect';
import sinon from 'sinon';
import LlmProviderAccess from 'src/components/llm/LlmProviderAccess';
import AdminFetcher from 'src/fetchers/AdminFetcher';

configure({ adapter: new Adapter() });

describe('LlmProviderAccess model list', () => {
  // One provider opens straight away; its whole-provider rule renders the model select.
  const provider = {
    id: 3,
    name: 'KIT',
    api_protocol: 'openai',
    base_url: 'https://api.openai.com/v1',
    api_key_masked: 'sk-...abcd',
    restrict_models: false,
    grants: [{
      model: null, enabled: true, include_users: [], exclude_users: [],
    }],
  };
  let fetchModels;
  let wrapper;

  const settle = async () => {
    await act(() => new Promise((resolve) => { setTimeout(resolve, 0); }));
    wrapper.update();
  };
  const listedModels = () => wrapper.find('option').map((o) => o.prop('value')).filter((v) => v !== '*');
  const reloadButton = () => wrapper.find('button').filterWhere((b) => b.text().includes('Reload models'));

  beforeEach(async () => {
    fetchModels = sinon.stub(AdminFetcher, 'fetchInstitutionLlmModels').resolves(['gpt-4o']);
    wrapper = mount(<LlmProviderAccess providers={[provider]} onChanged={sinon.spy()} />);
    await settle();
  });

  afterEach(() => {
    wrapper.unmount();
    sinon.restore();
  });

  it('lists the models the provider offers', () => {
    expect(listedModels()).toEqual(['gpt-4o']);
  });

  [
    ['base_url', 'https://llm.example.org/v1'],
    ['api_protocol', 'anthropic'],
    ['api_key_masked', 'sk-...wxyz'],
  ].forEach(([field, value]) => {
    it(`reads the list again once the ${field} changes`, async () => {
      fetchModels.resolves(['llama-3']);

      wrapper.setProps({ providers: [{ ...provider, [field]: value }] });
      await settle();

      expect(fetchModels.callCount).toEqual(2);
      expect(listedModels()).toEqual(['llama-3']);
    });
  });

  it('offers no reload while the provider lists models', () => {
    expect(reloadButton().exists()).toBe(false);
  });

  it('lets the admin ask an empty provider again, past the server cache', async () => {
    fetchModels.resolves([]);
    wrapper.setProps({ providers: [{ ...provider, base_url: 'https://down.example.org/v1' }] });
    await settle();
    expect(listedModels()).toEqual([]);

    fetchModels.resolves(['gpt-4o']);
    reloadButton().simulate('click');
    await settle();

    expect(fetchModels.lastCall.args).toEqual([3, { refresh: true }]);
    expect(listedModels()).toEqual(['gpt-4o']);
    expect(reloadButton().exists()).toBe(false);
  });
});

describe('LlmProviderAccess rule targets and saving', () => {
  const provider = {
    id: 3,
    name: 'KIT',
    api_protocol: 'openai',
    base_url: 'https://api.openai.com/v1',
    api_key_masked: 'sk-...abcd',
    restrict_models: false,
    grants: [{
      model: null, enabled: true, include_users: [], exclude_users: [],
    }],
  };
  let wrapper;

  const settle = async () => {
    await act(() => new Promise((resolve) => { setTimeout(resolve, 0); }));
    wrapper.update();
  };
  const button = (text) => wrapper.find('button').filterWhere((b) => b.text().includes(text));
  const targetsOf = (index) => wrapper.find('select').at(index).find('option').map((o) => o.prop('value'));

  beforeEach(async () => {
    sinon.stub(AdminFetcher, 'fetchInstitutionLlmModels').resolves(['gpt-4o', 'gpt-4o-mini']);
    sinon.stub(AdminFetcher, 'updateInstitutionLlmProvider').resolves({});
    sinon.stub(AdminFetcher, 'updateInstitutionLlmGrants').resolves({});
    wrapper = mount(<LlmProviderAccess providers={[provider]} onChanged={sinon.spy()} />);
    await settle();
  });

  afterEach(() => {
    wrapper.unmount();
    sinon.restore();
  });

  it('offers no rule a target another rule already holds', () => {
    button('Add rule').simulate('click');

    expect(targetsOf(0)).toEqual(['*', 'gpt-4o-mini']);
    expect(targetsOf(1)).toEqual(['gpt-4o', 'gpt-4o-mini']);
  });

  it('keeps the saved message when the reloaded provider has the new rule', async () => {
    button('Add rule').simulate('click');
    button('Save access rules').simulate('click');
    await settle();
    expect(wrapper.text()).toContain('Access rules saved.');

    const grants = [...provider.grants, {
      model: 'gpt-4o', enabled: true, include_users: [], exclude_users: [],
    }];
    wrapper.setProps({ providers: [{ ...provider, grants }] });
    await settle();

    expect(wrapper.text()).toContain('Access rules saved.');
    expect(AdminFetcher.fetchInstitutionLlmModels.callCount).toEqual(1);
  });
});

describe('LlmProviderAccess with two providers', () => {
  const rule = {
    model: null, enabled: true, include_users: [], exclude_users: [],
  };
  const providers = [3, 5].map((id) => ({
    id, name: `P${id}`, restrict_models: false, grants: [rule],
  }));
  let wrapper;

  beforeEach(() => {
    sinon.stub(AdminFetcher, 'fetchInstitutionLlmModels').resolves([]);
    wrapper = mount(<LlmProviderAccess providers={providers} onChanged={sinon.spy()} />);
  });

  afterEach(() => {
    wrapper.unmount();
    sinon.restore();
  });

  it('gives each card its own radio ids and group', () => {
    const radios = wrapper.find('input[type="radio"]');
    const ids = radios.map((r) => r.prop('id'));
    const groups = radios.map((r) => r.prop('name'));

    expect(new Set(ids).size).toEqual(4);
    expect(new Set(groups).size).toEqual(2);
  });
});
