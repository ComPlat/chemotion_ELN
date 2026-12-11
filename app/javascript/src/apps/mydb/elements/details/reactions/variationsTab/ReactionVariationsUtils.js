import Reaction from 'src/models/Reaction';
import Sample from 'src/models/Sample';
import Container from 'src/models/Container';
import uuid from 'uuid';
import { cloneDeep, isEqual } from 'lodash';
import UserStore from 'src/stores/alt/stores/UserStore';
import {
  markAsVariationOf,
  withReactionGasPhase,
} from 'src/apps/mydb/elements/details/reactions/schemeTab/GasPhaseContext';
import {
  applyLegacyVariationData,
  needsLegacyConversion,
} from 'src/apps/mydb/elements/details/reactions/variationsTab/ReactionVariationsLegacyConversion';

const REACTION_VARIATIONS_TAB_KEY = 'reactionVariationsTab';
const GROUP_ID_SEPARATOR = '::';

function safeStructuredClone(obj) {

  if (obj === null || typeof obj !== 'object') {
    return obj;
  }

  if (Array.isArray(obj)) {
    return obj.map(safeStructuredClone);
  }

  const result = {};

  for (const [key, value] of Object.entries(obj)) {
    try {
      result[key] = structuredClone(value);
    } catch {
      // ignore this property
    }
  }

  return result;
}

function getVariationsRowName(reactionLabel, variationsRowId) {
  return `${reactionLabel}-V#${variationsRowId}`;
}

function deepPatch(target, patch) {
  if (patch === null || patch === undefined) {
    return safeStructuredClone(target);
  }

  // Arrays: merge by index
  if (Array.isArray(target) && Array.isArray(patch)) {
    return patch.map((pVal, i) => {
      const value = target[i] ?? pVal;
      if (value === null) {
        return value;
      }
      return deepPatch(value, pVal);
    });
  }

  // Objects: merge recursively
  if (
    target &&
    patch &&
    typeof target === 'object' &&
    typeof patch === 'object' &&
    !Array.isArray(target) &&
    !Array.isArray(patch)
  ) {
    const result = safeStructuredClone(target);

    for (const key of Object.keys(patch)) {
      result[key] = key in target
        ? deepPatch(target[key], patch[key])
        : safeStructuredClone(patch[key]);
    }

    return result;
  }

  // Primitive: replace
  return structuredClone(patch);
}

/*
Works out what a variation's amounts imply - the equivalents of the starting materials, reactants and
solvents, and the yields of the products - the way the scheme tab does with equivalents unlocked. A
variation records what was done, so its amounts are what counts; the equivalents and yields its diff
holds were computed at the time and go stale once the parent changes what the row inherits, the
reference amount above all.

A starting material, reactant or solvent whose amount, coefficient and purity - and whose reaction's
reference amount - are those of the parent takes the parent's equivalent, so a row shows what the
scheme tab shows for everything it did not change, and stores nothing for it: with equivalents locked,
an equivalent is what the user entered. Only the others are computed here - and those whose parent
has no equivalent to take.

A product's yield is never entered, only worked out - and the one stored with the parent may be stale
(e.g. 0 from before the reference had an amount). So it is always worked out from the amounts, for
the parent as well (see convertVariationDatasetToInternalVariations); a row that changed nothing
then has the parent's and stores nothing either.

Left alone: SBMM samples, gas products (their yield is computed from the vessel while rendering), and
reactions with polymers or a decoupled reference, whose equivalents come from loading or are not
defined. A gas product is not even read: its amount getters recompute its moles and turnover number
from the gas phase store. For the rest of a gas reaction, the store holds the row's own values.
*/
const DERIVED_VALUE_TOLERANCE = 1e-9;

const sameNumber = (first, second) => (
  typeof first === 'number' && typeof second === 'number'
    ? Math.abs(first - second) <= DERIVED_VALUE_TOLERANCE * Math.max(1, Math.abs(first), Math.abs(second))
    : first === second
);

const setDerived = (material, key, value) => {
  if (!sameNumber(material[key], value)) {
    material[key] = value;
  }
};

const sameInputs = (material, parentMaterial) => Boolean(parentMaterial)
  && parentMaterial.id === material.id
  && sameNumber(material.amount_mol, parentMaterial.amount_mol)
  && sameNumber(material.amount_g, parentMaterial.amount_g)
  && sameNumber(material.coefficient, parentMaterial.coefficient)
  && sameNumber(material.purity, parentMaterial.purity);

