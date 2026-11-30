import ApiClient from 'src/api_clients/ChemotionApiClient';
import { Map } from 'immutable';

import Reaction from 'src/models/Reaction';
import AttachmentFetcher from 'src/fetchers/AttachmentFetcher';
import AnnotationsFetcher from 'src/fetchers/AnnotationsFetcher';
import Literature from 'src/models/Literature';
import GenericElsFetcher from 'src/fetchers/GenericElsFetcher';
import UserStore from 'src/stores/alt/stores/UserStore';
import GasPhaseReactionActions from 'src/stores/alt/actions/GasPhaseReactionActions';
import WeightPercentageReactionActions from 'src/stores/alt/actions/WeightPercentageReactionActions';
import { preparedCollectionParams } from 'src/utilities/FetcherHelper';

export default class ReactionsFetcher {
  static fetchByCollectionId(id, params = {}) {
    const sortParams = this.reactionSortParams();
    const updatedParams = { ...params, ...sortParams };

    return ApiClient.getJson(`/api/v1/reactions?${preparedCollectionParams(id, updatedParams)}`, {
      handleResponseSuccess: (response) => response.json()
        .then((json) => ({
          elements: json.reactions.map((reaction) => new Reaction(reaction).recordPersistedMaterials()),
          totalElements: parseInt(response.headers.get('X-Total'), 10),
          page: parseInt(response.headers.get('X-Page'), 10),
          pages: parseInt(response.headers.get('X-Total-Pages'), 10),
          perPage: parseInt(response.headers.get('X-Per-Page'), 10)
        })),
    });
  }

  static reactionSortParams() {
    const userState = UserStore.getState();
    const filters = userState?.profile?.data?.filters || {};
    if (!filters.reaction) return { sort_column: 'created_at', sort_direction: 'DESC' };

    const { sort = false, direction = 'DESC' } = filters.reaction;
    const group = filters.reaction.group || 'created_at';
    let sortColumn = 'updated_at';
    if (group === 'none' && sort) {
      sortColumn = 'created_at';
    } else if (sort && group) {
      sortColumn = group;
    }

    return { sort_column: sortColumn, sort_direction: direction };
  }

  static fetchById(id, options = {}) {
    return ApiClient.getJson(`/api/v1/reactions/${id}`)
      .then((json) => this.reactionElement(json, id, options));
  }

  static findByShortLabel(shortLabel) {
    return ApiClient.getJson(`/api/v1/reactions/findByShortLabel/${shortLabel}`);
  }

  static create(reaction) {
    const sourceReactionId = reaction.id;
    const tasks = [
      AttachmentFetcher.uploadNewAttachmentsForContainer(reaction.container),
      ...reaction.products.map((prod) => AttachmentFetcher.uploadNewAttachmentsForContainer(prod.container)),
    ];

    return Promise.all(tasks)
      .then(() => ApiClient.postJson('/api/v1/reactions', { body: reaction.serialize() }))
      .then((json) => {
        const { id } = json.reaction;
        return GenericElsFetcher.uploadGenericFiles(reaction, id, 'Reaction')
          .then(() => this.updateAnnotationsInReaction(reaction))
          .then(() => {
            const savedReaction = this.reactionElement(json, id);
            Object.defineProperty(savedReaction, '_mixtureSourceReactionId', { value: sourceReactionId });
            return savedReaction;
          });
      });
  }

  // Callers must pass IDs of open removed mixture drafts whose samples should survive this save.
  static update(reaction, preserveRemovedSampleIds = []) {
    const tasks = [
      AttachmentFetcher.uploadNewAttachmentsForContainer(reaction.container),
      ...reaction.products.map((prod) => AttachmentFetcher.uploadNewAttachmentsForContainer(prod.container)),
      GenericElsFetcher.uploadGenericFiles(reaction, reaction.id, 'Reaction'),
    ];

    return Promise.all(tasks)
      .then(() => this.updateAnnotationsInReaction(reaction))
      .then(() => ApiClient.putJson(`/api/v1/reactions/${reaction.id}`, {
        body: this.reactionSavePayload(reaction, preserveRemovedSampleIds),
      }))
      .then((json) => this.reactionElement(json, reaction.id));
  }

  static reactionSavePayload(reaction, preserveRemovedSampleIds = []) {
    return { ...reaction.serialize(), preserve_removed_sample_ids: [...preserveRemovedSampleIds] };
  }

  static updateAnnotationsInReaction(reaction) {
    const tasks = [
      AnnotationsFetcher.updateAnnotationsInContainer(reaction),
      ...reaction.products.map((e) => AnnotationsFetcher.updateAnnotationsInContainer(e)),
    ];
    return Promise.all(tasks);
  }

  static updateMaterialEquivalent(reactionId, sampleId, equivalent) {
    return ApiClient.putJson(`/api/v1/reactions/${reactionId}/materials/${sampleId}/equivalent`, {
      body: { equivalent },
      handleResponseSuccess: (response) => {
        if (!response.ok) { throw new Error(`Saving material equivalent failed: HTTP ${response.status}`); }
        return response.json();
      },
      handleResponseError: (error) => { throw error; },
    });
  }

  static reactionElement(json, id, { updateStores = true } = {}) {
    if (json.error) {
      return new Reaction({ id: `${id}:error:Reaction ${id} is not accessible!` });
    }

    const userLabels = json?.reaction?.tag?.taggable_data?.user_labels || null;

    const reaction = new Reaction(json.reaction).recordPersistedMaterials();
    Object.defineProperty(reaction, '_mixtureMaterialIdMap', { value: json.material_id_map || {} });
    if (updateStores) {
      const { catalystMoles, vesselSize } = reaction.findReactionVesselSizeCatalystMaterialValues();
      if (vesselSize) {
        GasPhaseReactionActions.setReactionVesselSize(vesselSize);
      }
      if (catalystMoles) {
        GasPhaseReactionActions.setCatalystReferenceMole(catalystMoles);
      }
      const { weightPercentageReference, targetAmount } = reaction.findWeightPercentageReferenceMaterial();
      if (weightPercentageReference) {
        WeightPercentageReactionActions.setWeightPercentageReference(weightPercentageReference);
        WeightPercentageReactionActions.setTargetAmountWeightPercentageReference(targetAmount);
      }
    }
    if (json.literatures && json.literatures.length > 0) {
      const tliteratures = json.literatures.map((literature) => new Literature(literature));
      const lits = tliteratures.reduce((acc, l) => acc.set(l.literal_id, l), new Map());
      reaction.literatures = lits;
    }
    if (json.research_plans && json.research_plans.length > 0) {
      reaction.research_plans = json.research_plans;
    }
    reaction.updateMaxAmountOfProducts();
    if (!userLabels) reaction.user_labels = userLabels;
    return reaction;
  }
}
