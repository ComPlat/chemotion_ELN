import React from 'react';
import { configure, mount, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import expect from 'expect';
import sinon from 'sinon';
import LlmProviderList from 'src/components/llm/LlmProviderList';
import LlmProviderEditor from 'src/components/llm/LlmProviderEditor';

configure({ adapter: new Adapter() });

describe('LlmProviderList testing an edited provider', () => {
  const provider = {
    id: 4,
    name: 'Mine',
    api_protocol: 'openai',
    base_url: 'https://llm.example.org/v1',
    default_model: 'model-a',
    api_key_masked: '****abcd',
  };
  let api;
  let wrapper;

  const openEditor = () => {
    wrapper.find('LlmProviderRow').prop('onEdit')(provider);
    return wrapper.find(LlmProviderEditor);
  };
  const testAs = (patch) => {
    const editor = openEditor();
    return editor.prop('onTest')({ ...editor.prop('draft'), ...patch });
  };

  beforeEach(() => {
    api = {
      create: sinon.stub().resolves({}),
      update: sinon.stub().resolves({}),
      remove: sinon.stub().resolves({}),
      verify: sinon.stub().resolves({ message: 'ok' }),
      testDraft: sinon.stub().resolves({ message: 'ok' }),
    };
    wrapper = shallow(
      <LlmProviderList
        providers={[provider]}
        profiles={[]}
        api={api}
        title="My providers"
        addLabel="Add"
        emptyText="None"
        deleteHint="Gone for good"
        keyHelp={{ hint: 'Key' }}
        onChanged={sinon.spy()}
      />
    );
  });

  it('tests the stored record while the form still matches it', async () => {
    await testAs({ name: 'Renamed' });

    expect(api.verify.calledOnceWith(4)).toBe(true);
    expect(api.testDraft.called).toBe(false);
  });

  ['default_model', 'base_url'].forEach((field) => {
    it(`asks for the key again instead of reporting a changed ${field} verified`, async () => {
      await expect(testAs({ [field]: 'changed' })).rejects.toThrow('Enter the API key again');

      expect(api.verify.called).toBe(false);
      expect(api.testDraft.called).toBe(false);
    });
  });

  it('tests the typed values once a key is entered', async () => {
    await testAs({ default_model: 'model-b', api_key: 'sk-new' });

    expect(api.testDraft.calledOnce).toBe(true);
    expect(api.verify.called).toBe(false);
  });
});

describe('LlmProviderList deleting a provider', () => {
  it('sends one delete however often the confirm button is clicked', async () => {
    const api = {
      create: sinon.stub(),
      update: sinon.stub(),
      remove: sinon.stub().returns(new Promise(() => {})),
      verify: sinon.stub(),
      testDraft: sinon.stub(),
    };
    const wrapper = mount(
      <LlmProviderList
        providers={[{ id: 4, name: 'Mine', api_protocol: 'openai', default_model: 'm' }]}
        profiles={[]}
        api={api}
        title="My providers"
        addLabel="Add"
        emptyText="None"
        deleteHint="Gone for good"
        keyHelp={{ hint: 'Key' }}
        onChanged={sinon.spy()}
      />
    );
    wrapper.find('button[title="Delete"]').simulate('click');
    const confirmButton = () => wrapper.find('button').filterWhere((b) => b.text() === 'Delete provider');

    confirmButton().simulate('click');
    confirmButton().simulate('click');

    expect(api.remove.calledOnce).toBe(true);
    expect(confirmButton().prop('disabled')).toBe(true);
    wrapper.unmount();
  });
});