const productYield = (product, referenceMaterial) => {
  if (product.amount_mol === 0 && product.amount_g === 0) return 0;
  if (!(referenceMaterial.amount_mol > 0)) return 0;

  const stoichiometryCoeff = (product.coefficient || 1.0) / (referenceMaterial.coefficient || 1.0);
  const maxAmount = referenceMaterial.amount_mol * stoichiometryCoeff
    * product.molecule_molecular_weight / (product.purity || 1);
  if (product.amount_g > maxAmount) return 1;

  const equivalent = product.amount_mol / referenceMaterial.amount_mol / stoichiometryCoeff;
  return Number.isFinite(equivalent) && equivalent >= 0 ? equivalent : 1;
};

const refreshDerivedValuesOf = (variationReaction, parentReaction) => {
  const { referenceMaterial } = variationReaction;
  if (!(referenceMaterial instanceof Sample) || referenceMaterial.decoupled || variationReaction.hasPolymers()) {
    return;
  }
  const parentReference = parentReaction.referenceMaterial;
  const sameReference = parentReference instanceof Sample && sameInputs(referenceMaterial, parentReference);

  const refresh = (group, derive, { applies = () => true, inherit = true } = {}) => {
    variationReaction[group].forEach((material, index) => {
      if (!(material instanceof Sample) || !applies(material)) return;
      const parentMaterial = parentReaction[group]?.[index];
      // A parent that has no equivalent yet - e.g. a material whose amount was never edited in the
      // scheme tab - has nothing to inherit, so the row works out its own.
      if (inherit && sameReference && sameInputs(material, parentMaterial)
        && Number.isFinite(parentMaterial.equivalent)) {
        setDerived(material, 'equivalent', parentMaterial.equivalent);
      } else {
        derive(material);
      }
    });
  };

  const deriveEquivalent = (material) => {
    // The reference itself is 1, as the scheme tab sets it - also for one that was not the reference
    // when its equivalent was stored.
    if (material.reference) {
      setDerived(material, 'equivalent', 1);
      return;
    }
    if (!Number.isFinite(material.amount_mol)) return;
    setDerived(
      material,
      'equivalent',
      referenceMaterial.amount_mol > 0 ? material.amount_mol / referenceMaterial.amount_mol : 0
    );
  };
  ['starting_materials', 'reactants', 'solvents'].forEach((group) => refresh(group, deriveEquivalent));

  refresh('products', (product) => {
    if (product.weight_percentage_reference) {
      product.updateYieldForWeightPercentageReference();
      return;
    }
    setDerived(product, 'equivalent', productYield(product, referenceMaterial));
  }, { applies: (product) => !product.isGas() && !product.decoupled, inherit: false });

  variationReaction.updateMaxAmountOfProducts();
};

const refreshDerivedValues = (variationReaction, parentReaction) => (
  variationReaction.gaseous
    ? withReactionGasPhase(variationReaction, () => refreshDerivedValuesOf(variationReaction, parentReaction))
    : refreshDerivedValuesOf(variationReaction, parentReaction)
);

/*
Works out the concentration of every material of a variation from that variation's own amounts and
volume basis. `concn` is not stored, so nothing else sets it for a row: the scheme tab derives the
parent's while it renders, which no grid row goes through. A gas feedstock's concentration depends on
the vessel size, so the row's own gas phase values are loaded for it.

With `releasePreserved`, a concentration the user typed is recomputed as well - right for a row just
rebuilt from its diff, whose typed concentration has already been turned into an amount or a volume,
and whose preserve flags are only copies of the parent's.
*/
const refreshConcentrations = (variationReaction, { releasePreserved = false } = {}) => {
  const materials = [
    ...variationReaction.allReactionMaterials,
    ...(variationReaction.products || []),
  ].filter((material) => typeof material?.updateConcentrationFromSolvent === 'function');

  const refresh = () => materials.forEach((material) => {
    if (releasePreserved) {
      material.preserveConcentration = false;
    }
    material.updateConcentrationFromSolvent(variationReaction);
  });

  if (variationReaction.gaseous) {
    withReactionGasPhase(variationReaction, refresh);
  } else {
    refresh();
  }
};

