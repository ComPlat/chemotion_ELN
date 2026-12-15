import expect from 'expect';
import { describe, it } from 'mocha';
// Load Component first: importing ElementUtils directly hits a circular import (Sample/Component).
import 'src/models/Component';
import {
  getArrayFromLayout, filterTabLayout, TAB_DISPLAY_NAMES,
} from 'src/utilities/CollectionTabsHelper';

describe('CollectionTabsHelper', () => {
  const availableTabs = ['properties', 'analyses', 'history', 'relations'];

  describe('relations tab', () => {
    it('has a display name', () => {
      expect(TAB_DISPLAY_NAMES.relations).toEqual('Relations');
    });

    it('is listed as hidden when the layout does not contain it', () => {
      const layout = { properties: 1, analyses: 2, history: -3 };
      const { visible, hidden } = getArrayFromLayout(layout, {}, false, availableTabs);
      expect(visible.toArray()).toEqual(['properties', 'analyses']);
      expect(hidden.toArray()).toEqual(['history', 'relations']);
    });

    it('is hidden when the layout stores a negative position', () => {
      const layout = { properties: 1, analyses: 2, history: -3, relations: -4 };
      const { visible, hidden } = getArrayFromLayout(layout, {}, false, availableTabs);
      expect(visible.toArray()).toEqual(['properties', 'analyses']);
      expect(hidden.toArray()).toEqual(['history', 'relations']);
    });

    it('is not listed when the tab is not available', () => {
      const layout = { properties: 1, analyses: 2 };
      const { visible, hidden } = getArrayFromLayout(layout, {}, false, ['properties', 'analyses']);
      expect(visible.toArray()).toEqual(['properties', 'analyses']);
      expect(hidden.toArray()).not.toContain('relations');
    });

    it('is persisted with a negative position when hidden', () => {
      const layout = { properties: 1, analyses: 2 };
      const state = getArrayFromLayout(layout, {}, false, availableTabs);
      expect(filterTabLayout(state).relations).toBeLessThan(0);
    });
  });
});
