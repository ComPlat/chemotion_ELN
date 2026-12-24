import expect from 'expect';
import sinon from 'sinon';
import { describe, it, beforeEach, afterEach } from 'mocha';
// Load RootStore first: entering the store/model graph elsewhere hits the Sample <-> Component import cycle.
import 'src/stores/mobx/RootStore';
import { createEditors, initEditor } from 'src/components/structureEditor/EditorsInstances';
import UIStore from 'src/stores/alt/stores/UIStore';
import UIFetcher from 'src/fetchers/UIFetcher';
import UserStore from 'src/stores/alt/stores/UserStore';

const availableEditors = {
  ketcher: { label: 'Ketcher' },
  chemdraw: { label: 'ChemDraw' },
};

const matrice = (editor) => ({ name: `${editor}Editor`, configs: { editor } });

describe('createEditors', () => {
  beforeEach(() => {
    sinon.stub(UIStore, 'getState').returns({ structureEditors: { editors: availableEditors } });
  });

  afterEach(() => {
    sinon.restore();
  });

  it('offers Ketcher when no licensed editor is enabled', async () => {
    const editors = await createEditors({ matriceConfigs: [] });
    expect(Object.keys(editors)).toEqual(['ketcher']);
    expect(editors.ketcher.label).toEqual('Ketcher');
  });

  it('offers Ketcher first, followed by the enabled licensed editors', async () => {
    const editors = await createEditors({ matriceConfigs: [matrice('chemdraw')] });
    expect(Object.keys(editors)).toEqual(['ketcher', 'chemdraw']);
  });

  it('still offers Ketcher when an enabled licensed editor cannot be initialized', async () => {
    // marvinjs is enabled but not configured: getEditorById falls back to UIFetcher and gets nothing.
    sinon.stub(UIFetcher, 'initialize').resolves({ structureEditors: { editors: availableEditors } });
    sinon.stub(console, 'error');
    const editors = await createEditors({ matriceConfigs: [matrice('marvinjs'), matrice('chemdraw')] });
    expect(Object.keys(editors)).toEqual(['ketcher', 'chemdraw']);
  });

  it('does not duplicate Ketcher when a matrice still configures it', async () => {
    const editors = await createEditors({ matriceConfigs: [matrice('ketcher'), matrice('chemdraw')] });
    expect(Object.keys(editors)).toEqual(['ketcher', 'chemdraw']);
  });
});

describe('initEditor', () => {
  const withDefault = (editor) => sinon.stub(UserStore, 'getState')
    .returns({ profile: { data: { default_structure_editor: editor } } });

  beforeEach(() => {
    sinon.stub(UIStore, 'getState').returns({ structureEditors: { editors: availableEditors } });
    sinon.stub(UIFetcher, 'initialize').resolves({ structureEditors: { editors: availableEditors } });
  });

  afterEach(() => {
    sinon.restore();
  });

  it('opens the default editor of the user', async () => {
    withDefault('chemdraw');
    const editor = await initEditor();
    expect(editor.id).toEqual('chemdraw');
  });

  it('opens Ketcher when the default editor of the user is not installed', async () => {
    withDefault('surfaceChemistry');
    const editor = await initEditor();
    expect(editor.id).toEqual('ketcher');
  });
});