const makeVariationReaction = (reaction, reactionData) => {
  const clonedReaction = deepPatch(reaction, reactionData);
  clonedReaction.variations = [];
  /*
  The duration display is a cache the durationDisplay getter derives from `_duration`. Copied from
  the parent, it shows the parent's duration; patched from an older diff, which held only the keys
  that changed, it lacks its unit. Dropped, it is derived from the row's own `_duration`.
  */
  delete clonedReaction._durationDisplay;

  clonedReaction.id = reactionData.id || uuid.v4();
  ['starting_materials', 'reactants', 'solvents', 'purification_solvents', 'products'].forEach((key) => {
    clonedReaction[`_${key}`] = clonedReaction[`_${key}`].map((sampleData) => {
        sampleData.container = Container.init();
        return Object.assign(
          Object.create(Sample.prototype),
          sampleData
        );
      }
    );
  });
  /*
  The reference is set in the Scheme tab only (see MaterialRef), so a variation has the reaction's,
  whatever a diff saved before that says. Equal to the parent's, the flags drop out of the diff.
  */
  const parentMaterials = new Map(
    [...reaction.allReactionMaterials, ...(reaction.products || [])].map((material) => [material.id, material])
  );
  ['starting_materials', 'reactants', 'products'].forEach((key) => {
    clonedReaction[`_${key}`].forEach((material) => {
      const parentMaterial = parentMaterials.get(material.id);
      ['reference', 'weight_percentage_reference'].forEach((flag) => {
        // The parent's value as it is - undefined included - so that an unchanged flag is no change.
        if (parentMaterial) {
          material[flag] = parentMaterial[flag];
        } else if (material[flag]) {
          material[flag] = false;
        }
      });
    });
  });
  // Marked so that its edits are computed against its own gas phase values - see GasPhaseContext.
  const variationReaction = markAsVariationOf(
    Object.assign(Object.create(Reaction.prototype), clonedReaction),
    reaction
  );
  refreshDerivedValues(variationReaction, reaction);
  refreshConcentrations(variationReaction, { releasePreserved: true });
  return variationReaction;
};

// The [major, minor] group typed as e.g. "2.1": its numbers, at most two; null without any.
const parseVariationGroup = (text) => {
  const numbers = String(text ?? '').split(/[^\d]+/).filter(Boolean).slice(0, 2).map(Number);
  return numbers.length > 0 ? numbers : null;
};

const addNewVariationDataset = ({ reaction: { variations } }) => {
  const id = uuid.v4();
  const majorGroup = Math.max(0, ...variations.map(({ group }) => Number(group?.[0]) || 0)) + 1;
  const nextIdx = Math.max(0, ...variations.map(({ idx }) => idx)) + 1;
  const group = [majorGroup, 0];

  const newVariation = {
    idx: nextIdx,
    id, group,
      analyses: [],
    notes: '',
    // The identity of the reaction the row stands for, which the row is addressed by (getRowId, the
    // open variation panel). Without it every rebuild would make one up afresh.
    data: { id: uuid.v4() }
  };
  variations.push(newVariation);
  return newVariation;
};

/*
Appends a copy of the variation at `sourceIdx` (a position in the list): its values and its group -
a copy is a repetition of the same experiment - under a number and identity of its own. Linked
analyses and the note belong to the original's run, not to the copy.
*/
const copyVariationDataset = ({ reaction }, sourceIdx) => {
  const source = reaction.variations[sourceIdx];
  const copy = addNewVariationDataset({ reaction });
  copy.group = [...(source.group ?? copy.group)];
  copy.data = { ...cloneDeep(source.data ?? {}), id: uuid.v4() };
  return copy;
};

/*
Puts the variations in a new order: `order` lists their current positions in the order they should
have. The list order is what orders the rows - `idx`, the number a row is known by, stays with it.
*/
const reorderVariationDatasets = ({ reaction }, order) => {
  reaction.variations = order.map((position) => reaction.variations[position]);
};

const addInternalVariationObject = (
  variations,
  reaction,
  { data = { id: uuid.v4() }, group = [0,0], idx, analyses = [], notes = '' }
) => {
  variations.push({
    analyses,
    notes,
    group,
    data: makeVariationReaction(reaction, data),
    idx: variations.length,
    label: idx
  });
};

/*
A row still holding its old values only under `legacy_data` gets them written into its diff here.
The migration 20261005120000_convert_legacy_reaction_variation_values.rb does the same on the
server, so this only catches rows it found nothing to write for, and databases that have not run it.
The row's stored diff is updated in place and reaches the database with the reaction's next save.
*/
const convertLegacyVariation = (reaction, variation) => {
  const variationReaction = applyLegacyVariationData(
    makeVariationReaction(reaction, variation.data ?? {}),
    variation.legacy_data
  );
  // eslint-disable-next-line no-use-before-define
  variation.data = variationDiffOf(reaction, variationReaction);
};

