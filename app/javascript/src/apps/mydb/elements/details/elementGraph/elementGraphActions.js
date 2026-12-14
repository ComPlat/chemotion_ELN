import { aviatorNavigation } from 'src/utilities/routesUtils';

export const RECENTER_TYPES = ['sample', 'reaction', 'wellplate', 'research_plan', 'screen', 'element'];

// Nodes are plain API nodes; `isRoot` is added by toReactFlow.
export const canRecenter = (node) => Boolean(
  node && !node.restricted && !node.isRoot && RECENTER_TYPES.includes(node.type)
);

export const literatureUrl = (node) => {
  if (node.url) return node.url;
  return node.doi ? `https://doi.org/${node.doi}` : null;
};

export const openNode = (node) => {
  if (!node || node.restricted || node.isRoot) return;

  if (node.type === 'literature') {
    const url = literatureUrl(node);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }

  const type = node.type === 'element' ? node.klass_name : node.type;
  if (type && node.element_id) aviatorNavigation(type, node.element_id, true, true);
};
