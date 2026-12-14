/* global describe, it */
import React from 'react';
import expect from 'expect';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';

import {
  PropertyFormatter, SegmentFormatter, GroupCellRenderer, MaterialOverlay,
} from 'src/apps/mydb/elements/details/reactions/variationsTab/ReactionVariationsComponents';
import {
  AnalysesCellRenderer, AnalysisVariationLink,
} from 'src/apps/mydb/elements/details/reactions/variationsTab/ReactionVariationsAnalyses';
import { cellDataTypes } from 'src/apps/mydb/elements/details/reactions/variationsTab/ReactionVariationsUtils';
import { updateVariationsOnAuxChange } from 'src/apps/mydb/elements/details/reactions/variationsTab/ReactionVariationsMaterials';
import Reaction from 'src/models/Reaction';

configure({ adapter: new Adapter() });

// PUT /reactions takes variations as a list of Hashes and stores them as sent: a row can miss a property, a group,
// its analyses, a segment entry or a material's equivalent, yield or aux, and an aux coefficient can be a string.
// The columns of the variations tab are built from the first row, so a later row can lack the cell of a column.
describe('reaction variations tab with rows that miss keys', () => {
  it('formats a missing property, segment entry, group, equivalent and yield', () => {
    expect(PropertyFormatter({ value: undefined, colDef: { displayUnit: '°C' } })).toEqual('_');
    expect(SegmentFormatter({ value: undefined, colDef: { entry: 'a', displayUnit: null } })).toEqual('_');
    expect(SegmentFormatter({ value: {}, colDef: { entry: 'a', displayUnit: null } })).toEqual('_');
    expect(GroupCellRenderer({ value: undefined })).toEqual('_');
    expect(cellDataTypes.equivalent.valueFormatter({ value: {} })).toEqual('_');
    expect(cellDataTypes.yield.valueFormatter({ value: undefined })).toEqual('_');
  });

  it('renders missing analyses', () => {
    expect(() => shallow(<AnalysesCellRenderer value={null} />)).not.toThrow();
  });

  it('shows the overlay of a material without aux or with a string coefficient', () => {
    expect(() => shallow(<MaterialOverlay value={undefined} />)).not.toThrow();
    expect(() => shallow(<MaterialOverlay value={{ aux: null }} />)).not.toThrow();
    expect(() => shallow(
      <MaterialOverlay value={{ aux: { coefficient: '2', molecularWeight: '18.0' } }} />
    )).not.toThrow();
  });

  it('links an analysis to rows whose analyses are not a list', () => {
    const reaction = Reaction.buildEmpty(1);
    reaction.variations = [{ id: 1, metadata: { analyses: 7 } }, { id: 2, metadata: {} }];
    expect(() => shallow(<AnalysisVariationLink reaction={reaction} analysisID="7" />)).not.toThrow();
  });

  it('updates rows whose material has no aux or no material type', () => {
    const variations = [{ id: 1, startingMaterials: { 5: { aux: null } } }, { id: 2 }];
    const materials = { startingMaterials: [{ id: 5 }], reactants: [], products: [], solvents: [] };
    expect(() => updateVariationsOnAuxChange(variations, materials, false, null)).not.toThrow();
  });
});