/*
A variation links analyses of its reaction by id. Once an analysis is deleted - marked in the Analyses
tab, or already gone from the reaction - the link goes too, and with the reaction's next save out of
the database, as the previous variations table did. The container tree is read as it is: going
through Element#analysesContainers would add an analyses container to a reaction that has none.
*/
const unlinkMissingAnalyses = (reaction) => {
  const analysesContainers = (reaction.container?.children ?? [])
    .filter((container) => container.container_type === 'analyses');
  if (analysesContainers.length === 0) return;

  const available = new Set(
    analysesContainers
      .flatMap((container) => container.children ?? [])
      .filter((analysis) => analysis.container_type === 'analysis' && !analysis.is_deleted)
      .map((analysis) => String(analysis.id))
  );
  reaction.variations.forEach((variation) => {
    if (!Array.isArray(variation.analyses)) return;
    const linked = variation.analyses.filter((id) => available.has(String(id)));
    if (linked.length !== variation.analyses.length) {
      variation.analyses = linked;
    }
  });
};

const convertVariationDatasetToInternalVariations = (reaction) => {
  const internalVariation = [];
  unlinkMissingAnalyses(reaction);
  /*
  An equivalent or yield is only stored once an amount is edited in the scheme tab, so a reaction
  seeded, imported or given its amounts elsewhere has none - and its rows nothing to inherit - and a
  stored yield may be stale. Worked out here from the reaction's own amounts (refreshDerivedValues
  against itself fills the missing equivalents and works out every product's yield afresh), the rows
  have the same and store nothing, and the scheme tab shows them. They reach the database with the
  reaction's next save.
  */
  if (reaction.variations.length > 0) {
    refreshDerivedValues(reaction, reaction);
  }
  reaction.variations.forEach((v) => {
    if (needsLegacyConversion(v)) {
      convertLegacyVariation(reaction, v);
    }
    addInternalVariationObject(internalVariation, reaction, v);
    /*
    The row may have just worked out other equivalents or yields than its diff holds (see
    refreshDerivedValues). The diff is what the report reads and the history keeps, so it is brought
    up to date as well, and reaches the database with the reaction's next save.
    */
    // eslint-disable-next-line no-use-before-define
    const freshDiff = variationDiffOf(reaction, internalVariation[internalVariation.length - 1].data);
    if (JSON.stringify(freshDiff) !== JSON.stringify(v.data)) {
      v.data = freshDiff;
    }
  });

  return internalVariation;
};

/*
Whether a nested diff says nothing changed. A list diff keeps a null hole per unchanged entry, so an
unchanged list comes back as all holes - but only one as long as the original counts as unchanged:
a variation's list is sized by its diff (see deepPatch), so a shorter or longer one is a change.
*/
const isUnchanged = (nestedDiff, original) => {
  if (Array.isArray(nestedDiff)) {
    return Array.isArray(original)
      && nestedDiff.length === original.length
      && nestedDiff.every((entry) => entry === null);
  }
  return Object.keys(nestedDiff).length === 0;
};

const diffObjects = (obj1, obj2, ignoreList = []) => {
  let result, keys;
  const isArray = Array.isArray(obj2);
  if (isArray) {
    keys = obj2.map((x, i) => i);
    result = [];
  } else {
    keys = Object.keys(obj2);
    result = {};
  }
  for (const key of keys) {
    // Ignore configured keys
    if (ignoreList.includes(key)) {
      continue;
    }

    const value1 = obj1?.[key];
    const value2 = obj2[key] instanceof Sample ? { ...obj2[key] } : obj2[key];

    // Ignore functions
    if (typeof value2 === 'function') {
      continue;
    }

    // Recursively compare plain objects
    if (
      value2 !== null &&
      typeof value2 === 'object' &&
      value1 !== null &&
      typeof value1 === 'object'
    ) {
      const nestedDiff = diffObjects(value1, value2, ignoreList);

      if (!isUnchanged(nestedDiff, value1)) {
        result[key] = nestedDiff;
      } else if (isArray) {
        result[key] = null;
      }
    } else if (!Object.is(value1, value2)) {
      result[key] = value2;
    } else if (isArray) {
      result[key] = null;
    }
  }

  return result;
};

