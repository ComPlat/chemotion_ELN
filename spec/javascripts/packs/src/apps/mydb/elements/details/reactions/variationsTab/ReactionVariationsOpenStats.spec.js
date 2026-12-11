import expect from 'expect';
import { describe, it } from 'mocha';
import {
  openStatsColumnPath, openStatsColumnOrder, selectedVariationIds,
} from 'src/apps/mydb/elements/details/reactions/variationsTab/ReactionVariationsOpenStats';

describe('ReactionVariationsOpenStats', () => {
  describe('openStatsColumnPath', () => {
    it('addresses a material by its group and position', () => {
      expect(openStatsColumnPath('starting_materials_0_mass')).toEqual('startingMaterials.0.mass');
      expect(openStatsColumnPath('reactants_2_amount')).toEqual('reactants.2.amount');
      expect(openStatsColumnPath('solvents_1_volume')).toEqual('solvents.1.volume');
    });

    it('reads the equivalent of a product as its yield', () => {
      expect(openStatsColumnPath('starting_materials_0_eq')).toEqual('startingMaterials.0.equivalent');
      expect(openStatsColumnPath('products_0_eq')).toEqual('products.0.yield');
    });

    it('maps the row and reaction fields OpenStats reads', () => {
      expect(openStatsColumnPath('variation_group')).toEqual('metadata.group');
      expect(openStatsColumnPath('variation_notes')).toEqual('metadata.notes');
      expect(openStatsColumnPath('reaction_temperature')).toEqual('properties.temperature');
      expect(openStatsColumnPath('reaction_duration')).toEqual('properties.duration');
    });

    it('leaves out columns OpenStats has no value for', () => {
      [
        'ag-Grid-SelectionColumn', 'variation_index', 'variation_control', 'variation_analyses',
        'starting_materials_0_name', 'products_0_gas_ton', 'reaction_description', 'segment_layer_field', undefined,
      ].forEach((colId) => expect(openStatsColumnPath(colId)).toBe(null));
    });
  });

  describe('openStatsColumnOrder', () => {
    it('keeps the visible columns in the order the grid shows them', () => {
      const columnState = [
        { colId: 'ag-Grid-SelectionColumn' },
        { colId: 'variation_group' },
        { colId: 'products_0_eq' },
        { colId: 'starting_materials_0_mass', hide: true },
        { colId: 'starting_materials_0_volume' },
        { colId: 'reaction_temperature' },
      ];

      expect(openStatsColumnOrder(columnState)).toEqual([
        'metadata.group', 'products.0.yield', 'startingMaterials.0.volume', 'properties.temperature',
      ]);
    });
  });

  describe('selectedVariationIds', () => {
    it('finds the stored variation of each selected row by the row position', () => {
      const stored = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

      expect(selectedVariationIds([{ idx: 2 }, { idx: 0 }], stored)).toEqual(['c', 'a']);
    });

    it('skips rows without a stored variation', () => {
      expect(selectedVariationIds([{ idx: 5 }], [{ id: 'a' }])).toEqual([]);
      expect(selectedVariationIds(undefined, [])).toEqual([]);
    });
  });
});
