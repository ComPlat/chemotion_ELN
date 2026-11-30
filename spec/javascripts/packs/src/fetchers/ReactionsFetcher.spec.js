/* global describe, it, beforeEach, afterEach */
import expect from 'expect';
import sinon from 'sinon';
import ApiClient from 'src/api_clients/ChemotionApiClient';
import ReactionsFetcher from 'src/fetchers/ReactionsFetcher';
import Reaction from 'src/models/Reaction';
import GasPhaseReactionActions from 'src/stores/alt/actions/GasPhaseReactionActions';
import WeightPercentageReactionActions from 'src/stores/alt/actions/WeightPercentageReactionActions';
// Runtime dependencies are installed in the repository root.
/* eslint-disable import/no-extraneous-dependencies */
import AttachmentFetcher from 'src/fetchers/AttachmentFetcher';
import GenericElsFetcher from 'src/fetchers/GenericElsFetcher';
import alt from 'src/stores/alt/alt';
/* eslint-enable import/no-extraneous-dependencies */

describe('ReactionsFetcher reaction save preservation', () => {
  let sandbox;
  let reaction;
  let put;
  let getStore;

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    reaction = { id: 17, products: [], serialize: () => ({ id: 17, materials: { products: [] } }) };
    sandbox.stub(AttachmentFetcher, 'uploadNewAttachmentsForContainer').resolves();
    sandbox.stub(GenericElsFetcher, 'uploadGenericFiles').resolves();
    sandbox.stub(ReactionsFetcher, 'updateAnnotationsInReaction').resolves();
    sandbox.stub(ReactionsFetcher, 'reactionElement').returns(reaction);
    put = sandbox.stub(ApiClient, 'putJson').resolves({});
    getStore = sandbox.stub(alt, 'getStore').throws(new Error('Unexpected store lookup'));
  });

  afterEach(() => { sandbox.restore(); });

  it('builds the payload from explicit IDs without consulting open tabs', () => {
    const ids = Object.freeze([42, 43]);
    expect(ReactionsFetcher.reactionSavePayload(reaction, ids)).toEqual({
      id: 17, materials: { products: [] }, preserve_removed_sample_ids: [42, 43],
    });
    expect(ReactionsFetcher.reactionSavePayload(reaction).preserve_removed_sample_ids).toEqual([]);
    sinon.assert.notCalled(getStore);
  });

  it('sends the supplied preservation IDs in the reaction update request', async () => {
    const saved = await ReactionsFetcher.update(reaction, [42]);

    sinon.assert.calledOnceWithExactly(put, '/api/v1/reactions/17', { body: {
      id: 17, materials: { products: [] }, preserve_removed_sample_ids: [42],
    } });
    expect(saved).toBe(reaction);
    sinon.assert.notCalled(getStore);
  });

  it('defaults to no preserved samples when called without IDs', async () => {
    await ReactionsFetcher.update(reaction);

    expect(put.firstCall.args[1].body.preserve_removed_sample_ids).toEqual([]);
    sinon.assert.notCalled(getStore);
  });
});

