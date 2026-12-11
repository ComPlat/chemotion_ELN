import React from 'react';
import { configure, mount, shallow } from 'enzyme';
import { act } from 'react-dom/test-utils';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import expect from 'expect';
import sinon from 'sinon';
import LlmProviderEditor from 'src/components/llm/LlmProviderEditor';

configure({ adapter: new Adapter() });

describe('LlmProviderEditor stored key hint', () => {
  const saved = { api_protocol: 'openai', base_url: 'https://llm.example.org/v1', default_model: 'model-a' };
  const draftWith = (patch) => ({
    id: 4, name: 'Mine', ...saved, api_key: '', api_key_masked: '****abcd', saved, ...patch,
  });
  const visibleLines = (draft) => shallow(
    <LlmProviderEditor
      draft={draft}
      profiles={[]}
      onChange={sinon.spy()}
      onCancel={sinon.spy()}
      onSave={sinon.spy()}
      onTest={sinon.spy()}
      saving={false}
      keyHelp={{ hint: 'Key' }}
    />
  ).find('.d-grid p').filterWhere((p) => p.prop('style').visibility === 'visible').map((p) => p.text());

  it('says the stored key is kept while the endpoint is unchanged', () => {
    expect(visibleLines(draftWith({ default_model: 'model-b' }))).toEqual([
      expect.stringContaining('leave blank to keep it'),
    ]);
  });

  it('warns that a new URL removes the stored key', () => {
    expect(visibleLines(draftWith({ base_url: 'https://other.example.org/v1' }))).toEqual([
      expect.stringContaining('removes the stored key'),
    ]);
  });

  it('warns that a new protocol removes the stored key', () => {
    expect(visibleLines(draftWith({ api_protocol: 'anthropic' }))).toEqual([
      expect.stringContaining('removes the stored key'),
    ]);
  });

  it('shows neither once a new key is typed', () => {
    expect(visibleLines(draftWith({ base_url: 'https://other.example.org/v1', api_key: 'sk-new' }))).toEqual([]);
  });
});

describe('LlmProviderEditor test result', () => {
  it('appears below the action buttons, so they stay where they were clicked', async () => {
    const wrapper = mount(
      <LlmProviderEditor
        draft={{
          id: null, name: 'New', api_protocol: 'anthropic', base_url: '', default_model: 'm', api_key: 'k',
          api_key_masked: '',
        }}
        profiles={[]}
        onChange={sinon.spy()}
        onCancel={sinon.spy()}
        onSave={sinon.spy()}
        onTest={sinon.stub().resolves({ message: 'Connection verified.' })}
        saving={false}
        keyHelp={{ hint: 'Key' }}
      />
    );
    wrapper.find('button').filterWhere((b) => b.text() === 'Test connection').simulate('click');
    await act(() => new Promise((resolve) => { setTimeout(resolve, 0); }));
    const html = wrapper.html();

    expect(html.indexOf('Connection verified.')).toBeGreaterThan(html.indexOf('Add provider'));
    wrapper.unmount();
  });
});
