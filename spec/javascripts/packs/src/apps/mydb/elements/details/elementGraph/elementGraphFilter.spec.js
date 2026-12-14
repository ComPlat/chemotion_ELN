/* eslint-disable import/no-unresolved, no-undef */
import expect from 'expect';
import {
  filterGraph, loadHiddenGroups, saveHiddenGroups, STORAGE_KEY,
} from 'src/apps/mydb/elements/details/elementGraph/elementGraphFilter';

const n = (id) => ({ id, type: id.split(':')[0] });
const e = (source, target, relation) => ({
  id: `${source}->${target}:${relation}`, source, target, relation,
});

describe('elementGraphFilter', () => {
  const graph = {
    root: 'sample:1',
    radius: 5,
    truncated: false,
    nodes: [n('sample:1'), n('literature:1'), n('reaction:1'), n('sample:2'), n('sample:3'), n('wellplate:1')],
    edges: [
      e('sample:1', 'literature:1', 'reference'),
      e('sample:1', 'reaction:1', 'starting_material'),
      e('reaction:1', 'sample:2', 'product'),
      e('sample:1', 'sample:3', 'split'),
      e('sample:3', 'wellplate:1', 'well'),
      e('sample:2', 'wellplate:1', 'well'),
    ],
  };

  describe('filterGraph', () => {
    it('returns the same reference when nothing is hidden', () => {
      expect(filterGraph(graph, [])).toBe(graph);
    });

    it('removes literature nodes and reference edges when hiding references', () => {
      const out = filterGraph(graph, ['references']);
      expect(out.nodes.map((x) => x.id)).not.toContain('literature:1');
      expect(out.edges.some((x) => x.relation === 'reference')).toBe(false);
      expect(out.nodes).toHaveLength(5);
      expect(out.root).toBe('sample:1');
      expect(out.radius).toBe(5);
    });

    it('keeps a node reachable through another visible relation', () => {
      const out = filterGraph(graph, ['splits']);
      expect(out.nodes.map((x) => x.id)).toContain('sample:3');
    });

    it('drops a node only reachable through a hidden edge, with its subtree', () => {
      const out = filterGraph(graph, ['reactions', 'splits']);
      const ids = out.nodes.map((x) => x.id);
      expect(ids).toEqual(['sample:1', 'literature:1']);
      expect(out.edges.map((x) => x.relation)).toEqual(['reference']);
    });

    it('always keeps the root', () => {
      const out = filterGraph(graph, Object.keys({
        splits: 1, reactions: 1, wellplates: 1, researchPlans: 1, screens: 1, genericElements: 1, references: 1,
      }));
      expect(out.nodes.map((x) => x.id)).toEqual(['sample:1']);
      expect(out.edges).toEqual([]);
    });
  });

  describe('persistence', () => {
    beforeEach(() => window.localStorage.clear());
    afterEach(() => window.localStorage.clear());

    it('round trips', () => {
      saveHiddenGroups(['references', 'splits']);
      expect(window.localStorage.getItem(STORAGE_KEY)).toBe('["references","splits"]');
      expect(loadHiddenGroups().sort()).toEqual(['references', 'splits']);
    });

    it('returns [] when nothing is stored', () => {
      expect(loadHiddenGroups()).toEqual([]);
    });

    it('returns [] for invalid JSON or non-arrays', () => {
      window.localStorage.setItem(STORAGE_KEY, '{not json');
      expect(loadHiddenGroups()).toEqual([]);
      window.localStorage.setItem(STORAGE_KEY, '{"a":1}');
      expect(loadHiddenGroups()).toEqual([]);
    });

    it('ignores unknown values', () => {
      window.localStorage.setItem(STORAGE_KEY, '["references","bogus",5]');
      expect(loadHiddenGroups()).toEqual(['references']);
    });
  });
});
