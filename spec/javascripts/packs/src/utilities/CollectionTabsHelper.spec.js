import expect from 'expect';
import { describe, it } from 'mocha';
// Load Component first: importing ElementUtils directly hits a circular import (Sample/Component).
import 'src/models/Component';
import {
  getArrayFromLayout, filterTabLayout, TAB_DISPLAY_NAMES,
} from 'src/utilities/CollectionTabsHelper';

describe('CollectionTabsHelper', () => {
  const availableTabs = ['properties', 'analyses', 'history', 'graph'];

  describe('graph tab', () => {
    it('has a display name', () => {
      expect(TAB_DISPLAY_NAMES.graph).toEqual('Graph');
    });

    it('is listed as hidden when the layout does not contain it', () => {
      const layout = { properties: 1, analyses: 2, history: -3 };
      const { visible, hidden } = getArrayFromLayout(layout, {}, false, availableTabs);
      expect(visible.toArray()).toEqual(['properties', 'analyses']);
      expect(hidden.toArray()).toEqual(['history', 'graph']);
    });

    it('is hidden when the layout stores a negative position', () => {
      const layout = { properties: 1, analyses: 2, history: -3, graph: -4 };
      const { visible, hidden } = getArrayFromLayout(layout, {}, false, availableTabs);
      expect(visible.toArray()).toEqual(['properties', 'analyses']);
      expect(hidden.toArray()).toEqual(['history', 'graph']);
    });

    it('is not listed when the tab is not available', () => {
      const layout = { properties: 1, analyses: 2 };
      const { visible, hidden } = getArrayFromLayout(layout, {}, false, ['properties', 'analyses']);
      expect(visible.toArray()).toEqual(['properties', 'analyses']);
      expect(hidden.toArray()).not.toContain('graph');
    });

    it('is persisted with a negative position when hidden', () => {
      const layout = { properties: 1, analyses: 2 };
      const state = getArrayFromLayout(layout, {}, false, availableTabs);
      expect(filterTabLayout(state).graph).toBeLessThan(0);
    });
  });
});
