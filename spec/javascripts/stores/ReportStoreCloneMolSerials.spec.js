/* global describe, it */
import expect from 'expect';
import ReportStore from 'src/stores/alt/stores/ReportStore';
import { UserSerial } from 'src/utilities/ReportHelper';

// POST /reports takes molSerials as a list of any hashes and stores them; a clone of the archive puts them back
// into the report, whose serials tab and previews read each entry's molecule.
describe('ReportStore#handleClone with stored molecule serials without molecule', () => {
  const clone = (molSerials) => {
    const self = Object.assign(Object.create(ReportStore.StoreModel.prototype), {
      updMolSerials: () => [{ mol: { id: 1 }, value: '' }],
      setState(state) { this.state = state; },
    });
    const settings = {};
    ReportStore.StoreModel.prototype.handleClone.call(self, {
      objs: [],
      defaultObjTags: { sampleIds: [], reactionIds: [] },
      archive: {
        template: 'standard',
        objects: [],
        sample_settings: settings,
        reaction_settings: settings,
        si_reaction_settings: settings,
        configs: settings,
        mol_serials: molSerials,
      },
    });
    return self.state.selMolSerials;
  };

  [[{}], [{ mol: null, value: '1a' }], [null]].forEach((molSerials) => {
    it(`clones a report whose molecule serials are ${JSON.stringify(molSerials)}`, () => {
      const selMolSerials = clone(molSerials);

      expect(() => UserSerial({ id: 1 }, selMolSerials)).not.toThrow();
      selMolSerials.forEach((ms) => expect(ms.mol).toBeTruthy());
    });
  });

  it('clones the molecule serials of a report', () => {
    const molSerials = [{ mol: { id: 1, svgPath: 'a.svg' }, value: '1a' }];

    expect(clone(molSerials)).toEqual(molSerials);
    expect(UserSerial({ id: 1 }, clone(molSerials))).toBe('1a');
  });
});
