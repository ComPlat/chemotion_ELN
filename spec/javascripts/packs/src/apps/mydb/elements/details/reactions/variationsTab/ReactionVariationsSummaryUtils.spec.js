import expect from 'expect';
import { describe, it } from 'mocha';
import {
  collectSummaryGroups,
  findNewStatisticalAnalyses,
  mergeFetchedStatisticalAnalyses,
  analysisAccordionIndex,
  getColumns,
  formatCell,
} from 'src/apps/mydb/elements/details/reactions/variationsTab/ReactionVariationsSummaryUtils';

// A reaction container tree carrying two "Statistical Analysis" analyses and one
// unrelated analysis. Mirrors the shape the API serves: root.children -> analyses
// -> analysis -> dataset -> attachments.
const buildContainer = () => ({
  children: [
    {
      container_type: 'analyses',
      children: [
        {
          container_type: 'analysis',
          id: 'a1',
          name: 'Statistical Analysis',
          children: [
            {
              container_type: 'dataset',
              attachments: [
                { id: 1, filename: 'variations_summary.json' },
                { id: 2, filename: 'variations_plot_1.png' },
                { id: 3, filename: 'statistical_analysis.xlsx' },
              ],
            },
          ],
        },
        {
          container_type: 'analysis',
          id: 'a2',
          name: 'Some Other Analysis',
          children: [
            { container_type: 'dataset', attachments: [{ id: 4, filename: 'variations_summary.json' }] },
          ],
        },
        {
          container_type: 'analysis',
          id: 'a3',
          name: 'Statistical Analysis',
          children: [
            { container_type: 'dataset', attachments: [{ id: 5, filename: 'statistical_analysis.xlsx' }] },
          ],
        },
      ],
    },
  ],
});

describe('ReactionVariationsSummary helpers', () => {
  describe('collectSummaryGroups', () => {
    it('keeps only analyses named "Statistical Analysis"', () => {
      const groups = collectSummaryGroups(buildContainer());
      expect(groups.map((group) => group.analysisId)).toEqual(['a1']);
    });

    it('splits dataset attachments into summary json and png plots', () => {
      const [group] = collectSummaryGroups(buildContainer());
      expect(group.attachments.map((attachment) => attachment.id)).toEqual([1]);
      expect(group.plots.map((attachment) => attachment.id)).toEqual([2]);
    });

    it('drops groups that have neither a summary nor a plot', () => {
      // a3 only carries an .xlsx, so it must not appear.
      const groups = collectSummaryGroups(buildContainer());
      expect(groups.some((group) => group.analysisId === 'a3')).toBe(false);
    });

    it('returns an empty array for a missing container', () => {
      expect(collectSummaryGroups(null)).toEqual([]);
      expect(collectSummaryGroups(undefined)).toEqual([]);
    });
  });

  describe('getColumns', () => {
    it('returns the order-preserving union of row keys', () => {
      expect(getColumns([{ a: 1, b: 2 }, { b: 3, c: 4 }])).toEqual(['a', 'b', 'c']);
    });

    it('returns an empty array for no rows', () => {
      expect(getColumns([])).toEqual([]);
    });
  });

  describe('formatCell', () => {
    it('renders blank values as a dash', () => {
      expect(formatCell(null)).toEqual('-');
      expect(formatCell(undefined)).toEqual('-');
      expect(formatCell('')).toEqual('-');
    });

    it('stringifies non-blank values, including falsy ones', () => {
      expect(formatCell(0)).toEqual('0');
      expect(formatCell(false)).toEqual('false');
      expect(formatCell(1.5)).toEqual('1.5');
      expect(formatCell('text')).toEqual('text');
    });
  });
});