/*
What a variation stores: its reaction diffed against the parent. Beyond the structural exclusions,
the diff must not capture editor bookkeeping: `belongTo`, `matGroup` and `editedSample` are
transient references the sample flows hang onto reactions and samples, and diffObjects would copy
them - and through them the whole variation clone - into the diff by reference, breaking the
structuredClone the variations are rebuilt with.

Nor the containers: makeVariationReaction gives every material a fresh one on each rebuild, so they
always differ from the parent's and the rebuild would replace whatever the diff held anyway.
Analyses stay on the parent reaction.

Nor the concentrations: makeVariationReaction works them out from the row's amounts and volume on
every rebuild (see refreshConcentrations), and `preserveConcentration` only matters during an edit.
Nor the duration display, which is derived from `_duration` the same way, nor the products' maximum
amounts, which makeVariationReaction derives from the reference.
*/
const variationDiffOf = (reaction, variationReaction) => diffObjects(
  reaction,
  variationReaction,
  [
    '_variations', '_checksum', 'belongTo', 'matGroup', 'editedSample', 'container',
    'concn', 'preserveConcentration', '_durationDisplay', '_maxAmount',
  ]
);

/*
What a variation comes to, in the values the Scheme tab edits - its materials' amounts, equivalents
and kinds, and the reaction conditions - as a string to compare. Computed values like concentration
are left out: they follow from these.
*/
const MATERIAL_GROUPS_OF_A_VARIATION = ['starting_materials', 'reactants', 'solvents', 'products'];

const variationFingerprint = (reaction) => JSON.stringify({
  materials: MATERIAL_GROUPS_OF_A_VARIATION.map((group) => (reaction[group] || []).map((material) => [
    material.id, material.amount_value, material.amount_unit, material.equivalent, material.coefficient,
    material.purity, material.gas_type, material.reference,
  ])),
  temperature: [reaction.temperature?.userText, reaction.temperature?.valueUnit],
  duration: reaction.duration ?? null,
  volume: reaction.volume ?? null,
  concentrationMode: reaction.concentration_mode ?? null,
  vesselSize: reaction.vessel_size ?? null,
  ph: [reaction.ph_operator ?? null, reaction.ph_value ?? null],
  gaseous: !!reaction.gaseous,
});

/*
The labels of the variations a change of the parent reaction reached: those that now come to something
else than before. A variation's own values are kept by its diff, so one that changed every value the
change touched stays as it was.
*/
const variationsChangedBetween = (previousVariations, nextVariations) => {
  const before = new Map(previousVariations.map((variation) => [
    variation.data?.id, variationFingerprint(variation.data),
  ]));
  return nextVariations
    .filter((variation) => before.has(variation.data?.id)
      && before.get(variation.data?.id) !== variationFingerprint(variation.data))
    .map((variation) => variation.label);
};

/*
Column layout of the variations grid - order, hidden columns and widths - kept per user and per
reaction, following the key convention of the previous variations table. Storage can be unavailable
(private mode, quota), in which case the layout simply is not remembered.

Each view of the grid - the scheme, or one segment klass picked instead of it - has columns of its
own and so a layout of its own. The scheme keeps the key it always had.
*/
const SCHEMA_VIEW = 'Schema';

const getColumnStateId = (reactionId, view = SCHEMA_VIEW) => {
  const { currentUser } = UserStore.getState();
  const id = `user${currentUser?.id}-reaction${reactionId}-reactionVariationsColumnState`;
  return view === SCHEMA_VIEW ? id : `${id}-segment-${view}`;
};

const getInitialColumnState = (reactionId, view = SCHEMA_VIEW) => {
  try {
    return JSON.parse(window.localStorage.getItem(getColumnStateId(reactionId, view))) || null;
  } catch (e) {
    return null;
  }
};

/*
A stored layout knows the columns there were when it was saved. AG Grid puts the columns it does not
know - those of a material added to the reaction since - after all the others, behind the products and
the reaction fields. They go where the definitions have them instead: right after the column that
precedes them there, so that a second reactant follows the first, wherever the user has moved that.
*/
const placeUnknownColumns = (columnState, colIdsInDefinitionOrder) => {
  const placed = [...columnState];
  const known = new Set(placed.map(({ colId }) => colId));
  colIdsInDefinitionOrder.forEach((colId, index) => {
    if (known.has(colId)) return;
    const predecessor = colIdsInDefinitionOrder.slice(0, index).reverse().find((id) => known.has(id));
    const position = predecessor ? placed.findIndex((entry) => entry.colId === predecessor) + 1 : 0;
    placed.splice(position, 0, { colId });
    known.add(colId);
  });
  return placed;
};

