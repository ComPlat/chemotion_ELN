/* global describe, it */
import expect from 'expect';
import Wellplate from 'src/models/Wellplate';
import ResearchPlan from 'src/models/ResearchPlan';
import EmbeddedWellplate from 'src/apps/mydb/elements/details/researchPlans/wellplatesTab/EmbeddedWellplate';

describe('EmbeddedWellplate (incomplete records)', () => {
  // create_wellplate (MCP) creates its wells with readouts: [] whatever readout_titles it is given,
  // and a well the ELN or assign_wells builds keeps the one-entry column default.
  it('reads the readout cells of a well with fewer readouts than titles', () => {
    const wellplate = new Wellplate({
      id: 4, type: 'wellplate', name: 'P', short_label: 'P-1', width: 1, height: 1,
      readout_titles: ['Yield', 'Purity'],
      wells: [{ id: 1, type: 'well', position: { x: 1, y: 1 }, readouts: [], label: 'Molecular structure' }],
    });
    const component = new EmbeddedWellplate({
      researchPlan: new ResearchPlan({ id: 2 }), wellplate, wellplateIndex: 0,
      importWellplate: () => {}, deleteWellplate: () => {},
    });
    const grid = component.renderWellplateMain(wellplate).props.children;
    const readoutColumns = grid.props.columnDefs.filter((column) => column.valueGetter);
    expect(readoutColumns.length).toEqual(4);
    readoutColumns.forEach((column) => {
      expect(() => column.valueGetter({ data: wellplate.wells[0] })).not.toThrow();
    });
  });
});
