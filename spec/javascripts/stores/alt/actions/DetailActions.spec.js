import expect from 'expect';
import sinon from 'sinon';
// Initialize the existing circular model imports before loading actions.
import 'src/stores/mobx/RootStore';
import alt from 'src/stores/alt/alt';
import DetailActions from 'src/stores/alt/actions/DetailActions';
import MoleculesFetcher from 'src/fetchers/MoleculesFetcher';

describe('DetailActions molecule-name lookup', () => {
  let fetchNames;
  let dispatch;

  beforeEach(() => {
    fetchNames = sinon.stub(MoleculesFetcher, 'updateNames').resolves([]);
    dispatch = sinon.stub(alt, 'dispatch');
  });

  afterEach(() => sinon.restore());

  [null, undefined, {}, { id: '_none_' }].forEach((molecule) => {
    it(`skips name lookup for ${JSON.stringify(molecule)} without throwing`, () => {
      const sample = { molecule, molecule_name: null };

      expect(() => DetailActions.updateMoleculeNames(sample)).not.toThrow();

      sinon.assert.notCalled(fetchNames);
      expect(sample.molecule_name).toBe(null);
      expect(sample.molecule_names).toBeUndefined();
    });
  });

  ['', 'Custom name'].forEach((newName) => {
    it(`loads names for a resolved molecule with new name ${JSON.stringify(newName)}`, async () => {
      const sample = { molecule: { id: 42 }, molecule_name: null };
      const names = [{ label: 'Benzene', value: 5 }];
      if (newName) names.push({ label: newName, value: 6 });
      fetchNames.resolves(names);

      DetailActions.updateMoleculeNames(sample, newName);
      await fetchNames.firstCall.returnValue;

      sinon.assert.calledOnceWithExactly(fetchNames, 42, newName);
      expect(sample.molecule_names).toBe(names);
      expect(sample.molecule_name).toBe(newName ? names[1] : null);
      sinon.assert.calledOnce(dispatch);
      expect(dispatch.firstCall.args[1]).toBe(sample);
    });
  });
});