const persistColumnState = (reactionId, columnState, view = SCHEMA_VIEW) => {
  try {
    window.localStorage.setItem(getColumnStateId(reactionId, view), JSON.stringify(columnState));
  } catch (e) { /* ignore storage errors */ }
};

/*
Which columns a reaction without a stored layout of its own starts with. A material takes some twelve
columns, which makes the grid very wide, so the scheme view starts compact: the starting materials,
reactants and products show their name, Ref, Mass, Amount and Eq or Yield, and everything else is a
tick away in the column chooser.

Whatever the user shows or hides there is also remembered per user - by kind of column, e.g. "density
of a starting material" rather than the column of one slot - and a reaction without a layout of its
own starts from that instead.
*/
const MATERIAL_COLUMN_ID = /^(starting_materials|reactants|products|solvents)_\d+_(.+)$/;
const COMPACT_GROUPS = ['starting_materials', 'reactants', 'products'];
const COMPACT_HIDDEN_FIELDS = ['tr', 'coefficient', 'volume', 'molar_mass', 'density', 'purity', 'loading', 'concn'];

// The kind of a column: a material column without its slot, any other column as it is.
const columnKind = (colId) => {
  const match = MATERIAL_COLUMN_ID.exec(colId);
  return match ? `${match[1]}_${match[2]}` : colId;
};

const isHiddenInCompactLayout = (kind, view) => view === SCHEMA_VIEW && COMPACT_GROUPS.some(
  (group) => COMPACT_HIDDEN_FIELDS.some((field) => kind === `${group}_${field}`)
);

const getUserColumnKindsId = (view = SCHEMA_VIEW) => {
  const { currentUser } = UserStore.getState();
  const id = `user${currentUser?.id}-reactionVariationsColumnKinds`;
  return view === SCHEMA_VIEW ? id : `${id}-segment-${view}`;
};

// Shown (false) or hidden (true), by column kind, as the user last set it.
const getUserColumnKinds = (view = SCHEMA_VIEW) => {
  try {
    return JSON.parse(window.localStorage.getItem(getUserColumnKindsId(view))) || {};
  } catch (e) {
    return {};
  }
};

const persistUserColumnKinds = (colIds, hidden, view = SCHEMA_VIEW) => {
  try {
    const kinds = getUserColumnKinds(view);
    colIds.forEach((colId) => { kinds[columnKind(colId)] = hidden; });
    window.localStorage.setItem(getUserColumnKindsId(view), JSON.stringify(kinds));
  } catch (e) { /* ignore storage errors */ }
};

// Whether a column the reaction's own layout says nothing about starts hidden.
const isHiddenByDefault = (colId, view = SCHEMA_VIEW, userKinds = getUserColumnKinds(view)) => {
  const kind = columnKind(colId);
  return userKinds[kind] ?? isHiddenInCompactLayout(kind, view);
};

// "Reset to default" in the column chooser: the compact layout, without the user's own choices.
const isHiddenInDefaultLayout = (colId, view = SCHEMA_VIEW) => isHiddenInCompactLayout(columnKind(colId), view);

const clearUserColumnKinds = (view = SCHEMA_VIEW) => {
  try {
    window.localStorage.removeItem(getUserColumnKindsId(view));
  } catch (e) { /* ignore storage errors */ }
};

/*
Details the cells can show on top of their values, switched on in the column chooser: the IUPAC name
under a material's name, the concentration basis next to the reaction volume, and the start and stop
time the duration is worked out from. Off by default - they make the rows taller - and remembered per
user, for every reaction.
*/
const CELL_DETAILS = [
  { key: 'iupacNames', label: 'IUPAC names' },
  { key: 'concentrationBasis', label: 'Concentration basis of the reaction volume' },
  { key: 'durationTimes', label: 'Start and stop time of the duration' },
];

const getCellDetailsId = () => {
  const { currentUser } = UserStore.getState();
  return `user${currentUser?.id}-reactionVariationsCellDetails`;
};

