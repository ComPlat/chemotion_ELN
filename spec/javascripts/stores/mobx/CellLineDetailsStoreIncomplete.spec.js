import expect from 'expect';
import { describe, it } from 'mocha';
import { CellLineDetailsStore } from 'src/stores/mobx/CellLineDetailsStore';
import CellLine from 'src/models/cellLine/CellLine';

// A cell line sample as the API returns it when it was created through the API or by an agent with only the
// required fields: the optional columns of the sample and of its material are null, not ''.
const restResponse = {
  id: 7,
  short_label: 'CU1-C1',
  amount: 100,
  unit: 'g',
  passage: 1,
  name: null,
  description: null,
  contamination: null,
  tag: null,
  can_copy: true,
  container: { children: [] },
  cellline_material: {
    name: 'HeLa',
    source: 'ATCC',
    cell_type: null,
    organism: null,
    tissue: null,
    disease: null,
    growth_medium: null,
    biosafety_level: null,
    variant: null,
    mutation: null,
    optimal_growth_temp: null,
    cryo_pres_medium: null,
    gender: null,
    description: null,
    created_by: 1,
  },
};

describe('CellLineDetailsStore with incomplete records', () => {
  it('opens a cell line sample whose optional fields are null', () => {
    const store = CellLineDetailsStore.create({});
    const cellLine = CellLine.createFromRestResponse(1, restResponse);

    store.convertCellLineToModel(cellLine);
    const item = store.cellLines('7');

    expect(item.cellLineName).toBe('HeLa');
    expect([item.itemName, item.organism, item.contamination, item.bioSafetyLevel])
      .toEqual(['', '', '', 'S0']);
    expect(item.optimalGrowthTemperature).toBe(0);
    expect(store.checkInputValidity('7')).toEqual([]);
  });

  it('opens a cell line sample whose amount, unit and passage are null, and reports them as invalid', () => {
    const store = CellLineDetailsStore.create({});
    const cellLine = CellLine.createFromRestResponse(1, {
      ...restResponse, amount: null, unit: null, passage: null,
    });

    store.convertCellLineToModel(cellLine);

    expect(store.checkInputValidity('7')).toEqual(['unit', 'amount', 'passage']);
  });

  it('takes over a material whose optional fields are null', () => {
    const store = CellLineDetailsStore.create({});
    store.convertCellLineToModel(CellLine.createFromRestResponse(1, restResponse));

    store.setMaterialProperties('7', { ...restResponse.cellline_material, organism: 'human' });
    const item = store.cellLines('7');

    expect([item.organism, item.tissue, item.bioSafetyLevel, item.source]).toEqual(['human', '', 'S0', 'ATCC']);
  });
});
