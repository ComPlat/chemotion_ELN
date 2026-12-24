import { v5 as uuidv5 } from 'uuid';

export const removeOntologyTreeId = (value = '') => value
  .replace(/\s*\$[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, '')
  .trim();

const isRecentlySelected = (node) => node.title === '-- Recently selected --'
  || ['-- Recently selected --', 'recently selected'].includes(node.value);

const treeValueIndexes = new WeakMap();
const createTreeValueIndex = () => ({ all: new Map(), byOntology: new Map() });

const indexTreeValue = (index, value) => {
  if (typeof value !== 'string') return;

  // An exact node value takes precedence over an earlier canonical alias.
  index.set(value, value);
  const canonicalValue = removeOntologyTreeId(value);
  if (!index.has(canonicalValue)) index.set(canonicalValue, value);
};

const indexTreeNode = (index, node) => {
  indexTreeValue(index.all, node.value);
  if (node.owl_name) {
    if (!index.byOntology.has(node.owl_name)) index.byOntology.set(node.owl_name, new Map());
    indexTreeValue(index.byOntology.get(node.owl_name), node.value);
  }
};

export const resolveOntologyTreeValue = (treeData, savedValue = '', ontology) => {
  if (!savedValue || !treeData?.length) return savedValue;

  let index = treeValueIndexes.get(treeData);
  if (!index) {
    index = createTreeValueIndex();
    const visit = (nodes) => nodes.forEach((node) => {
      indexTreeNode(index, node);
      if (node.children) visit(node.children);
    });
    visit(treeData);
    // Fetched trees are replaced rather than edited in place.
    treeValueIndexes.set(treeData, index);
  }

  const canonicalValue = removeOntologyTreeId(savedValue);
  const sourceIndex = index.byOntology.get(ontology);
  return sourceIndex?.get(savedValue) ?? sourceIndex?.get(canonicalValue)
    ?? index.all.get(savedValue) ?? index.all.get(canonicalValue) ?? savedValue;
};

// Imported ontologies can share external terms. TreeSelect requires unique values.
const uniqueTreeValues = (nodes) => {
  const seen = new Set();
  const index = createTreeValueIndex();
  const visit = (tree, path, parentOntology) => tree.map((node, nodeIndex) => {
    const nodePath = `${path}/${nodeIndex}`;
    const ontology = node.owl_name || parentOntology;
    const value = seen.has(node.value)
      ? `${removeOntologyTreeId(node.value)} $${uuidv5(nodePath, uuidv5.URL)}`
      : node.value;
    seen.add(value);
    const treeNode = {
      ...node,
      value,
      ...(ontology ? { owl_name: ontology } : {}),
      ...(node.key != null ? { key: value } : {})
    };
    indexTreeNode(index, treeNode);
    if (node.children) treeNode.children = visit(node.children, nodePath, ontology);
    return treeNode;
  });
  const treeData = visit(nodes, 'ontologies');
  treeValueIndexes.set(treeData, index);
  return treeData;
};

// Keep one history section when several ontologies share a selector.
const buildCombinedTree = (chmos, bao) => {
  const nodes = [chmos, bao].flatMap((tree, index) => {
    const ontology = index === 0 ? 'chmo' : 'bao';
    return (tree || []).map((node) => (isRecentlySelected(node) ? {
      ...node,
      children: (node.children || []).map((child) => ({ ...child, owl_name: ontology }))
    } : { ...node, owl_name: ontology }));
  });
  const recentNodes = nodes.filter(isRecentlySelected);
  const terms = nodes.filter((node) => !isRecentlySelected(node));
  if (recentNodes.length === 0) return uniqueTreeValues(terms);

  const seen = new Set();
  const children = recentNodes.flatMap((node) => node.children || []).filter((node) => {
    const id = node.term_id || node.value?.trim();
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });

  return uniqueTreeValues([{ ...recentNodes[0], children }, ...terms]);
};

// UserStore replaces source arrays on refresh; retain only the latest combination.
let combinedTreeCache;

export const combineOntologyTrees = (...trees) => {
  if (combinedTreeCache
    && trees.length === combinedTreeCache.trees.length
    && trees.every((tree, index) => tree === combinedTreeCache.trees[index])) {
    return combinedTreeCache.result;
  }

  const result = buildCombinedTree(...trees);
  combinedTreeCache = { trees, result };
  return result;
};
