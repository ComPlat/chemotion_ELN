import expect from 'expect';
import sinon from 'sinon';
// Initialize the existing circular model imports before loading ElementStore.
import 'src/stores/mobx/RootStore';
import ElementStore from 'src/stores/alt/stores/ElementStore';
import UserActions from 'src/stores/alt/actions/UserActions';
import DetailActions from 'src/stores/alt/actions/DetailActions';
import ElementActions from 'src/stores/alt/actions/ElementActions';
import Container from 'src/models/Container';
import * as routesUtils from 'src/utilities/routesUtils';

describe('ElementStore tab selection after closing', () => {
  let previousState;
  const first = { id: 1, type: 'sample' };
  const second = { id: 2, type: 'sample' };
  const sample = { id: 3, type: 'sample' };
  const reaction = { id: 1, type: 'reaction' };
  const sbmm = { id: 4, type: 'sequence_based_macromolecule_sample', belongTo: reaction };

  const openTabs = (selecteds, activeKey) => {
    Object.assign(ElementStore.state, { selecteds, activeKey, currentElement: selecteds[activeKey] });
  };

  beforeEach(() => {
    previousState = { ...ElementStore.state };
    sinon.stub(routesUtils, 'aviatorNavigation');
  });

  afterEach(() => {
    sinon.restore();
    Object.assign(ElementStore.state, previousState);
  });

  it('keeps the selected tab when a sample closes after the user switches away', () => {
    openTabs([first, second, sample], 2);
    DetailActions.select(1);

    DetailActions.close(sample, true);

    expect(ElementStore.state.selecteds).toEqual([first, second]);
    expect(ElementStore.state.currentElement).toBe(second);
    expect(ElementStore.state.activeKey).toBe(1);
  });

  it('adjusts the selected index when an inactive tab to its left closes', () => {
    openTabs([first, second, sample], 2);

    DetailActions.close(first, true);

    expect(ElementStore.state.selecteds).toEqual([second, sample]);
    expect(ElementStore.state.currentElement).toBe(sample);
    expect(ElementStore.state.activeKey).toBe(1);
  });

  it('keeps the selected tab when the closing tab is already absent', () => {
    openTabs([first, second], 1);

    DetailActions.close(sample, true);

    expect(ElementStore.state.selecteds).toEqual([first, second]);
    expect(ElementStore.state.currentElement).toBe(second);
    expect(ElementStore.state.activeKey).toBe(1);
  });

  it('selects the left tab when the active sample closes', () => {
    openTabs([first, second, sample], 2);

    DetailActions.close(sample, true);

    expect(ElementStore.state.currentElement).toBe(second);
    expect(ElementStore.state.activeKey).toBe(1);
  });

  it('selects the next tab when the first active tab closes', () => {
    openTabs([first, second, sample], 0);

    DetailActions.close(first, true);

    expect(ElementStore.state.currentElement).toBe(second);
    expect(ElementStore.state.activeKey).toBe(0);
  });

  it('clears the selection when the last tab closes', () => {
    openTabs([sample], 0);

    DetailActions.close(sample, true);

    expect(ElementStore.state.selecteds).toEqual([]);
    expect(ElementStore.state.currentElement).toBe(null);
  });

  it('returns to the originating reaction when the active SBMM tab closes', () => {
    openTabs([reaction, first, sbmm], 2);

    DetailActions.close(sbmm, true);

    expect(ElementStore.state.currentElement).toBe(reaction);
    expect(ElementStore.state.activeKey).toBe(0);
  });

  it('preserves the selected tab when an inactive SBMM tab closes', () => {
    openTabs([reaction, first, sbmm], 1);

    DetailActions.close(sbmm, true);

    expect(ElementStore.state.currentElement).toBe(first);
    expect(ElementStore.state.activeKey).toBe(1);
  });

  it('returns to the originating reaction when an active ordinary sample closes', () => {
    const reactionSample = { ...sample, belongTo: reaction };
    const otherReaction = { id: 2, type: 'reaction' };
    openTabs([otherReaction, reaction, second, reactionSample], 3);

    DetailActions.close(reactionSample, true);

    expect(ElementStore.state.currentElement).toBe(reaction);
    expect(ElementStore.state.activeKey).toBe(1);
  });

  it('preserves the selected tab when an inactive ordinary reaction sample closes', () => {
    const reactionSample = { ...sample, belongTo: reaction };
    openTabs([reaction, first, reactionSample], 1);

    DetailActions.close(reactionSample, true);

    expect(ElementStore.state.currentElement).toBe(first);
    expect(ElementStore.state.activeKey).toBe(1);
  });

  it('uses the left tab when the originating reaction is no longer open', () => {
    const reactionSample = { ...sample, belongTo: reaction };
    openTabs([first, second, reactionSample], 2);

    DetailActions.close(reactionSample, true);

    expect(ElementStore.state.selecteds).toEqual([first, second]);
    expect(ElementStore.state.currentElement).toBe(second);
    expect(ElementStore.state.activeKey).toBe(1);
  });

  describe('a reaction sample Save and Close response', () => {
    let context;

    beforeEach(() => {
      sinon.stub(ElementActions, 'handleSvgReactionChange');
      context = Object.create(ElementStore.StoreModel.prototype);
      context.state = ElementStore.state;
      context.handleUpdateElement = sinon.stub();
    });

    const finishSave = () => {
      const savedSample = { ...sample };
      context.handleUpdateSampleForReaction({
        reaction, sample: savedSample, closeView: true,
      });
      expect(savedSample.belongTo).toBe(reaction);
      sinon.assert.calledOnceWithExactly(context.handleUpdateElement, savedSample);
    };

    it('returns to the open reaction while the saved sample is still active', () => {
      openTabs([reaction, second, sample], 2);

      finishSave();

      expect(ElementStore.state.currentElement).toBe(reaction);
      expect(ElementStore.state.activeKey).toBe(0);
      expect(ElementStore.state.selecteds).toEqual([reaction, second, sample]);
    });

    it('keeps the selected tab when the user switches away before the response', () => {
      openTabs([reaction, second, sample], 2);
      DetailActions.select(1);

      finishSave();

      expect(ElementStore.state.currentElement).toBe(second);
      expect(ElementStore.state.activeKey).toBe(1);
      expect(ElementStore.state.selecteds).toEqual([reaction, second, sample]);
    });

    it('does not reopen the reaction when it closes before the response', () => {
      openTabs([reaction, second, sample], 2);
      DetailActions.close(reaction, true);

      finishSave();

      expect(ElementStore.state.currentElement).toBe(sample);
      expect(ElementStore.state.activeKey).toBe(1);
      expect(ElementStore.state.selecteds).toEqual([second, sample]);
    });

    it('keeps the selected tab when the saved sample closes before the response', () => {
      openTabs([reaction, second, sample], 2);
      DetailActions.select(1);
      DetailActions.close(sample, true);

      finishSave();

      expect(ElementStore.state.currentElement).toBe(second);
      expect(ElementStore.state.activeKey).toBe(1);
      expect(ElementStore.state.selecteds).toEqual([reaction, second]);
    });

    it('keeps all tabs closed when both sample and reaction close before the response', () => {
      openTabs([reaction, sample], 1);
      DetailActions.close(sample, true);
      DetailActions.close(reaction, true);

      finishSave();

      expect(ElementStore.state.currentElement).toBe(null);
      expect(ElementStore.state.selecteds).toEqual([]);
    });
  });
});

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
