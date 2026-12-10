import React from 'react';
import { configure, mount } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import { act } from 'react-dom/test-utils';
import expect from 'expect';
import sinon from 'sinon';
import LlmSettings, { effectiveProviderChoice } from 'src/apps/userSettings/LlmSettings';
import LlmProviderList from 'src/components/llm/LlmProviderList';
import UsersFetcher from 'src/fetchers/UsersFetcher';
import { clearModelCache, peekModels, providerModelsKey } from 'src/utilities/llmModelCache';

configure({ adapter: new Adapter() });

describe('effectiveProviderChoice', () => {
  const gates = { personal: true, institutionOk: true };
  const own = [{ id: 7, enabled: true }, { id: 9, enabled: true }];

  it('keeps a saved default that is still one of the user\'s providers', () => {
    expect(effectiveProviderChoice({ provider_type: 'custom', default_llm_provider_id: 9 }, own, gates))
      .toEqual({ type: 'custom', defaultProviderId: 9 });
  });

  it('falls back to the oldest provider when the saved default is gone', () => {
    expect(effectiveProviderChoice({ provider_type: 'custom', default_llm_provider_id: null }, own, gates))
      .toEqual({ type: 'custom', defaultProviderId: 7 });
  });

  it('skips a disabled provider', () => {
    const mixed = [{ id: 7, enabled: false }, { id: 9, enabled: true }];
    expect(effectiveProviderChoice({ provider_type: 'custom', default_llm_provider_id: 7 }, mixed, gates))
      .toEqual({ type: 'custom', defaultProviderId: 9 });
  });

  it('shows the institution mode once the user has no provider left', () => {
    expect(effectiveProviderChoice({ provider_type: 'custom', default_llm_provider_id: null }, [], gates))
      .toEqual({ type: 'global', defaultProviderId: null });
  });

  it('stays on custom without providers when the institution is closed to the user', () => {
    expect(effectiveProviderChoice({ provider_type: 'custom' }, [], { personal: true, institutionOk: false }))
      .toEqual({ type: 'custom', defaultProviderId: null });
  });

  it('leaves the institution mode when personal keys are off', () => {
    expect(effectiveProviderChoice({ provider_type: 'custom', default_llm_provider_id: 7 }, own,
      { personal: false, institutionOk: true }).type).toEqual('global');
  });
});

describe('LlmSettings after a provider edit', () => {
  const settings = {
    setting: { provider_type: 'custom', default_llm_provider_id: 7 },
    providers: [{ id: 7, name: 'Mine', api_protocol: 'openai', base_url: 'https://api.openai.com/v1', enabled: true }],
    task_mappings: [],
    institution_providers: [],
    ai_user_api_key_allowed: true,
    ai_global_provider_allowed: false,
  };
  let models;
  let wrapper;

  const settle = () => act(() => new Promise((resolve) => { setTimeout(resolve, 0); }));
  const providerList = () => wrapper.find(LlmProviderList);

  beforeEach(async () => {
    clearModelCache();
    models = ['gpt-4o', 'gpt-4o-mini'];
    sinon.stub(UsersFetcher, 'fetchLlmSettings').callsFake(() => Promise.resolve(settings));
    sinon.stub(UsersFetcher, 'fetchLlmTasks').resolves([]);
    sinon.stub(UsersFetcher, 'fetchLlmProviderProfiles').resolves([]);
    sinon.stub(UsersFetcher, 'fetchLlmProviderModels').callsFake(() => Promise.resolve(models));
    sinon.stub(UsersFetcher, 'updateLlmProvider').resolves({});
    sinon.stub(UsersFetcher, 'deleteLlmProvider').resolves({});
    wrapper = mount(<LlmSettings userId={1} />);
    await settle();
    wrapper.update();
  });

  afterEach(() => {
    wrapper.unmount();
    sinon.restore();
    clearModelCache();
  });

  it('stops offering the old endpoint models once the edited provider lists none', async () => {
    expect(peekModels(providerModelsKey(7))).toEqual(['gpt-4o', 'gpt-4o-mini']);
    models = [];

    await act(() => providerList().prop('api').update(7, { base_url: 'https://llm.example.org/v1' }));
    await act(() => providerList().prop('onChanged')());
    await settle();

    expect(peekModels(providerModelsKey(7))).toEqual(null);
  });

  it('forgets the models of a deleted provider', async () => {
    await act(() => providerList().prop('api').remove(7));

    expect(peekModels(providerModelsKey(7))).toEqual(null);
  });

  it('keeps unsaved task routing and the picked default across a provider reload', async () => {
    const second = { id: 9, name: 'Second', api_protocol: 'openai', enabled: true };
    settings.providers.push(second);
    await act(() => providerList().prop('onChanged')());
    await settle();
    wrapper.update();

    act(() => providerList().prop('onMakeDefault')(9));
    wrapper.update();
    const routing = () => wrapper.find('tbody select').first();
    routing().simulate('change', { target: { value: '7' } });
    expect(routing().prop('value')).toEqual('7');

    await act(() => providerList().prop('onChanged')());
    await settle();
    wrapper.update();
    settings.providers.pop();

    expect(routing().prop('value')).toEqual('7');
    expect(providerList().prop('defaultProviderId')).toEqual(9);
  });

  it('falls back to the server default once the picked default is deleted', async () => {
    settings.providers.push({ id: 9, name: 'Second', api_protocol: 'openai', enabled: true });
    await act(() => providerList().prop('onChanged')());
    await settle();
    wrapper.update();
    act(() => providerList().prop('onMakeDefault')(9));
    wrapper.update();

    settings.providers.pop();
    await act(() => providerList().prop('onChanged')());
    await settle();
    wrapper.update();

    expect(providerList().prop('defaultProviderId')).toEqual(7);
  });

  it('renders the provider editor outside the settings forms', () => {
    expect(providerList().exists()).toBe(true);
    expect(wrapper.find('form').find(LlmProviderList).exists()).toBe(false);
  });

  it('sends one save however often Save AI settings is clicked', () => {
    sinon.stub(UsersFetcher, 'updateLlmSettings').returns(new Promise(() => {}));
    wrapper.find('tbody select').first().simulate('change', { target: { value: '7' } });
    const submit = () => wrapper.find('form').last().simulate('submit');

    submit();
    submit();

    expect(UsersFetcher.updateLlmSettings.calledOnce).toBe(true);
    expect(wrapper.find('button[type="submit"]').prop('disabled')).toBe(true);
  });

  it('keeps the list when the edit is refused', async () => {
    UsersFetcher.updateLlmProvider.rejects(new Error('base_url is not allowed'));

    await act(() => providerList().prop('api').update(7, { base_url: 'http://10.0.0.1' }).catch(() => {}));

    expect(peekModels(providerModelsKey(7))).toEqual(['gpt-4o', 'gpt-4o-mini']);
  });
});

