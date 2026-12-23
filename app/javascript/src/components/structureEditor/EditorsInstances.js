import StructureEditor from 'src/models/StructureEditor';
import EditorAttrs from 'src/components/structureEditor/StructureEditorSet';
import UserStore from 'src/stores/alt/stores/UserStore';
import UIStore from 'src/stores/alt/stores/UIStore';
import loadScripts from 'src/components/structureEditor/loadScripts';
import { rootStore } from 'src/stores/mobx/RootStore';
import UIFetcher from 'src/fetchers/UIFetcher';

const DEFAULT_EDITOR_ID = 'ketcher';

export const notifyError = (message) => {
  rootStore.notificationsStore.add({
    title: 'Structure Editor error',
    message,
    level: 'error',
    position: 'tc',
    autoDismiss: 10,
  });
};

const loadEditor = (editor, scripts) => {
  if (scripts?.length > 0) {
    loadScripts({
      es: scripts,
      id: editor,
      cbError: () => notifyError(
        `The ${editor} failed to initialize! Please contact your system administrator!`
      ),
      cbLoaded: () => {},
    });
  }
};

/**
 * Asynchronously retrieves the properties of a specific editor from the UI actions.
 *
 * @async
 * @function getEditorPropertiesFromUI
 * @param {string} editorId - The unique identifier of the editor to retrieve properties for.
 * @returns {Promise<Object|null>} Resolves to the editor properties object if found, otherwise null.
 */
const getEditorPropertiesFromUI = async (editorId) => {
  const data = await UIFetcher.initialize();
  const editors = data?.structureEditors?.editors;
  if (editors?.[editorId]) {
    return editors[editorId];
  }
  if (editorId === 'ketcher' && editors?.ketcher2) {
    return editors.ketcher2;
  }
  return null;
};

const resolveEditorAvailability = (editorId, availableEditors = {}) => {
  if (availableEditors?.[editorId]) {
    return availableEditors[editorId];
  }
  if (editorId === 'ketcher' && availableEditors?.ketcher2) {
    return availableEditors.ketcher2;
  }
  return null;
};

/**
 * Retrieves and initializes a structure editor instance by its ID.
 *
 * @async
 * @param {string} editorId - The unique identifier or alias for the editor. Defaults to 'ketcher' if not provided.
 * @param {Object} [configs={}] - Optional configuration object to override default editor settings.
 * @param {Object|null} [availableEditors=null] - Optional object containing available editors and their properties.
 * @returns {Promise<StructureEditor|null>} A promise that resolves to a StructureEditor instance if found, or null otherwise.
 */
export async function getEditorById(editorId, configs = {}, availableEditors = null) {
  const editorAlias = editorId ?? 'ketcher';

  if (editorAlias) {
    let configAlias = configs;
    let available = resolveEditorAvailability(editorAlias, availableEditors)
      || resolveEditorAvailability(editorAlias, UIStore.getState().structureEditors?.editors);
    if (!available) {
      available = await getEditorPropertiesFromUI(editorAlias);
      configAlias = { editor: editorAlias };
    }
    if (!available) throw new Error(`The ${editorAlias} editor is not installed`);
    loadEditor(editorAlias, available.extJs);
    const editorConfigs = {
      ...EditorAttrs[editorAlias],
      ...available,
      ...configAlias,
      id: editorAlias,
    };
    return new StructureEditor(editorConfigs);
  }
  return null;
}

/**
 * Asynchronously creates a map of editor instances: the built-in Ketcher editor,
 * followed by the licensed editors enabled through the matrice configurations.
 *
 * @param {Object} [_state={}] - Optional state object containing matriceConfigs.
 * @param {Array} [_state.matriceConfigs] - Array of matrice configuration objects.
 * @returns {Promise<Object>} A promise that resolves to an object mapping editor IDs to their instances.
 */
export async function createEditors(_state = {}) {
  const matriceConfigs = _state.matriceConfigs || UserStore.getState().matriceConfigs || [];
  const availableEditors = UIStore.getState().structureEditors?.editors || {};

  // An editor that cannot be initialized is left out; it must not take the others down with it.
  const loadEditorSafely = (id, configs) => getEditorById(id, configs, availableEditors)
    .catch((error) => {
      console.error(`Failed to initialize ${id} editor:`, error);
      return null;
    });

  // Ketcher is the built-in editor and is always offered.
  const editorPromises = [
    loadEditorSafely(DEFAULT_EDITOR_ID, { editor: DEFAULT_EDITOR_ID }),
    ...matriceConfigs
      .filter(({ configs }) => configs?.editor && configs.editor !== DEFAULT_EDITOR_ID)
      .map(({ configs }) => loadEditorSafely(configs.editor, configs)),
  ];

  const resolvedEditors = await Promise.all(editorPromises);

  const editorsMap = resolvedEditors
    .filter(Boolean)
    .reduce((acc, editorInstance) => {
      acc[editorInstance.id] = editorInstance;
      return acc;
    }, {});

  return editorsMap;
}

/**
 * Initializes and returns the structure editor instance based on the user's profile settings.
 * If the user's default structure editor is not set or is 'ketcher2', it defaults to 'ketcher'.
 *
 * @async
 * @returns {Promise<Object>} The editor instance corresponding to the selected editor ID.
 */
export const initEditor = async () => {
  const userProfile = UserStore.getState().profile;
  let eId = userProfile?.data?.default_structure_editor;
  if (!eId || eId === 'ketcher2') eId = DEFAULT_EDITOR_ID;
  if (eId === DEFAULT_EDITOR_ID) return getEditorById(eId);

  // The user's default may be enabled for them but not installed on this server.
  return getEditorById(eId).catch(() => getEditorById(DEFAULT_EDITOR_ID));
};