// The details shown, as { key: true }; anything else is off.
const getShownCellDetails = () => {
  try {
    const stored = JSON.parse(window.localStorage.getItem(getCellDetailsId())) || {};
    return Object.fromEntries(CELL_DETAILS.map(({ key }) => [key, stored[key] === true]));
  } catch (e) {
    return Object.fromEntries(CELL_DETAILS.map(({ key }) => [key, false]));
  }
};

const persistShownCellDetails = (shown) => {
  try {
    window.localStorage.setItem(getCellDetailsId(), JSON.stringify(shown));
  } catch (e) { /* ignore storage errors */ }
};

/*
What the variations table before the diff-based format kept in the browser, per user and reaction:

- `…GridState` and `…Layout`: widths, order, sort, shown entries and units of its columns, keyed by
  column ids (`startingMaterials.<sample id>.mass`, …) that the grid no longer has and that do not
  map onto its material slots. They are removed.
- `…RowOrder`: the ids of the rows in the order they had been dragged into. That order was not kept
  anywhere else - the old column was a jsonb object, whose keys sort - and a row's old id is its
  `idx` now (see 20260731120000_convert_reaction_variations_to_diff_list.rb), so it is carried over:
  the rows are put in that order, which the reaction's next save stores, and the entry is removed
  once a load finds them in it already.
*/
const legacyLayoutKey = (reactionId, name) => {
  const { currentUser } = UserStore.getState();
  return `user${currentUser?.id}-reaction${reactionId}-reactionVariations${name}`;
};

const rankIn = (rowOrder) => (variation) => {
  const rank = rowOrder.findIndex((id) => Number(id) === Number(variation.idx));
  return rank === -1 ? rowOrder.length : rank;
};

const adoptLegacyVariationsLayout = (reaction) => {
  if (!reaction || reaction.isNew) return;

  try {
    const storage = window.localStorage;
    storage.removeItem(legacyLayoutKey(reaction.id, 'GridState'));
    storage.removeItem(legacyLayoutKey(reaction.id, 'Layout'));

    const rowOrderKey = legacyLayoutKey(reaction.id, 'RowOrder');
    const rowOrder = JSON.parse(storage.getItem(rowOrderKey));
    if (!Array.isArray(rowOrder)) {
      storage.removeItem(rowOrderKey);
      return;
    }

    // Rows the stored order does not know go last, keeping their own order.
    const rank = rankIn(rowOrder);
    const ordered = [...reaction.variations].sort((a, b) => rank(a) - rank(b));
    if (ordered.every((variation, index) => variation === reaction.variations[index])) {
      storage.removeItem(rowOrderKey);
    } else {
      reaction.variations = ordered;
    }
  } catch (e) { /* storage unavailable or unreadable: nothing to carry over */ }
};

/*
The editable fields of each segment klass, by segment label, ready to be turned into grid columns.

`layerKey` is the key the layer sits under in `layers`, not `layer.key`: the two can differ, and it
is the former that a segment instance is addressed by - see how the fields are read back in
ReactionVariationSegmentComponents.

The field is copied rather than referenced: `segmentKlasses` in the store is shared with everything
else that reads the klass, and the select options resolved here would otherwise be written into it.
*/
function formatReactionSegments(segments) {
  return segments.reduce((acc, segment) => {
    const segmentLabel = segment.label;
    const layers = segment.properties_release?.layers ?? {};

    Object.entries(layers).forEach(([layerKey, layer]) => {
      (layer.fields ?? [])
        .filter((field) => ['number', 'system-defined', 'select', 'text'].includes(field.type))
        .forEach((field) => {
          const entryKey = `layer<${layerKey}>field<${field.field}>`;
          acc[segmentLabel] ??= {};
          acc[segmentLabel][entryKey] = {
            ...field,
            layerKey,
            layerLabel: layer.label || layerKey,
            fieldKey: field.field,
            ...(field.type === 'select' ? {
              options: segment.properties_release?.select_options?.[field.option_layers]?.options ?? []
            } : {}),
          };
        });
    });

    return acc;
  }, {});
}

/*
CSV export, as before the diff-based schema: AG Grid writes what the columns' valueGetters hold -
which since the sorting work is every column's value in a fixed unit - and only the headers need
spelling out, since the header cells are React components the exporter cannot read.
*/
// The selection checkboxes of the grid are AG Grid's own column.
const CSV_EXCLUDED_COLUMNS = ['ag-Grid-SelectionColumn', 'variation_control', 'variation_analyses'];