describe('findNewStatisticalAnalyses', () => {
  const analyses = (...children) => ({ children: [{ container_type: 'analyses', children }] });
  const analysis = (id, name = 'Statistical Analysis') => ({ container_type: 'analysis', id, name });

  it('returns the statistical analyses only the fetched container holds', () => {
    const own = analyses(analysis(1));
    const fetched = analyses(analysis(1), analysis(2), analysis(3, 'NMR'));

    expect(findNewStatisticalAnalyses(own, fetched)).toEqual([analysis(2)]);
  });

  it('returns nothing when the fetched container has no new result', () => {
    expect(findNewStatisticalAnalyses(analyses(analysis(1)), analyses(analysis(1)))).toEqual([]);
  });

  it('copes with an empty own container', () => {
    expect(findNewStatisticalAnalyses({ children: [] }, analyses(analysis(7)))).toEqual([analysis(7)]);
  });
});

describe('mergeFetchedStatisticalAnalyses', () => {
  const analysis = (id, name = 'Statistical Analysis') => ({
    container_type: 'analysis', id, name, extended_metadata: {},
  });
  const analysesNode = (id, children, extra = {}) => ({
    container_type: 'analyses', id, children, ...extra,
  });

  it('appends the new results to a saved analyses node', () => {
    const own = { children: [analysesNode('n1', [analysis(1)])] };
    const fetched = { children: [analysesNode('n1', [analysis(1), analysis(2)])] };

    expect(mergeFetchedStatisticalAnalyses(own, fetched)).toEqual([analysis(2)]);
    expect(own.children[0].children.map((child) => child.id)).toEqual([1, 2]);
  });

  it('adopts the server node when the root has other children but no analyses node', () => {
    const own = { children: [{ container_type: 'other', id: 'x', children: [] }] };
    const fetched = { children: [analysesNode('n1', [analysis(2)])] };

    expect(mergeFetchedStatisticalAnalyses(own, fetched)).toEqual([analysis(2)]);
    expect(own.children.map((child) => child.id)).toEqual(['x', 'n1']);
    expect(own.children[1].children).toEqual([analysis(2)]);
  });

  it('replaces an unsaved analyses node, keeping the analyses added to it', () => {
    const local = analysis('tmp', 'NMR');
    const own = { children: [analysesNode('uuid', [local], { is_new: true })] };
    const fetched = { children: [analysesNode('n1', [analysis(2)])] };

    mergeFetchedStatisticalAnalyses(own, fetched);

    expect(own.children).toHaveLength(1);
    expect(own.children[0].id).toEqual('n1');
    expect(own.children[0].children).toEqual([analysis(2), local]);
  });

  it('does not add again a result renamed locally but not saved yet', () => {
    const renamed = { ...analysis(1), name: 'Run 1' };
    const own = { children: [analysesNode('n1', [renamed])] };
    const fetched = { children: [analysesNode('n1', [analysis(1), analysis(2)])] };

    expect(mergeFetchedStatisticalAnalyses(own, fetched)).toEqual([analysis(2)]);
    expect(own.children[0].children.map((child) => child.id)).toEqual([1, 2]);
  });

  it('leaves the container alone when nothing is new', () => {
    const own = { children: [analysesNode('n1', [analysis(1)])] };

    expect(mergeFetchedStatisticalAnalyses(own, { children: [analysesNode('n1', [analysis(1)])] })).toEqual([]);
    expect(own.children[0].children).toHaveLength(1);
  });
});

describe('analysisAccordionIndex', () => {
  const analysis = (id, index) => ({
    container_type: 'analysis', id, extended_metadata: index === undefined ? {} : { index },
  });

  it('counts in the order of the Analyses tab, not of the container', () => {
    const analyses = [analysis('b', '1'), analysis('a', '0')];

    expect(analysisAccordionIndex(analyses, 'a')).toEqual(0);
    expect(analysisAccordionIndex(analyses, 'b')).toEqual(1);
  });

  it('returns -1 for an analysis that is not there', () => {
    expect(analysisAccordionIndex([analysis('a', '0')], 'z')).toEqual(-1);
  });
});
