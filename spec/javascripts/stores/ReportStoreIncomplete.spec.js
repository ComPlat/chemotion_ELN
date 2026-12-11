/* global describe, it */
import expect from 'expect';
import ReportStore from 'src/stores/alt/stores/ReportStore';

// POST /samples saves a sample without molecule (molecule_id NULL) when it has neither molfile nor molecule_id,
// and a container as sent ({} makes a root container without an analyses child). The report collects the
// products of the selected reactions and their analyses.
describe('ReportStore with products without molecule or analyses container', () => {
  const store = ReportStore.StoreModel.prototype;
  const product = (attrs) => ({ id: 3, showedName: () => 'P', ...attrs });
  const analysesContainer = {
    children: [{
      container_type: 'analyses',
      children: [{
        extended_metadata: { report: true, kind: 'NMR' },
        children: [{ attachments: [{ id: 9 }] }],
      }],
    }],
  };

  it('collects the attachments of a product without molecule', () => {
    const reaction = { type: 'reaction', role: '', products: [product({ molecule: null, container: analysesContainer })] };
    const [prd] = store.extractPrdsAtts.call(store, reaction);
    expect(prd.atts.map(({ id }) => id)).toEqual([9]);
    expect(prd.molId).toBe(undefined);
  });

  it('collects no attachments of a product without container or analyses container', () => {
    expect(store.extractAtts.call(store, product({ container: null }))).toEqual([]);
    expect(store.extractAtts.call(store, product({ container: { children: [] } }))).toEqual([]);
  });

  it('leaves materials without molecule out of the mass spectrometry list', () => {
    const reaction = {
      type: 'reaction',
      role: '',
      starting_materials: [{ molecule: null }],
      reactants: [],
      products: [{ molecule: { id: 4, svgPath: 'a.svg', sum_formular: 'C', iupac_name: 'c' } }],
    };
    expect(store.msMolFromSelected.call(store, [reaction]).map(({ id }) => id)).toEqual([4]);
  });
});
