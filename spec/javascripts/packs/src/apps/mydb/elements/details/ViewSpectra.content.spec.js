/* global describe, it */
import expect from 'expect';
import ViewSpectra from 'src/apps/mydb/elements/details/ViewSpectra';

// ContainerEntity leaves content out of an analysis's extended_metadata when none is stored (an analysis saved
// through PUT /containers, or an older or imported one). The spectra editor reads and writes its ops.
describe('ViewSpectra with an analysis without content', () => {
  const analysis = () => ({ id: 11, extended_metadata: { kind: 'NMR' } });
  const self = (ai) => ({
    props: { sample: { analysesContainers: () => [{ id: 1, children: [ai] }] } },
    state: { spcInfos: [{ idx: 0, idAe: 1, idAi: 11 }], spcIdx: 0 },
  });

  it('describes its ops as empty', () => {
    expect(ViewSpectra.prototype.getQDescVal.call(self(analysis()))).toEqual([]);
  });

  it('writes a changed description into it', () => {
    const ai = analysis();
    ViewSpectra.prototype.onSpectraDescriptionChanged.call(self(ai), { ops: [{ insert: 'peaks\n' }] });
    expect(ai.extended_metadata.content.ops).toEqual([{ insert: 'peaks\n' }]);
  });
});
