import expect from 'expect';
import sinon from 'sinon';
// Initialize the existing circular model imports before loading actions.
import 'src/stores/mobx/RootStore';
import alt from 'src/stores/alt/alt';
import ElementActions from 'src/stores/alt/actions/ElementActions';
import ComponentsFetcher from 'src/fetchers/ComponentsFetcher';
import SamplesFetcher from 'src/fetchers/SamplesFetcher';
import Component from 'src/models/Component';

describe('ElementActions.updateSampleForReaction', () => {
  let saveComponents;
  let updateSample;
  let savedSample;
  let reaction;

  const buildSample = (sampleType) => ({
    components: [{ name: 'component' }],
    isMixture: () => sampleType === 'Mixture',
    isHierarchicalMaterial: () => sampleType === 'HierarchicalMaterial',
  });

  beforeEach(() => {
    sinon.stub(alt, 'dispatch');
    saveComponents = sinon.stub(ComponentsFetcher, 'saveOrUpdateComponents').resolves([{ id: 7 }]);
    savedSample = { initialComponents: sinon.stub() };
    updateSample = sinon.stub(SamplesFetcher, 'update').resolves(savedSample);
    sinon.stub(Component, 'refreshFromApi').returns(['refreshed']);
    reaction = { updateMaterial: sinon.stub() };
  });

  afterEach(() => sinon.restore());

  ['Mixture', 'HierarchicalMaterial'].forEach((sampleType) => {
    it(`saves the components of a ${sampleType} sample edited inside a reaction`, async () => {
      const sample = buildSample(sampleType);

      await ElementActions.updateSampleForReaction(sample, reaction);

      sinon.assert.calledOnceWithExactly(saveComponents, sample, sample.components);
      // The sample is saved first, so the components are checked against its new type.
      sinon.assert.callOrder(updateSample, saveComponents);
      sinon.assert.calledOnceWithExactly(savedSample.initialComponents, ['refreshed']);
      sinon.assert.calledOnceWithExactly(reaction.updateMaterial, savedSample);
    });
  });

  it('does not save components for a single-molecule sample', async () => {
    const sample = buildSample('Micromolecule');

    await ElementActions.updateSampleForReaction(sample, reaction);

    sinon.assert.notCalled(saveComponents);
    sinon.assert.notCalled(savedSample.initialComponents);
    sinon.assert.calledOnceWithExactly(reaction.updateMaterial, savedSample);
    expect(reaction.changed).toBe(true);
  });
});
