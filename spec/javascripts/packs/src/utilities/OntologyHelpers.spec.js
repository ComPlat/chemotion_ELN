import expect from 'expect';
import { readFileSync } from 'fs';
import {
  combineOntologyTrees, removeOntologyTreeId, resolveOntologyTreeValue,
} from 'src/utilities/OntologyHelpers';

describe('combineOntologyTrees', () => {
  const chmo = { value: 'CHMO:0000593 | NMR', title: 'NMR', owl_name: 'chmo' };
  const bao = { value: 'BAO:0000001 | bioassay', title: 'bioassay', owl_name: 'bao' };
  const recent = (children, value = 'recently selected') => ({
    title: '-- Recently selected --',
    value,
    selectable: false,
    children: children.map((node) => ({ ...node, value: ` ${node.value}` }))
  });

  it('combines CHMO and BAO with one history section without mutating either source', () => {
    const chmos = [recent([chmo]), chmo];
    const baos = [recent([bao], '-- Recently selected --'), bao];
    const original = JSON.stringify([chmos, baos]);

    expect(combineOntologyTrees(chmos, baos)).toEqual([recent([chmo, bao]), chmo, bao]);
    expect(JSON.stringify([chmos, baos])).toBe(original);
  });

  it('reuses the combined tree while both source arrays are unchanged', () => {
    const chmos = [recent([chmo]), chmo];
    const baos = [recent([bao]), bao];
    const result = combineOntologyTrees(chmos, baos);

    expect(combineOntologyTrees(chmos, baos)).toBe(result);
  });

  it('rebuilds when CHMO is replaced, even if its contents are identical', () => {
    const chmos = [chmo];
    const baos = [bao];
    const result = combineOntologyTrees(chmos, baos);
    const refreshed = combineOntologyTrees([...chmos], baos);

    expect(refreshed).not.toBe(result);
    expect(refreshed).toEqual(result);
  });

  it('rebuilds with refreshed BAO history when its source array is replaced', () => {
    const chmos = [chmo];
    const baos = [recent([]), bao];
    const result = combineOntologyTrees(chmos, baos);
    const refreshed = combineOntologyTrees(chmos, [recent([bao]), bao]);

    expect(refreshed).not.toBe(result);
    expect(refreshed[0].children).toEqual(recent([bao]).children);
    expect(result[0].children).toEqual([]);
  });

  it('deduplicates BAO terms also present in legacy CHMO history', () => {
    const legacy = { ...bao, term_id: 'BAO:0000001' };
    expect(combineOntologyTrees([recent([legacy])], [recent([{ ...legacy }])])[0].children)
      .toEqual(recent([{ ...legacy, owl_name: 'chmo' }]).children);
  });

  it('keeps terms when only one ontology has history', () => {
    expect(combineOntologyTrees([chmo], [recent([bao]), bao]))
      .toEqual([recent([bao]), chmo, bao]);
    expect(combineOntologyTrees([recent([chmo]), chmo], [bao]))
      .toEqual([recent([chmo]), chmo, bao]);
  });

  it('handles missing or empty sources while the ontologies load', () => {
    expect(combineOntologyTrees(null, [bao])).toEqual([bao]);
    expect(combineOntologyTrees([chmo], undefined)).toEqual([chmo]);
    expect(combineOntologyTrees([], null)).toEqual([]);
  });

  it('keeps shared imported terms selectable with unique, stable tree values', () => {
    const shared = { title: 'process', value: 'BFO:0000015 | process', key: 'BFO:0000015 | process' };
    const chmos = [{ ...chmo, children: [shared] }];
    const baos = [{ ...bao, children: [{ ...shared }] }];
    const result = combineOntologyTrees(chmos, baos);
    const chmoValue = result[0].children[0].value;
    const baoValue = result[1].children[0].value;

    expect(baoValue).not.toBe(chmoValue);
    expect(result[1].children[0].key).toBe(baoValue);
    expect(removeOntologyTreeId(baoValue)).toBe(shared.value);
    expect(combineOntologyTrees([...chmos], [...baos])).toEqual(result);
    expect(baos[0].children[0].value).toBe(shared.value);
    expect(result[0].children[0].owl_name).toBe('chmo');
    expect(result[1].children[0].owl_name).toBe('bao');
    expect(shared.owl_name).toBe(undefined);
  });

  it('keeps the source of BAO recent selections after merging the history sections', () => {
    const external = { title: 'carbohydrate', value: 'CHEBI:16646 | carbohydrate' };
    const result = combineOntologyTrees([recent([chmo])], [recent([external])]);

    expect(result[0].children.map((node) => node.owl_name)).toEqual(['chmo', 'bao']);
    expect(external.owl_name).toBe(undefined);
  });
});

