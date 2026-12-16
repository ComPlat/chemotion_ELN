export function getMaterialTypeSync(templateId, shapesJson) {
  const unknown = { type: 'Unknown', subType: 'Unknown' };
  if (!templateId || !shapesJson) return unknown;

  const id = parseInt(templateId, 10);
  if (Number.isNaN(id)) return unknown;

  for (const category of Object.keys(shapesJson)) {
    for (const tab of shapesJson[category]) {
      for (const subTab of tab.subTabs) {
        for (const shape of subTab.shapes) {
          if (shape.template_id === id) {
            let type;
            if (/promoter|promotor/i.test(subTab.label)) type = 'Promoter';
            else if (/support/i.test(tab.label)) type = 'Support';
            else if (/active phase/i.test(tab.label)) type = 'Active Phase';
            else if (/body/i.test(tab.label)) type = 'Body';
            else type = tab.label;
            return { type, subType: subTab.label || type };
          }
        }
      }
    }
  }
  return unknown;
}

export async function getMaterialType(templateId, shapesData = null) {
  if (!templateId) return { type: 'Unknown', subType: 'Unknown' };
  try {
    const json = shapesData
      || await fetch('/json/surfaceChemistryShapes.json').then((response) => response.json());
    return getMaterialTypeSync(templateId, json);
  } catch (_e) {
    return { type: 'Unknown', subType: 'Unknown' };
  }
}
