import expect from 'expect';
import sinon from 'sinon';
// Initialize the existing circular model imports before loading ElementStore.
import 'src/stores/mobx/RootStore';
import ElementStore from 'src/stores/alt/stores/ElementStore';
import UserActions from 'src/stores/alt/actions/UserActions';
import Container from 'src/models/Container';
import ComponentsFetcher from 'src/fetchers/ComponentsFetcher';

describe('ElementStore ontology refreshes', () => {
  let fetchBao;
  let fetchChmo;
  let fetchRxno;
  let context;

  beforeEach(() => {
    fetchBao = sinon.stub(UserActions, 'fetchOlsBao');
    fetchChmo = sinon.stub(UserActions, 'fetchOlsChmo');
    fetchRxno = sinon.stub(UserActions, 'fetchOlsRxno');
    sinon.stub(UserActions, 'fetchCurrentUser');
    context = {
      handleRefreshElements: sinon.stub(),
      navigateToNewElement: sinon.stub(),
      handleUpdateScreen: sinon.stub(),
      handleUpdateWellplate: sinon.stub(),
      handleUpdateWellplateAttaches: sinon.stub(),
    };
  });

  afterEach(() => sinon.restore());

  const callers = [
    ['creating a sample', 'sample', 'handleCreateSample'],
    ['creating a reaction', 'reaction', 'handleCreateReaction'],
    ['creating a screen', 'screen', 'handleCreateScreen'],
    ['creating a wellplate', 'wellplate', 'handleCreateWellplate'],
    ['adding a research plan to a screen', 'screen', 'handleAddResearchPlanToScreen'],
    ['updating a sample', 'sample', 'handleUpdateElement'],
    ['updating a reaction', 'reaction', 'handleUpdateElement'],
    ['updating a screen', 'screen', 'handleUpdateElement'],
    ['updating a wellplate', 'wellplate', 'handleUpdateElement'],
  ];

  callers.forEach(([description, type, handler]) => {
    describe(description, () => {
      const save = (container) => {
        const element = { type, container, isMixture: () => false };
        const payload = handler === 'handleCreateSample' ? { element, closeView: true } : element;
        ElementStore.StoreModel.prototype[handler].call(context, payload);
      };

      it('refreshes BAO when any analysis has a BAO kind', () => {
        const container = Container.init();
        container.children[0].children.push(
          Container.buildAnalysis('CHMO:0000593 | NMR'),
          Container.buildAnalysis(' BAO:0180024 | Cuffdiff'),
        );

        save(container);

        sinon.assert.calledOnce(fetchBao);
        sinon.assert.calledOnce(fetchChmo);
        expect(fetchRxno.callCount).toBe(type === 'reaction' ? 1 : 0);
      });

      it('skips BAO for CHMO-only analyses and retains the other refreshes', () => {
        const container = Container.init();
        container.children[0].children.push(Container.buildAnalysis('CHMO:0000593 | NMR'));

        save(container);

        sinon.assert.notCalled(fetchBao);
        sinon.assert.calledOnce(fetchChmo);
        expect(fetchRxno.callCount).toBe(type === 'reaction' ? 1 : 0);
      });
    });
  });

  const missingData = [
    ['missing container', undefined],
    ['missing root children', {}],
    ['empty root', { children: [] }],
    ['missing group children', { children: [{ container_type: 'analyses' }] }],
    ['empty analysis group', { children: [{ container_type: 'analyses', children: [] }] }],
    ['missing analysis metadata', {
      children: [{ container_type: 'analyses', children: [{ container_type: 'analysis' }] }],
    }],
    ['missing analysis kind', {
      children: [{ container_type: 'analyses', children: [{ container_type: 'analysis', extended_metadata: {} }] }],
    }],
  ];

  missingData.forEach(([description, container]) => {
    it(`skips BAO safely with ${description}`, () => {
      ElementStore.StoreModel.prototype.handleUpdateElement.call(context, { type: 'sample', container });

      sinon.assert.notCalled(fetchBao);
      sinon.assert.calledOnce(fetchChmo);
    });
  });
});

describe('ElementStore handleFetchSampleById', () => {
  const handler = ElementStore.StoreModel.prototype.handleFetchSampleById;
  let context;
  let resolveComponents;

  const buildSample = (sampleType, id = 2) => ({
    id,
    _checksum: `checksum-${id}`,
    isMixture: () => sampleType === 'Mixture',
    isHierarchicalMaterial: () => sampleType === 'HierarchicalMaterial',
    initialComponents: sinon.stub().resolves(),
  });

  // Lets the fetch promise chain (then → await initialComponents) settle.
  const flushPromises = () => new Promise((resolve) => { setTimeout(resolve, 0); });

  beforeEach(() => {
    sinon.stub(ComponentsFetcher, 'fetchComponentsBySampleId').callsFake(
      () => new Promise((resolve) => { resolveComponents = resolve; })
    );
    context = {
      state: { currentElement: { id: 1, _checksum: 'checksum-1', type: 'reaction' } },
      changeCurrentElement: sinon.spy(function changeCurrentElement(element) {
        this.state.currentElement = element;
      }),
    };
  });

  afterEach(() => sinon.restore());

  ['Mixture', 'HierarchicalMaterial'].forEach((sampleType) => {
    describe(`for a ${sampleType} sample`, () => {
      it('opens it right away while another element is open', () => {
        const sample = buildSample(sampleType);

        handler.call(context, sample);

        sinon.assert.calledOnceWithExactly(context.changeCurrentElement, sample);
        expect(context.state.currentElement).toBe(sample);
      });

      it('re-renders it once its components have loaded', async () => {
        const sample = buildSample(sampleType);

        handler.call(context, sample);
        resolveComponents([]);
        await flushPromises();

        sinon.assert.calledOnce(sample.initialComponents);
        sinon.assert.calledTwice(context.changeCurrentElement);
        expect(context.changeCurrentElement.secondCall.args[0]).toBe(sample);
      });

      it('does not take over when the user opened something else while components were loading', async () => {
        const sample = buildSample(sampleType);
        const openedMeanwhile = { id: sample.id, _checksum: 'other', type: 'reaction' };

        handler.call(context, sample);
        context.state.currentElement = openedMeanwhile;
        resolveComponents([]);
        await flushPromises();

        sinon.assert.calledOnce(context.changeCurrentElement);
        expect(context.state.currentElement).toBe(openedMeanwhile);
      });
    });
  });

  it('opens a single-molecule sample without fetching components', () => {
    const sample = buildSample('Micromolecule');

    handler.call(context, sample);

    sinon.assert.notCalled(ComponentsFetcher.fetchComponentsBySampleId);
    sinon.assert.calledOnceWithExactly(context.changeCurrentElement, sample);
  });
});
