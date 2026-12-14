/* global describe, it */
import expect from 'expect';
import { BuildSpcInfos, BuildSpcInfosForNMRDisplayer, JcampIds } from 'src/utilities/SpectraHelper';
import Sample from 'src/models/Sample';

// The analyses API stores the children of an analysis with the container type the client sends, and
// ContainerEntity sends attachments only for a container of type dataset. Every analysis header reads them.
describe('SpectraHelper with an analysis whose child is not a dataset', () => {
  const analysis = {
    id: 3,
    container_type: 'analysis',
    extended_metadata: { kind: 'CHMO:0000593 | 1H nuclear magnetic resonance spectroscopy (1H NMR)' },
    children: [
      { id: 4, container_type: '', name: 'folder', children: [] },
      {
        id: 5,
        container_type: 'dataset',
        attachments: [{ id: 6, filename: 'nmr.jdx', aasm_state: 'peaked' }],
      },
    ],
  };
  const sample = new Sample({
    id: 1,
    short_label: 'S-1',
    container: { id: 1, container_type: 'root', children: [{ id: 2, container_type: 'analyses', children: [analysis] }] },
  });

  it('reads the attachments of the datasets', () => {
    expect(JcampIds(analysis).orig).toEqual([6]);
    expect(BuildSpcInfos(sample, analysis).map((spc) => spc.idx)).toEqual([6]);
    expect(BuildSpcInfosForNMRDisplayer(sample, analysis).map((spc) => spc.idx)).toEqual([6]);
  });
});
