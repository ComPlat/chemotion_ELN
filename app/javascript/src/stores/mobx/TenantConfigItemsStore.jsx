import { flow, getRoot, types } from 'mobx-state-tree';
import TenantConfigItemsFetcher from 'src/fetchers/TenantConfigItemsFetcher';

export const TenantConfigItemEntry = types.model({
  key: types.identifier,
  value: types.frozen(),
  description: types.optional(types.string, ''),
  read_only: types.optional(types.boolean, false),
  secret: types.optional(types.boolean, false),
  secret_clearable: types.optional(types.boolean, false),
  type: types.optional(types.maybeNull(types.string), null),
});

export const TenantConfigItemsSection = types.model({
  name: types.identifier,
  entries: types.array(TenantConfigItemEntry),
});

export const TenantConfigItemsStore = types
  .model({
    sections: types.array(TenantConfigItemsSection),
    selectedSection: types.maybeNull(types.string),
    loading: types.optional(types.boolean, false),
    loadError: types.optional(types.boolean, false),
  })
  .actions((self) => ({
    // The API client resolves undefined on a network or parse failure and { error } for a refused request.
    load: flow(function* load() {
      self.loading = true;
      self.loadError = false;
      const result = yield TenantConfigItemsFetcher.fetchConfigItems();
      self.loading = false;

      if (!result || !result.items) {
        self.loadError = true;
        getRoot(self).notificationsStore.add({
          title: 'Tenant Configs',
          message: 'The configs could not be loaded. Please try again.',
          level: 'error',
          autoDismiss: 10,
        });
        return false;
      }

      self.setSections(result.items);
      return true;
    }),

    // `section` only names the section in the messages; resolves { saved, errors } instead of throwing.
    save: flow(function* save(section, values) {
      const result = yield TenantConfigItemsFetcher.updateConfigItems({ values });
      const sectionLabel = section.replaceAll('_', ' ');

      if (!result || result.error) {
        const errors = (result && result.errors) || {};
        getRoot(self).notificationsStore.add({
          title: 'Tenant Configs',
          message: Object.keys(errors).length > 0
            ? `"${sectionLabel}" was not saved — please correct the marked fields.`
            : `"${sectionLabel}" could not be saved. Please try again.`,
          level: 'error',
          autoDismiss: 10,
        });
        return { saved: false, errors };
      }

      // the server answers the effective values, so a removed override (null) gets its fallback from a lower tier
      (result.items || []).forEach((item) => self.applySaved(item));

      getRoot(self).notificationsStore.add({
        title: 'Tenant Configs',
        message: `"${sectionLabel}" saved.`,
        level: 'success',
        autoDismiss: 5,
      });
      return { saved: true, errors: {} };
    }),
    // one section per main key, in the order the API delivers them
    setSections(items) {
      const sections = {};
      items.forEach((item) => {
        const name = item.key.split('.')[0];
        sections[name] ||= { name, entries: [] };
        // null would fail the model's optional types (they only replace undefined)
        sections[name].entries.push({
          ...item,
          description: item.description || '',
          secret_clearable: Boolean(item.secret_clearable),
        });
      });
      self.sections.replace(Object.values(sections));

      if (!self.selectedSection || !self.section(self.selectedSection)) {
        self.selectedSection = self.sections.length > 0 ? self.sections[0].name : null;
      }
    },
    selectSection(name) {
      self.selectedSection = name;
    },
    applySaved(item) {
      const entry = self.entryByKey(item.key);
      if (!entry) return;

      entry.value = item.value;
      entry.secret_clearable = Boolean(item.secret_clearable);
      entry.read_only = item.read_only;
    },
  }))
  .views((self) => ({
    get sectionNames() {
      return self.sections.map((section) => section.name);
    },
    section(name) {
      return self.sections.find((section) => section.name === name) || null;
    },
    get currentSection() {
      return self.selectedSection ? self.section(self.selectedSection) : null;
    },
    entryByKey(key) {
      return self.sections.flatMap((section) => section.entries.slice()).find((entry) => entry.key === key) || null;
    },
  }));
