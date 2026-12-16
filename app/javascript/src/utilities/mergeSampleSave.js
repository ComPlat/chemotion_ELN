import { cloneDeep, isEqual, isPlainObject } from 'lodash';
import Element from 'src/models/Element';

// Reapply edits made after submission onto the saved model, retaining server IDs.
const mergeEdits = (saved, submitted, draft) => {
  if (isEqual(submitted, draft)) return saved;

  if (Array.isArray(saved) && Array.isArray(submitted) && Array.isArray(draft)) {
    const generated = saved.filter((entry) => entry?.id !== undefined
      && !submitted.some((previous) => previous?.id === entry.id));
    let generatedIndex = 0;
    const persistedEntries = submitted.map((previous, index) => {
      if (previous?.id === undefined) return saved[index];
      const persisted = saved.find((entry) => entry?.id === previous.id);
      if (persisted) return persisted;
      const temporaryId = previous.isNew || previous.is_new
        || (typeof previous.id === 'string' && !/^\d+$/.test(previous.id));
      if (temporaryId) return generated[generatedIndex++];
      return undefined;
    });
    const result = draft.flatMap((item, index) => {
      const previousIndex = item?.id === undefined ? index
        : submitted.findIndex((previous) => previous?.id === item.id);
      if (previousIndex < 0) return [cloneDeep(item)];
      const previous = submitted[previousIndex];
      const persisted = persistedEntries[previousIndex];
      if (persisted === undefined && isEqual(previous, item)) return [];
      return [mergeEdits(persisted, previous, item)];
    });
    // Keep server-added rows, but do not restore rows the user removed while saving.
    return result.concat(saved.filter((entry) => entry?.id !== undefined && !persistedEntries.includes(entry)));
  }

  if ((isPlainObject(draft) || draft instanceof Element)
    && submitted && saved && typeof saved === 'object') {
    const result = cloneDeep(saved);
    const keys = new Set([...Object.keys(submitted), ...Object.keys(draft)]);
    keys.forEach((key) => {
      if (['_checksum', 'belongTo', 'matGroup'].includes(key)) return;
      if (isEqual(submitted[key], draft[key])) return;
      if (!Object.prototype.hasOwnProperty.call(draft, key)) delete result[key];
      else result[key] = mergeEdits(saved[key], submitted[key], draft[key]);
    });
    return result;
  }

  return cloneDeep(draft);
};

export default function mergeSampleSave(saved, submitted, draft) {
  const result = mergeEdits(saved, submitted, draft);
  result.belongTo = draft.belongTo;
  result.matGroup = draft.matGroup;
  return result;
}