function csvHeaderOf(column) {
  const colDef = column.getColDef();
  if (colDef.colId === 'variation_index') {
    return 'ID';
  }

  const groupName = column.getParent()?.getColGroupDef()?.headerName;
  const unit = colDef.context?.exportUnit;
  return `${groupName ? `${groupName} / ` : ''}${colDef.headerName}${unit ? ` (${unit})` : ''}`;
}

function csvCellOf({ value, column, node }) {
  // The timestamps sort as epoch milliseconds; the CSV gets the string the user entered.
  if (column.getColId() === 'reaction_timestamp_start') {
    return node.data?.data?.timestamp_start ?? '';
  }
  if (column.getColId() === 'reaction_timestamp_stop') {
    return node.data?.data?.timestamp_stop ?? '';
  }
  if (Array.isArray(value)) {
    return value.join('.'); // The group, shown the way its cell shows it.
  }
  return value ?? '';
}

function exportVariationsToCsv(api, reactionShortLabel) {
  api.exportDataAsCsv({
    fileName: `${reactionShortLabel || 'reaction'}-variations.csv`,
    // Buttons have no value to export; everything else does.
    columnKeys: api.getAllDisplayedColumns()
      .map((column) => column.getColId())
      .filter((colId) => !CSV_EXCLUDED_COLUMNS.includes(colId)),
    processHeaderCallback: ({ column }) => csvHeaderOf(column),
    processCellCallback: csvCellOf,
  });
}

/*
The columns whose value is not the same in every row, for the column chooser's "differing only" step.
A column's value is what `context.compareValue` says if it has one - for cells whose value is not a
sortable one, such as linked analyses or rich text - and its `valueGetter` otherwise, both called the
way AG Grid calls a valueGetter. A column with neither never differs, and with fewer than two rows
nothing does.
*/
function differingColumnIds(groups, rows) {
  const differing = new Set();
  if ((rows ?? []).length < 2) {
    return differing;
  }

  (groups ?? []).forEach((group) => (group.columns ?? []).forEach((column) => {
    const valueOf = column.context?.compareValue ?? column.valueGetter;
    if (!valueOf) {
      return;
    }
    const [first, ...others] = rows.map((row) => valueOf({ data: row }) ?? null);
    if (others.some((value) => !isEqual(value, first))) {
      differing.add(column.colId);
    }
  }));

  return differing;
}

async function getReactionSegments(reaction_segments) {
  try {
    const segments = UserStore.getState().segmentKlasses || [];
    const segmentLabels = new Set(
      segments
        .filter((s) => s.element_klass.name === 'reaction' && s.is_active)
        .map((s) => s.label)
    ); // Segments that can be added to a reaction.
    const selectedSegmentLabels = new Set(
      (reaction_segments ?? []).map((s) => s.klass_label)
    ); // Segment that are currently added to the reaction.
    // We want the segments that are currently added to the reaction to occur in the selection first,
    // followed by the segments that could be added to a reaction, but aren't currently added to the reaction.
    const orderedSegmentLabels = [
      ...selectedSegmentLabels,
      ...[...segmentLabels].filter((label) => !selectedSegmentLabels.has(label))
    ];
    const orderedSegments = orderedSegmentLabels.map(
      (label) => segments.find((segment) => segment.label === label)
    ).filter(Boolean);

    return formatReactionSegments(orderedSegments);
  } catch (error) {
    console.error('Error fetching segments:', error);
    return {};
  }
}

export {
  adoptLegacyVariationsLayout,
  getInitialColumnState,
  persistColumnState,
  placeUnknownColumns,
  columnKind,
  isHiddenByDefault,
  isHiddenInDefaultLayout,
  persistUserColumnKinds,
  clearUserColumnKinds,
  CELL_DETAILS,
  getShownCellDetails,
  persistShownCellDetails,
  convertVariationDatasetToInternalVariations,
  addInternalVariationObject,
  addNewVariationDataset,
  copyVariationDataset,
  reorderVariationDatasets,
  parseVariationGroup,
  makeVariationReaction,
  variationFingerprint,
  variationsChangedBetween,
  refreshConcentrations,
  refreshDerivedValues,
  diffObjects,
  variationDiffOf,
  getVariationsRowName,
  REACTION_VARIATIONS_TAB_KEY,
  GROUP_ID_SEPARATOR,
  getReactionSegments,
  formatReactionSegments,
  exportVariationsToCsv,
  differingColumnIds
};