describe('resolveOntologyTreeValue', () => {
  const canonicalValue = 'BAO:0000001 | bioassay';
  const firstValue = `${canonicalValue} $550e8400-e29b-41d4-a716-446655440000`;
  const secondValue = `${canonicalValue} $550e8400-e29b-41d4-a716-446655440001`;

  it('resolves a saved value against the actual bundled BAO tree', () => {
    const bao = JSON.parse(readFileSync('public/ontologies_default/bao.default.json', 'utf8')).ols_terms;
    const value = 'BAO:0002753 | assay method component';
    const node = bao.find((term) => removeOntologyTreeId(term.value) === value);
    const tree = combineOntologyTrees([], bao);

    expect(resolveOntologyTreeValue(tree, value)).toBe(node.value);
    expect(node.value).not.toBe(value);
  });

  it('finds nested canonical matches in document order without changing the tree', () => {
    const tree = [{ value: 'group', children: [{ value: firstValue }, { value: secondValue }] }];
    const original = JSON.stringify(tree);

    expect(resolveOntologyTreeValue(tree, canonicalValue)).toBe(firstValue);
    expect(JSON.stringify(tree)).toBe(original);
  });

  it('prefers an exact match even when a canonical match appears earlier', () => {
    const tree = [{ value: firstValue }, { value: secondValue }, { value: canonicalValue }];

    expect(resolveOntologyTreeValue(tree, secondValue)).toBe(secondValue);
    expect(resolveOntologyTreeValue(tree, canonicalValue)).toBe(canonicalValue);
  });

  it('resolves an outdated UI UUID to an available node for the same canonical value', () => {
    expect(resolveOntologyTreeValue([{ value: firstValue }], secondValue)).toBe(firstValue);
  });

  it('handles the leading space in recent-history values', () => {
    const historyValue = ` ${canonicalValue}`;
    const tree = [{ title: '-- Recently selected --', children: [{ value: historyValue }] }];

    expect(resolveOntologyTreeValue(tree, canonicalValue)).toBe(historyValue);
  });

  it('preserves unique UI values for terms shared by two ontologies', () => {
    const shared = { value: 'BFO:0000015 | process', title: 'process' };
    const tree = combineOntologyTrees([shared], [{ ...shared }]);

    expect(tree[0].value).not.toBe(tree[1].value);
    expect(resolveOntologyTreeValue(tree, shared.value)).toBe(tree[0].value);
    expect(resolveOntologyTreeValue(tree, tree[1].value)).toBe(tree[1].value);
    expect(resolveOntologyTreeValue(tree, shared.value, 'bao')).toBe(tree[1].value);
    expect(resolveOntologyTreeValue(tree, shared.value, 'chmo')).toBe(tree[0].value);
  });

  it('uses the replacement tree when an ontology is refreshed', () => {
    expect(resolveOntologyTreeValue([{ value: firstValue }], canonicalValue)).toBe(firstValue);
    expect(resolveOntologyTreeValue([{ value: secondValue }], canonicalValue)).toBe(secondValue);
  });

  it('preserves empty, loading, and unknown historical values', () => {
    expect(resolveOntologyTreeValue([{ value: firstValue }], '')).toBe('');
    expect(resolveOntologyTreeValue([], canonicalValue)).toBe(canonicalValue);
    expect(resolveOntologyTreeValue(undefined, canonicalValue)).toBe(canonicalValue);
    expect(resolveOntologyTreeValue([{ value: firstValue }], 'BAO:9999999 | removed term'))
      .toBe('BAO:9999999 | removed term');
  });
});

describe('removeOntologyTreeId', () => {
  it('normalizes BAO values for saved analyses and search filters', () => {
    expect(removeOntologyTreeId('BAO:0002317 | quantum chemistry $550e8400-e29b-41d4-a716-446655440000'))
      .toBe('BAO:0002317 | quantum chemistry');
    expect(removeOntologyTreeId(' method with $ symbols ')).toBe('method with $ symbols');
    expect(removeOntologyTreeId()).toBe('');
  });
});