describe('LlmSettings once personal providers are switched off', () => {
  let wrapper;

  beforeEach(async () => {
    clearModelCache();
    sinon.stub(UsersFetcher, 'fetchLlmSettings').resolves({
      setting: { provider_type: 'custom', default_llm_provider_id: 7 },
      providers: [{ id: 7, name: 'Mine', api_protocol: 'openai', enabled: true }],
      task_mappings: [],
      institution_providers: [],
      ai_user_api_key_allowed: false,
      ai_global_provider_allowed: true,
    });
    sinon.stub(UsersFetcher, 'fetchLlmTasks').resolves([]);
    sinon.stub(UsersFetcher, 'fetchLlmProviderProfiles').resolves([]);
    sinon.stub(UsersFetcher, 'fetchLlmProviderModels').resolves([]);
    sinon.stub(UsersFetcher, 'fetchInstitutionLlmModels').resolves([]);
    wrapper = mount(<LlmSettings userId={1} />);
    await act(() => new Promise((resolve) => { setTimeout(resolve, 0); }));
    wrapper.update();
  });

  afterEach(() => {
    wrapper.unmount();
    sinon.restore();
    clearModelCache();
  });

  it('still lists a stored provider so it can be deleted, but offers nothing else', () => {
    const list = wrapper.find(LlmProviderList);
    const buttonTitles = list.find('button').map((b) => b.prop('title'));

    expect(list.prop('manageable')).toBe(false);
    expect(buttonTitles).toContain('Delete');
    expect(buttonTitles).not.toContain('Edit');
    expect(list.find('button').filterWhere((b) => /Test|Add provider/.test(b.text())).exists()).toBe(false);
    expect(list.find('input[type="radio"]').exists()).toBe(false);
  });
});

describe('LlmSettings when the settings cannot be loaded', () => {
  let wrapper;
  const settle = async () => {
    await act(() => new Promise((resolve) => { setTimeout(resolve, 0); }));
    wrapper.update();
  };

  beforeEach(async () => {
    sinon.stub(UsersFetcher, 'fetchLlmSettings').rejects(new Error('HTTP 502'));
    sinon.stub(UsersFetcher, 'fetchLlmTasks').resolves([]);
    sinon.stub(UsersFetcher, 'fetchLlmProviderProfiles').resolves([]);
    sinon.stub(UsersFetcher, 'fetchLlmProviderModels').resolves([]);
    wrapper = mount(<LlmSettings userId={1} />);
    await settle();
  });

  afterEach(() => {
    wrapper.unmount();
    sinon.restore();
    clearModelCache();
  });

  it('shows the error and a retry instead of forms with empty defaults', () => {
    expect(wrapper.text()).toContain('Failed to load AI settings: HTTP 502');
    expect(wrapper.find('form').exists()).toBe(false);
  });

  it('shows the forms once a retry succeeds', async () => {
    UsersFetcher.fetchLlmSettings.resolves({
      setting: {}, providers: [], task_mappings: [], institution_providers: [],
      ai_user_api_key_allowed: true, ai_global_provider_allowed: true,
    });
    wrapper.find('button').filterWhere((b) => b.text() === 'Retry').simulate('click');
    await settle();

    expect(wrapper.find('form').exists()).toBe(true);
  });
});
