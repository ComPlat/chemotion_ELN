// group templates are stored in the toolbar config by id, their names are only unique per group
const PREFIX = 'group:';

export const groupTemplateKey = (template) => `${PREFIX}${template.id}`;

export const groupTemplateLabel = (template) => `${template.name} (${template.group_name})`;

export const findGroupTemplate = (groupTemplates, key) => {
  if (typeof key !== 'string' || !key.startsWith(PREFIX)) return undefined;

  const id = Number(key.slice(PREFIX.length));
  return groupTemplates.find((template) => template.id === id);
};