describe('ReactionsFetcher first-save source identity', () => {
  let sandbox;
  let source;
  let saved;
  let response;
  let decode;
  let post;

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    source = Reaction.buildEmpty(5);
    const { materials, ...attributes } = source.serialize();
    response = {
      reaction: { ...attributes, ...materials, id: 17, is_new: false },
      material_id_map: { 'temporary-mixture': { id: 42, component_ids: { 'temporary-component': 71 } } },
    };
    saved = ReactionsFetcher.reactionElement(response, 17, { updateStores: false });
    decode = sandbox.stub(ReactionsFetcher, 'reactionElement').returns(saved);
    sandbox.stub(AttachmentFetcher, 'uploadNewAttachmentsForContainer').resolves();
    sandbox.stub(GenericElsFetcher, 'uploadGenericFiles').resolves();
    sandbox.stub(ReactionsFetcher, 'updateAnnotationsInReaction').resolves();
    post = sandbox.stub(ApiClient, 'postJson').resolves(response);
    sandbox.stub(ApiClient, 'putJson').resolves(response);
    sandbox.stub(ApiClient, 'getJson').resolves(response);
  });

  afterEach(() => { sandbox.restore(); });

  it('returns the saved reaction with its temporary source ID and existing material map', async () => {
    const sourceId = source.id;

    const result = await ReactionsFetcher.create(source);

    expect(result).toBe(saved);
    expect(result).toBeInstanceOf(Reaction);
    expect(result.id).toBe(17);
    expect(result._mixtureSourceReactionId).toBe(sourceId);
    expect(result._mixtureMaterialIdMap).toEqual(response.material_id_map);
    expect(source.id).toBe(sourceId);
    expect(source._mixtureSourceReactionId).toBeUndefined();
    sinon.assert.calledOnceWithExactly(decode, response, 17);
  });

  it('keeps the source ID out of serialization and checksums without marking the reaction dirty', async () => {
    const checksum = saved.checksum();

    const result = await ReactionsFetcher.create(source);

    expect(result._mixtureSourceReactionId).toBe(source.id);
    expect(Object.keys(result)).not.toContain('_mixtureSourceReactionId');
    expect(result.serialize()._mixtureSourceReactionId).toBeUndefined();
    expect(JSON.parse(JSON.stringify(result))._mixtureSourceReactionId).toBeUndefined();
    expect(result.checksum()).toBe(checksum);
    expect(result.isPendingToSave).toBe(false);
  });

  ['fetch', 'update'].forEach((operation) => {
    it(`does not attach first-save source metadata during a normal ${operation}`, async () => {
      const result = operation === 'fetch'
        ? await ReactionsFetcher.fetchById(saved.id) : await ReactionsFetcher.update(saved);

      expect(result).toBe(saved);
      expect(result._mixtureSourceReactionId).toBeUndefined();
    });
  });

  it('leaves the source reaction untouched when Create fails', async () => {
    const failure = new Error('Create failed');
    const checksum = source.checksum();
    post.rejects(failure);

    await expect(ReactionsFetcher.create(source)).rejects.toBe(failure);

    expect(source._mixtureSourceReactionId).toBeUndefined();
    expect(source.isNew).toBe(true);
    expect(source.checksum()).toBe(checksum);
    sinon.assert.notCalled(decode);
  });
});

describe('ReactionsFetcher background context loading', () => {
  let sandbox;
  let actions;

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    sandbox.stub(ApiClient, 'getJson').resolves({ reaction: {
      id: 17, type: 'reaction', starting_materials: [], reactants: [], products: [], solvents: [],
    } });
    sandbox.stub(Reaction.prototype, 'findReactionVesselSizeCatalystMaterialValues')
      .returns({ vesselSize: 0.05, catalystMoles: 0.002 });
    sandbox.stub(Reaction.prototype, 'findWeightPercentageReferenceMaterial')
      .returns({ weightPercentageReference: 42, targetAmount: 5 });
    actions = [
      sandbox.stub(GasPhaseReactionActions, 'setReactionVesselSize'),
      sandbox.stub(GasPhaseReactionActions, 'setCatalystReferenceMole'),
      sandbox.stub(WeightPercentageReactionActions, 'setWeightPercentageReference'),
      sandbox.stub(WeightPercentageReactionActions, 'setTargetAmountWeightPercentageReference'),
    ];
  });

  afterEach(() => { sandbox.restore(); });

  it('loads context without changing active reaction stores', async () => {
    const reaction = await ReactionsFetcher.fetchById(17, { updateStores: false });

    expect(reaction).toBeInstanceOf(Reaction);
    expect(reaction.id).toBe(17);
    actions.forEach((action) => sinon.assert.notCalled(action));
  });

  it('still initializes stores when opening a reaction normally', async () => {
    await ReactionsFetcher.fetchById(17);

    [0.05, 0.002, 42, 5].forEach((value, index) => {
      sinon.assert.calledOnceWithExactly(actions[index], value);
    });
  });
});
