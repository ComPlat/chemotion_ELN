import expect from 'expect';
import sinon from 'sinon';

import Component from 'src/models/Component';
import Reaction from 'src/models/Reaction';
import Sample from 'src/models/Sample';
/*
These edits used to be methods of the ReactionDetailsScheme component and now live on the update
handler it drives, so that the variations grid can reuse them per row. They read the same `this.props`
either way, which is why the stand-in instances below are unchanged.
*/
import ReactionUpdateHandler from 'src/apps/mydb/elements/details/reactions/schemeTab/ReactionUpdateUtils';
import ReactionDetailsScheme, { defaultDisplayYieldField }
  from 'src/apps/mydb/elements/details/reactions/schemeTab/ReactionDetailsScheme';
import GasPhaseReactionStore from 'src/stores/alt/stores/GasPhaseReactionStore';

describe('ReactionDetailsScheme initial yield display', () => {
  it('defaults to yield with no products and does not update state during render', () => {
    const reaction = Reaction.buildEmpty(1);
    const instance = new ReactionDetailsScheme({
      reaction,
      variations: [],
      environmentConditionsOpen: false,
      onInputChange: sinon.spy(),
      onReactionChange: sinon.spy(),
    });
    const setState = sinon.spy(instance, 'setState');

    expect(defaultDisplayYieldField(reaction)).toBe(true);
    instance.render();
    expect(setState.called).toBe(false);
  });

  it('initially displays yield when product conversion rates are empty or zero', () => {
    const reaction = Reaction.buildEmpty(1);
    reaction.products = [{}, { conversion_rate: null }, { conversion_rate: 0 }];

    expect(defaultDisplayYieldField(reaction)).toBe(true);
  });

  it('initially displays conversion when any product has a nonzero conversion rate', () => {
    const reaction = Reaction.buildEmpty(1);
    reaction.products = [{ conversion_rate: 0 }, { conversion_rate: 50 }];

    expect(defaultDisplayYieldField(reaction)).toBe(false);
  });
});

describe('ReactionUpdateHandler#onChangeRole', () => {
  it("forwards '' (not null) to onInputChange when the dropdown is cleared", () => {
    const onInputChange = sinon.spy();
    const instance = { props: { onInputChange } };

    ReactionUpdateHandler.prototype.onChangeRole.call(instance, null);

    expect(onInputChange.calledOnceWith('role', '')).toBe(true);
  });

  it("forwards '' to onInputChange when called with { value: null }", () => {
    const onInputChange = sinon.spy();
    const instance = { props: { onInputChange } };

    ReactionUpdateHandler.prototype.onChangeRole.call(instance, { value: null });

    expect(onInputChange.calledOnceWith('role', '')).toBe(true);
  });

  it("forwards '' to onInputChange when called with { value: undefined }", () => {
    const onInputChange = sinon.spy();
    const instance = { props: { onInputChange } };

    ReactionUpdateHandler.prototype.onChangeRole.call(instance, { value: undefined });

    expect(onInputChange.calledOnceWith('role', '')).toBe(true);
  });

  it('forwards the selected value to onInputChange on a normal pick', () => {
    const onInputChange = sinon.spy();
    const instance = { props: { onInputChange } };

    ReactionUpdateHandler.prototype.onChangeRole.call(instance, { value: 'gp' });

    expect(onInputChange.calledOnceWith('role', 'gp')).toBe(true);
  });
});

// Regression tests for Bug 7:
// Yield corrupted when a non-reference reactant amount changes in a polymer surface-chemistry reaction.
// Fix: updatedSamplesForAmountChange() now routes polymer products through checkMassPolymer
//      instead of the MW-based maxAmount formula when the product is NOT the updated sample.
describe('ReactionUpdateHandler#updatedSamplesForAmountChange — polymer product guard', () => {
  let gasStoreStub;

  // Polymer reference: surface-loaded starting material (is_partial=true)
  const makePolymerReference = () => ({
    id: 'ref-1',
    reference: true,
    amount_mol: 0.025,    // 0.5 mmol/g × 50 mg
    amount_g: 50,
    amount_value: 50,
    coefficient: 1,
    molecule: { molecular_weight: 100 },
    residues: [{ custom_info: { loading: 0.5 } }],
    contains_residues: true,
    loading: 0.5,
    decoupled: false,
    gas_type: 'off',
  });

  // Polymer product: resin-bound product with loading and a real yield
  const makePolymerProduct = (overrides = {}) => ({
    id: 'prod-1',
    contains_residues: true,
    gas_type: 'off',
    coefficient: 1,
    equivalent: 0.5,
    amount_g: 27,
    amount_mol: 0.012,
    molecule_molecular_weight: 2000,
    molecule: { molecular_weight: 2000 },
    purity: 1,
    residues: [{ custom_info: { loading: 0.4, loading_type: null } }],
    decoupled: false,
    reference: false,
    ...overrides,
  });

  // Non-polymer reactant whose amount the user changed
  const makeReactant = () => ({
    id: 'react-1',
    gas_type: 'off',
    amount_value: 200,
    amount_mol: 200,
    coefficient: 1,
    molecule_molecular_weight: 36.5,
    molecule: { molecular_weight: 36.5 },
    purity: 1,
    decoupled: false,
    reference: false,
    equivalent: 8000,
    contains_residues: false,
  });

  // Build a minimal fake component instance for the method's this-context
  const buildCtx = (referenceMaterial, { lockEquivColumn = false } = {}) => {
    const checkMassPolymer = sinon.spy();
    const checkMassMolecule = sinon.stub().returns({ mFull: 55, errorMsg: null });
    const triggerNotification = sinon.spy();
    return {
      props: {
        reaction: {
          referenceMaterial,
          updateReferenceAmountForLockedEquivalents: sinon.stub(),
        },
      },
      lockEquivColumn,
      checkMassMolecule,
      checkMassPolymer,
      triggerNotification,
    };
  };

  beforeEach(() => {
    gasStoreStub = sinon.stub(GasPhaseReactionStore, 'getState').returns({
      reactionVesselSizeValue: 0,
    });
  });

  afterEach(() => {
    gasStoreStub.restore();
  });

  it('calls checkMassPolymer for a polymer product that is NOT the updated sample', () => {
    const ref = makePolymerReference();
    const ctx = buildCtx(ref);
    const product = makePolymerProduct();
    const reactant = makeReactant();

    ReactionUpdateHandler.prototype.updatedSamplesForAmountChange.call(
      ctx,
      [product],
      reactant,
      'products'
    );

    expect(ctx.checkMassPolymer.calledOnce).toBe(true);
  });

  it('does not call triggerNotification for a polymer product when a reactant amount changes', () => {
    const ref = makePolymerReference();
    const ctx = buildCtx(ref);
    const product = makePolymerProduct();
    const reactant = makeReactant();

    ReactionUpdateHandler.prototype.updatedSamplesForAmountChange.call(
      ctx,
      [product],
      reactant,
      'products'
    );

    expect(ctx.triggerNotification.called).toBe(false);
  });

  it('does not call checkMassPolymer for a non-polymer product (no regression)', () => {
    const ref = makePolymerReference();
    const ctx = buildCtx(ref);
    const normalProduct = makePolymerProduct({
      id: 'prod-2',
      contains_residues: false,
      molecule_molecular_weight: 150,
      molecule: { molecular_weight: 150 },
      residues: [],
    });
    const reactant = makeReactant();

    ReactionUpdateHandler.prototype.updatedSamplesForAmountChange.call(
      ctx,
      [normalProduct],
      reactant,
      'products'
    );

    expect(ctx.checkMassPolymer.called).toBe(false);
  });

  it('calls checkMassPolymer when the polymer product IS the updated sample', () => {
    // Ensures the pre-existing if-branch (sample.id === updatedSample.id) still works
    const ref = makePolymerReference();
    const ctx = buildCtx(ref);
    const product = makePolymerProduct();

    ReactionUpdateHandler.prototype.updatedSamplesForAmountChange.call(
      ctx,
      [product],
      product,  // updatedSample IS the polymer product
      'products'
    );

    expect(ctx.checkMassPolymer.calledOnce).toBe(true);
  });
});

describe('ReactionUpdateHandler — SBMM event resolution with colliding IDs', () => {
  it('updates only the SBMM sample when a regular sample has the same ID', () => {
    const regularSample = { id: 'shared-id', external_label: 'regular' };
    const sbmmSample = {
      id: 'shared-id',
      type: 'sequence_based_macromolecule_sample',
      external_label: 'old SBMM label',
    };
    const reaction = {
      starting_materials: [],
      reactants: [regularSample],
      reactant_sbmm_samples: [sbmmSample],
      solvents: [],
      products: [],
      findReactionSample: sinon.stub().callsFake((sampleId, isSbmm) => (
        isSbmm ? sbmmSample : regularSample
      )),
    };
    const ctx = {
      props: { reaction },
      updatedReactionWithSample: ReactionUpdateHandler.prototype.updatedReactionWithSample,
      updatedSamplesForExternalLabelChange:
        ReactionUpdateHandler.prototype.updatedSamplesForExternalLabelChange,
    };

    ReactionUpdateHandler.prototype.updatedReactionForExternalLabelChange.call(ctx, {
      sampleID: 'shared-id',
      externalLabel: 'new SBMM label',
      isSbmm: true,
    });

    expect(reaction.findReactionSample.calledWith('shared-id', true)).toBe(true);
    expect(regularSample.external_label).toBe('regular');
    expect(sbmmSample.external_label).toBe('new SBMM label');
  });

  it('resolves an SBMM amount-type change without mutating the regular sample', () => {
    const regularSample = { id: 'shared-id', amountType: 'target' };
    const sbmmSample = {
      id: 'shared-id',
      type: 'sequence_based_macromolecule_sample',
      amountType: 'target',
    };
    const reaction = {
      findReactionSample: sinon.stub().callsFake((sampleId, isSbmm) => (
        isSbmm ? sbmmSample : regularSample
      )),
    };
    const updatedReactionWithSample = sinon.stub().returns(reaction);
    const ctx = {
      props: { reaction },
      updatedReactionWithSample,
      updatedSamplesForAmountChange:
        ReactionUpdateHandler.prototype.updatedSamplesForAmountChange,
    };

    ReactionUpdateHandler.prototype.updatedReactionForAmountTypeChange.call(ctx, {
      sampleID: 'shared-id',
      amountType: 'real',
      isSbmm: true,
    });

    expect(reaction.findReactionSample.calledWith('shared-id', true)).toBe(true);
    expect(regularSample.amountType).toBe('target');
    expect(sbmmSample.amountType).toBe('real');
    expect(updatedReactionWithSample.firstCall.args[3]).toBe(true);
  });
});

describe('ReactionUpdateHandler#updatedSamplesForAmountChange — sample type collision', () => {
  let gasStoreStub;

  const buildCtx = () => ({
    props: {
      reaction: {
        referenceMaterial: { amount_value: 1, amount_mol: 1, coefficient: 1 },
        updateReferenceAmountForLockedEquivalents: sinon.stub(),
      },
    },
    lockEquivColumn: false,
  });

  const makeCandidate = (isSbmm) => ({
    id: 'shared-id',
    ...(isSbmm ? { type: 'sequence_based_macromolecule_sample' } : {}),
    reference: true,
    amount_value: 10,
    amount_g: 10,
    amount_mol: 2,
    maxAmount: 100,
    equivalent: 0.5,
    coefficient: 1,
    gas_type: 'off',
    molecule_molecular_weight: 100,
    purity: 1,
    isMixture: () => false,
  });

  const makeEditedSample = (isSbmm) => ({
    id: 'shared-id',
    ...(isSbmm ? { type: 'sequence_based_macromolecule_sample' } : {}),
    reference: false,
    gas_type: 'off',
  });

  beforeEach(() => {
    gasStoreStub = sinon.stub(GasPhaseReactionStore, 'getState').returns({
      reactionVesselSizeValue: 0,
    });
  });

  afterEach(() => {
    gasStoreStub.restore();
  });

  it('matches distinct sample copies when both ID and kind match', () => {
    const sample = makeCandidate(false);

    ReactionUpdateHandler.prototype.updatedSamplesForAmountChange.call(
      buildCtx(),
      [sample],
      makeEditedSample(false),
      'reactants'
    );

    expect(sample.equivalent).toBe(0.1);
  });

  it('does not treat a regular sample as the edited SBMM when their IDs collide', () => {
    const sample = makeCandidate(false);

    ReactionUpdateHandler.prototype.updatedSamplesForAmountChange.call(
      buildCtx(),
      [sample],
      makeEditedSample(true),
      'reactants'
    );

    expect(sample.equivalent).toBe(2);
  });

  it('does not treat an SBMM sample as the edited regular sample when their IDs collide', () => {
    const sample = makeCandidate(true);

    ReactionUpdateHandler.prototype.updatedSamplesForAmountChange.call(
      buildCtx(),
      [sample],
      makeEditedSample(false),
      'reactants'
    );

    expect(sample.equivalent).toBe(2);
  });
});

// Regression tests for the solvent volume calculation:
// - Eq unlocked: a solvent's volume stays fixed; only its (derived) equivalent updates.
// - Eq locked: a solvent's volume scales with the reference (equivalent * ref.amount_mol).
// The historical glitch: editing a solvent volume set its equivalent via amount_g / maxAmount
// (NaN, because a solvent has no maxAmount), and the correction block excluded solvents, so
// the first locked scale-up multiplied NaN by the reference and showed the volume as "n.d.".
// The correction block now includes solvents, so the equivalent is always a valid
// amount_mol / reference.amount_mol ratio before it is used to scale.
describe('ReactionUpdateHandler#updatedSamplesForAmountChange — solvent volume', () => {
  let gasStoreStub;

  const buildCtx = ({ lockEquivColumn = false } = {}) => ({
    props: {
      reaction: {
        referenceMaterial: { amount_value: 200, amount_mol: 0.1, coefficient: 1 },
        updateReferenceAmountForLockedEquivalents: sinon.stub(),
      },
    },
    lockEquivColumn,
    handleEquivalentBasedAmountUpdate:
      ReactionUpdateHandler.prototype.handleEquivalentBasedAmountUpdate,
  });

  const makeSolvent = (overrides = {}) => ({
    id: 'solv-1',
    amount_value: 0.01,
    amount_unit: 'l',
    amount_l: 0.01,
    amount_g: 1.58,
    amount_mol: 0.02,
    coefficient: 1,
    gas_type: 'off',
    reference: false,
    isMixture: () => false,
    isGas: () => false,
    setAmount: sinon.spy(),
    setAmountAndNormalizeToGram: sinon.spy(),
    ...overrides,
  });

  const updatedReference = { id: 'ref-1', gas_type: 'off', amount_mol: 0.1 };

  beforeEach(() => {
    gasStoreStub = sinon.stub(GasPhaseReactionStore, 'getState').returns({ reactionVesselSizeValue: 0 });
  });

  afterEach(() => {
    gasStoreStub.restore();
  });

  it('scales a solvent volume from its equivalent when Eq is locked and the reference changes', () => {
    const ctx = buildCtx({ lockEquivColumn: true });
    const solvent = makeSolvent({ equivalent: 0.5 });

    ReactionUpdateHandler.prototype.updatedSamplesForAmountChange.call(
      ctx,
      [solvent],
      updatedReference,
      'solvents'
    );

    // equivalent (0.5) * reference amount_mol (0.1) = 0.05 mol
    expect(solvent.setAmountAndNormalizeToGram.calledOnce).toBe(true);
    const arg = solvent.setAmountAndNormalizeToGram.firstCall.args[0];
    expect(arg.unit).toBe('mol');
    expect(Math.abs(arg.value - 0.05) < 1e-9).toBe(true);
  });

  it('keeps a solvent volume fixed but refreshes its equivalent when Eq is unlocked and the reference changes', () => {
    const ctx = buildCtx({ lockEquivColumn: false });
    const solvent = makeSolvent({ equivalent: 999 });

    const result = ReactionUpdateHandler.prototype.updatedSamplesForAmountChange.call(
      ctx,
      [solvent],
      updatedReference,
      'solvents'
    );

    expect(solvent.setAmountAndNormalizeToGram.called).toBe(false);
    expect(result[0].amount_value).toBe(0.01);
    // amount_mol (0.02) / reference amount_mol (0.1) = 0.2
    expect(Math.abs(result[0].equivalent - 0.2) < 1e-9).toBe(true);
  });

  it('derives a valid equivalent (not NaN) when a solvent volume is edited while Eq is unlocked', () => {
    // Reproduces the "n.d." glitch at its source: without the fix the equivalent is set to
    // amount_g / maxAmount = NaN (a solvent has no maxAmount), which the next locked
    // scale-up turns into "n.d.".
    const ctx = buildCtx({ lockEquivColumn: false });
    const solvent = makeSolvent({ equivalent: NaN, maxAmount: undefined });

    const result = ReactionUpdateHandler.prototype.updatedSamplesForAmountChange.call(
      ctx,
      [solvent],
      solvent, // the solvent itself is the updated sample (its own volume was edited)
      'solvents'
    );

    expect(Number.isNaN(result[0].equivalent)).toBe(false);
    expect(Math.abs(result[0].equivalent - 0.2) < 1e-9).toBe(true);
    // Volume stays fixed while unlocked.
    expect(solvent.setAmountAndNormalizeToGram.called).toBe(false);
    expect(result[0].amount_value).toBe(0.01);
  });
});

// Regression tests for the Eq-edit highlight bug:
// When the Eq of a starting material/reactant is edited, the recalculation is molar-amount
// based, so the sample's amount_unit must stay 'mol' (which highlights the Amount field),
// NOT be normalized to 'g' (which would highlight the Mass field). Gas and reference-less
// mixture samples keep the old gram-normalized behavior so their calculations are unchanged.
describe('ReactionUpdateHandler#updatedSamplesForEquivalentChange — recalculated field is Amount', () => {
  const buildCtx = (referenceMaterial = { amount_mol: 0.1, coefficient: 1 }) => ({
    props: { reaction: { referenceMaterial } },
    handleEquivalentBasedAmountUpdate:
      ReactionUpdateHandler.prototype.handleEquivalentBasedAmountUpdate,
    warnIfMixtureMassExceeded: sinon.spy(),
  });

  const makeMaterial = (overrides = {}) => ({
    id: 'mat-1',
    reference: false,
    gas_type: 'off',
    equivalent: 1,
    amount_mol: 0.05,
    amount_g: 5,
    amount_unit: 'g',
    coefficient: 1,
    isMixture: () => false,
    hasComponents: () => false,
    isGas: () => false,
    setAmount: sinon.spy(),
    setAmountAndNormalizeToGram: sinon.spy(),
    ...overrides,
  });

  const makeSbmm = (overrides = {}) => ({
    id: 'mat-1',
    type: 'sequence_based_macromolecule_sample',
    reference: false,
    gas_type: 'off',
    equivalent: 1,
    amount_mol: 0.05,
    amount_g: 5,
    coefficient: 1,
    applyAmountFromEquivalent: sinon.spy(),
    ...overrides,
  });

  const makeRealGas = () => new Sample({
    id: 'mat-1',
    amountType: 'target',
    target_amount_value: 5,
    target_amount_unit: 'g',
    purity: 1,
    molecule: { molecular_weight: 100 },
    coefficient: 1,
    gas_type: 'gas',
    gas_phase_data: {
      time: { unit: 'h', value: null },
      temperature: { unit: 'K', value: 298.15 },
      turnover_number: null,
      part_per_million: 0,
      turnover_frequency: { unit: 'TON/h', value: null },
    },
    sample_type: 'Micromolecule',
    reference: false,
    equivalent: 1,
  });

  const makeRealMixture = () => {
    const mixture = new Sample({
      id: 'mat-1',
      amountType: 'target',
      target_amount_value: 5,
      target_amount_unit: 'g',
      coefficient: 1,
      gas_type: 'off',
      sample_type: 'Mixture',
      reference: false,
      equivalent: 1,
    });
    const referenceComponent = new Component({});
    referenceComponent.reference = true;
    referenceComponent.amount_mol = 0.1;
    referenceComponent.component_properties = { relative_molecular_weight: 50 };
    referenceComponent.relative_molecular_weight = 50;
    mixture.initialComponents([referenceComponent]);
    mixture.sample_details = { reference_component_changed: false };
    return mixture;
  };

  const applyDirectEquivalentEdit = (material, equivalent = 0) => {
    const reference = {
      id: 'ref-1',
      reference: true,
      amount_value: 0,
      amount_mol: 0,
      coefficient: 1,
      gas_type: 'off',
    };
    const reaction = {
      referenceMaterial: reference,
      starting_materials: [reference],
      reactants: [material],
      reactant_sbmm_samples: [],
      solvents: [],
      products: [],
      findReactionSample: sinon.stub().returns(material),
    };
    const ctx = {
      props: { reaction },
      updatedReactionWithSample: ReactionUpdateHandler.prototype.updatedReactionWithSample,
      updatedSamplesForEquivalentChange:
        ReactionUpdateHandler.prototype.updatedSamplesForEquivalentChange,
      handleEquivalentBasedAmountUpdate:
        ReactionUpdateHandler.prototype.handleEquivalentBasedAmountUpdate,
      warnIfMixtureMassExceeded: sinon.spy(),
    };

    ReactionUpdateHandler.prototype.updatedReactionForEquivalentChange.call(ctx, {
      sampleID: material.id,
      equivalent,
      isSbmm: false,
    });

    return material;
  };

  it('does not run mixture user-edit handling during a locked-Eq rescale', () => {
    const reference = {
      id: 'ref-1',
      reference: true,
      amount_value: 0.2,
      amount_mol: 0.002,
      coefficient: 1,
      gas_type: 'off',
    };
    const mixture = makeRealMixture();
    mixture.equivalent = 2;
    mixture.sample_details = {
      reference_component_changed: true,
      previous_amount_mol: 0.07,
      previous_amount_g: 4,
    };
    mixture.getLockReactionEquivColumn = () => true;
    const reaction = {
      referenceMaterial: reference,
      updateReferenceAmountForLockedEquivalents: sinon.stub(),
    };
    const ctx = {
      props: { reaction },
      lockEquivColumn: true,
      handleEquivalentBasedAmountUpdate:
        ReactionUpdateHandler.prototype.handleEquivalentBasedAmountUpdate,
    };

    ReactionUpdateHandler.prototype.updatedSamplesForAmountChange.call(
      ctx,
      [mixture],
      reference,
      'reactants'
    );

    expect(mixture.amount_unit).toBe('g');
    expect(mixture.amount_g).toBeCloseTo(0.2, 10);
    expect(mixture.sample_details.reference_component_changed).toBe(true);
    expect(mixture.sample_details.previous_amount_mol).toBe(0.07);
    expect(mixture.sample_details.previous_amount_g).toBe(4);
    expect(mixture.reference_component.amount_mol).toBeCloseTo(0.004, 10);
  });

  it('keeps a zero-amount regular sample mol-primary after a direct zero Eq edit', () => {
    const material = new Sample({
      id: 'mat-1',
      amountType: 'target',
      target_amount_value: 0,
      target_amount_unit: 'g',
      purity: 1,
      molecule: { molecular_weight: 100 },
      coefficient: 1,
      gas_type: 'off',
      sample_type: 'Micromolecule',
      reference: false,
    });

    applyDirectEquivalentEdit(material);

    expect(material.amount_unit).toBe('mol');
    expect(material.amount_value).toBe(0);
    expect(material.equivalent).toBe(0);
  });

  it('keeps a zero-amount gas sample gram-primary after a direct zero Eq edit', () => {
    const gas = makeRealGas();
    gas.setAmountAndNormalizeToGram({ value: 0, unit: 'mol' });

    applyDirectEquivalentEdit(gas);

    expect(gas.amount_unit).toBe('g');
    expect(gas.amount_value).toBe(0);
    expect(gas.equivalent).toBe(0);
  });

  it('keeps a zero-amount mixture gram-primary after a direct zero Eq edit', () => {
    const mixture = makeRealMixture();
    mixture.setAmountAndNormalizeToGram({ value: 0, unit: 'mol' });

    applyDirectEquivalentEdit(mixture);

    expect(mixture.amount_unit).toBe('g');
    expect(mixture.amount_g).toBe(0);
    expect(mixture.amount_mol).toBe(0);
    expect(mixture.equivalent).toBe(0);
  });

  it('keeps Amount active when a locked Eq is rescaled from the reference', () => {
    const reference = new Sample({
      id: 'ref-1',
      amountType: 'target',
      target_amount_value: 0.1,
      target_amount_unit: 'g',
      purity: 1,
      molecule: { molecular_weight: 100 },
      coefficient: 1,
      gas_type: 'off',
      sample_type: 'Micromolecule',
      reference: true,
    });
    const material = new Sample({
      id: 'mat-1',
      amountType: 'target',
      target_amount_value: 0.2,
      target_amount_unit: 'g',
      purity: 1,
      molecule: { molecular_weight: 100 },
      coefficient: 1,
      gas_type: 'off',
      sample_type: 'Micromolecule',
      reference: false,
      equivalent: 2,
    });
    const reaction = {
      referenceMaterial: reference,
      starting_materials: [reference],
      reactants: [material],
      reactant_sbmm_samples: [],
      solvents: [],
      products: [],
      findReactionSample: sinon.stub().callsFake((sampleId) => (
        sampleId === reference.id ? reference : material
      )),
      updateReferenceAmountForLockedEquivalents: sinon.stub(),
    };
    const ctx = {
      props: { reaction },
      lockEquivColumn: true,
      updatedReactionWithSample: ReactionUpdateHandler.prototype.updatedReactionWithSample,
      updatedSamplesForEquivalentChange:
        ReactionUpdateHandler.prototype.updatedSamplesForEquivalentChange,
      handleEquivalentBasedAmountUpdate:
        ReactionUpdateHandler.prototype.handleEquivalentBasedAmountUpdate,
      warnIfMixtureMassExceeded: sinon.spy(),
    };

    ReactionUpdateHandler.prototype.updatedReactionForEquivalentChange.call(ctx, {
      sampleID: 'ref-1',
      equivalent: 1,
      isSbmm: false,
      isEquivalentEdit: false,
    });

    expect(reference.amount_unit).toBe('g');
    expect(reference.amount_g).toBeCloseTo(0.1, 10);
    expect(reference.amount_mol).toBeCloseTo(0.001, 10);
    expect(reference.equivalent).toBeCloseTo(1, 10);

    ReactionUpdateHandler.prototype.updatedReactionForEquivalentChange.call(ctx, {
      sampleID: 'mat-1',
      equivalent: 3,
      isSbmm: false,
    });

    expect(material.amount_unit).toBe('mol');
    expect(material.amount_g).toBeCloseTo(0.3, 10);
    expect(material.amount_mol).toBeCloseTo(0.003, 10);
    expect(material.equivalent).toBeCloseTo(3, 10);

    reference.setAmount({ value: 0.2, unit: 'g' });
    ReactionUpdateHandler.prototype.updatedSamplesForAmountChange.call(
      ctx,
      [material],
      reference,
      'reactants'
    );

    expect(material.amount_unit).toBe('mol');
    expect(material.amount_g).toBeCloseTo(0.6, 10);
    expect(material.amount_mol).toBeCloseTo(0.006, 10);
    expect(material.equivalent).toBeCloseTo(3, 10);
  });

  it('does not write an amount when the equivalent produces NaN', () => {
    const ctx = buildCtx();
    const material = makeMaterial();

    ReactionUpdateHandler.prototype.updatedSamplesForEquivalentChange.call(
      ctx,
      [material],
      { id: 'mat-1', equivalent: 'n.d', gas_type: 'off' },
      'reactants',
      { isEquivalentEdit: true }
    );

    expect(material.setAmount.called).toBe(false);
    expect(material.setAmountAndNormalizeToGram.called).toBe(false);
    expect(material.amount_mol).toBe(0.05);
    expect(material.amount_g).toBe(5);
  });

  it('sets a regular material amount in mol (unit=mol) so the Amount field is highlighted', () => {
    const ctx = buildCtx();
    const material = makeMaterial();

    ReactionUpdateHandler.prototype.updatedSamplesForEquivalentChange.call(
      ctx,
      [material],
      { id: 'mat-1', equivalent: 3, gas_type: 'off' },
      'reactants',
      { isEquivalentEdit: true }
    );

    // equivalent (3) * reference amount_mol (0.1) = 0.3 mol
    expect(material.setAmountAndNormalizeToGram.called).toBe(false);
    expect(material.setAmount.calledOnce).toBe(true);
    const arg = material.setAmount.firstCall.args[0];
    expect(arg.unit).toBe('mol');
    expect(Math.abs(arg.value - 0.3) < 1e-9).toBe(true);
  });

  it('keeps the gram-normalized path for a real gas material', () => {
    const ctx = buildCtx();
    const gas = makeRealGas();

    ReactionUpdateHandler.prototype.updatedSamplesForEquivalentChange.call(
      ctx,
      [gas],
      { id: 'mat-1', equivalent: 3, gas_type: 'gas' },
      'reactants',
      { isEquivalentEdit: true }
    );

    expect(gas.target_amount_unit).toBe('g');
    expect(gas.target_amount_value).toBeCloseTo(30, 10);
  });

  // Fallback branch: when the reference has no usable amount_mol, the new amount is derived
  // from the sample's own amount_mol (equivalent * sample.amount_mol) rather than from the
  // reference. It delegates to the same amount-update policy as the primary branch: a regular
  // material must stay in 'mol' (Amount highlighted), while gas/mixture samples retain their
  // specialized behavior.
  it('sets a regular material amount in mol via the fallback when the reference has no amount', () => {
    const ctx = buildCtx({ amount_mol: 0, coefficient: 1 });
    const material = makeMaterial({ amount_value: 5, amount_mol: 0.05 });

    ReactionUpdateHandler.prototype.updatedSamplesForEquivalentChange.call(
      ctx,
      [material],
      { id: 'mat-1', equivalent: 3, gas_type: 'off' },
      'reactants',
      { isEquivalentEdit: true }
    );

    // equivalent (3) * sample amount_mol (0.05) = 0.15 mol
    expect(material.setAmountAndNormalizeToGram.called).toBe(false);
    expect(material.setAmount.calledOnce).toBe(true);
    const arg = material.setAmount.firstCall.args[0];
    expect(arg.unit).toBe('mol');
    expect(Math.abs(arg.value - 0.15) < 1e-9).toBe(true);
  });

  it('keeps a real gas material gram-normalized in the no-reference fallback', () => {
    const ctx = buildCtx({ amount_mol: 0, coefficient: 1 });
    const gas = makeRealGas();

    ReactionUpdateHandler.prototype.updatedSamplesForEquivalentChange.call(
      ctx,
      [gas],
      { id: 'mat-1', equivalent: 3, gas_type: 'gas' },
      'reactants',
      { isEquivalentEdit: true }
    );

    expect(gas.target_amount_unit).toBe('g');
    expect(gas.target_amount_value).toBe(0);
  });

  it('updates a real mixture from its reference component MW in the fallback', () => {
    const ctx = buildCtx({ amount_mol: 0, coefficient: 1 });
    const mixture = makeRealMixture();

    ReactionUpdateHandler.prototype.updatedSamplesForEquivalentChange.call(
      ctx,
      [mixture],
      { id: 'mat-1', equivalent: 3, gas_type: 'off' },
      'reactants',
      { isEquivalentEdit: true }
    );

    expect(mixture.amount_unit).toBe('g');
    expect(mixture.amount_g).toBeCloseTo(15, 10);
    expect(mixture.amount_mol).toBeCloseTo(0.3, 10);
    expect(mixture.equivalent).toBe(0);
  });

  it('keeps a real gas sample gram-normalized during a render-time refresh', () => {
    const ctx = buildCtx();
    const gas = makeRealGas();

    ReactionUpdateHandler.prototype.updatedSamplesForEquivalentChange.call(
      ctx,
      [gas],
      { id: 'mat-1', equivalent: 3, gas_type: 'gas' },
      'reactants'
    );

    expect(gas.target_amount_unit).toBe('g');
    expect(gas.target_amount_value).toBeCloseTo(30, 10);
  });

  it('updates a real mixture from its reference component MW during a render-time refresh', () => {
    const ctx = buildCtx();
    const mixture = makeRealMixture();

    ReactionUpdateHandler.prototype.updatedSamplesForEquivalentChange.call(
      ctx,
      [mixture],
      { id: 'mat-1', equivalent: 3, gas_type: 'off' },
      'reactants'
    );

    expect(mixture.amount_unit).toBe('g');
    expect(mixture.amount_g).toBeCloseTo(15, 10);
    expect(mixture.amount_mol).toBeCloseTo(0.3, 10);
    expect(mixture.equivalent).toBeCloseTo(3, 10);
  });

  it('preserves the Mass highlight during a render-time refresh after a sample-detail save', () => {
    const ctx = buildCtx();
    const material = makeMaterial({ amount_unit: 'g' });

    ReactionUpdateHandler.prototype.updatedSamplesForEquivalentChange.call(
      ctx,
      [material],
      { id: 'mat-1', equivalent: 3, gas_type: 'off' },
      'reactants'
    );

    expect(material.setAmount.called).toBe(false);
    expect(material.setAmountAndNormalizeToGram.calledOnce).toBe(true);
  });

  it('preserves the Mass highlight in the no-reference fallback after a sample-detail save', () => {
    const ctx = buildCtx({ amount_mol: 0, coefficient: 1 });
    const material = makeMaterial({ amount_unit: 'g', amount_value: 5, amount_mol: 0.05 });

    ReactionUpdateHandler.prototype.updatedSamplesForEquivalentChange.call(
      ctx,
      [material],
      { id: 'mat-1', equivalent: 3, gas_type: 'off' },
      'reactants'
    );

    expect(material.setAmount.called).toBe(false);
    expect(material.setAmountAndNormalizeToGram.calledOnce).toBe(true);
  });

  it('preserves the Amount highlight during a render-time refresh when it is already active', () => {
    const ctx = buildCtx();
    const material = makeMaterial({ amount_unit: 'mol' });

    ReactionUpdateHandler.prototype.updatedSamplesForEquivalentChange.call(
      ctx,
      [material],
      { id: 'mat-1', equivalent: 3, gas_type: 'off' },
      'reactants'
    );

    expect(material.setAmountAndNormalizeToGram.called).toBe(false);
    expect(material.setAmount.calledOnce).toBe(true);
  });

  it('recalculates mass after a Sample Details purity change under locked Eq', () => {
    const ctx = buildCtx({ amount_mol: 0.001, coefficient: 1 });
    const sampleAttributes = {
      id: 'mat-1',
      amountType: 'target',
      target_amount_value: 0.2,
      target_amount_unit: 'g',
      purity: 1,
      molecule: { molecular_weight: 100 },
      coefficient: 1,
      gas_type: 'off',
      sample_type: 'Micromolecule',
      reference: false,
    };
    const material = new Sample(sampleAttributes);
    const editedSample = new Sample({ ...sampleAttributes, purity: 0.5, equivalent: 2 });

    expect(material.amount_mol).toBeCloseTo(0.002, 10);
    material.purity = editedSample.purity;
    expect(material.amount_mol).toBeCloseTo(0.001, 10);

    ReactionUpdateHandler.prototype.updatedSamplesForEquivalentChange.call(
      ctx,
      [material],
      editedSample,
      'reactants'
    );

    expect(material.amount_unit).toBe('g');
    expect(material.amount_g).toBeCloseTo(0.4, 10);
    expect(material.amount_mol).toBeCloseTo(0.002, 10);
    expect(material.equivalent).toBeCloseTo(2, 10);
  });

  it('does not update a regular sample when an SBMM sample has the same ID', () => {
    const ctx = buildCtx();
    const regularSample = makeMaterial();
    const editedSbmm = makeSbmm({ equivalent: 3 });

    ReactionUpdateHandler.prototype.updatedSamplesForEquivalentChange.call(
      ctx,
      [regularSample],
      editedSbmm,
      'reactants',
      { isEquivalentEdit: true }
    );

    expect(regularSample.setAmount.called).toBe(false);
    expect(regularSample.setAmountAndNormalizeToGram.called).toBe(false);
    expect(ctx.warnIfMixtureMassExceeded.called).toBe(false);
  });

  it('does not update an SBMM sample when a regular sample has the same ID', () => {
    const ctx = buildCtx();
    const sbmmSample = makeSbmm();
    const editedRegularSample = makeMaterial({ equivalent: 3 });

    ReactionUpdateHandler.prototype.updatedSamplesForEquivalentChange.call(
      ctx,
      [sbmmSample],
      editedRegularSample,
      'reactants',
      { isEquivalentEdit: true }
    );

    expect(sbmmSample.applyAmountFromEquivalent.called).toBe(false);
    expect(ctx.warnIfMixtureMassExceeded.called).toBe(false);
  });
});

// Regression tests for the second polymer code path:
// calculateEquivalentForProduct must route polymer products through checkMassPolymer
// instead of the MW-based equivalent formula (which gives 0 when amount_g is null).
describe('ReactionUpdateHandler#calculateEquivalentForProduct — polymer guard', () => {
  let gasStoreStub;

  const makeRef = () => ({
    amount_mol: 0.1,
    amount_g: 200,
    coefficient: 1,
    molecule: { molecular_weight: 100 },
    residues: [{ custom_info: { loading: 0.5 } }],
    contains_residues: true,
    loading: 0.5,
  });

  const buildCtx = (referenceMaterial) => {
    const checkMassPolymer = sinon.spy();
    const checkMassMolecule = sinon.stub().returns({ mFull: 55, errorMsg: null });
    const triggerNotification = sinon.spy();
    return {
      props: { reaction: { referenceMaterial } },
      checkMassMolecule,
      checkMassPolymer,
      triggerNotification,
    };
  };

  beforeEach(() => {
    gasStoreStub = sinon.stub(GasPhaseReactionStore, 'getState').returns({
      reactionVesselSizeValue: 0,
    });
  });

  afterEach(() => {
    gasStoreStub.restore();
  });

  it('calls checkMassPolymer for a polymer product (contains_residues=true)', () => {
    const ref = makeRef();
    const ctx = buildCtx(ref);
    const polymerProduct = {
      id: 'prod-1',
      contains_residues: true,
      gas_type: 'off',
      isGas: () => false,
      amount_g: null,
      molecule_molecular_weight: 2000,
      purity: 1,
    };

    ReactionUpdateHandler.prototype.calculateEquivalentForProduct.call(
      ctx,
      polymerProduct,
      ref,
      1.0
    );

    expect(ctx.checkMassPolymer.calledOnce).toBe(true);
  });

  it('does not call checkMassPolymer for a non-polymer product (contains_residues=false)', () => {
    const ref = makeRef();
    const ctx = buildCtx(ref);
    const normalProduct = {
      id: 'prod-2',
      contains_residues: false,
      gas_type: 'off',
      isGas: () => false,
      amount_g: 50,
      molecule_molecular_weight: 150,
      purity: 1,
    };

    ReactionUpdateHandler.prototype.calculateEquivalentForProduct.call(
      ctx,
      normalProduct,
      ref,
      1.0
    );

    expect(ctx.checkMassPolymer.called).toBe(false);
  });
});

// B3 regression: checkMassPolymer must not write Infinity/NaN when product has no mass
describe('ReactionUpdateHandler#checkMassPolymer — zero amount_g guard', () => {
  const makeRef = () => ({
    amount_mol: 0.025,
    amount_g: 50,
    coefficient: 1,
    contains_residues: true,
    loading: 0.5,
    residues: [{ custom_info: { loading: 0.5 } }],
    molecule: { molecular_weight: 100 },
  });

  it('does not write Infinity or NaN to loading when amount_g is 0', () => {
    const ref = makeRef();
    const product = {
      amount_g: 0,
      amount_mol: 0,
      equivalent: 0,
      molecule: { molecular_weight: 2000 },
      residues: [{ custom_info: { loading: null, loading_type: null } }],
    };
    const ctx = {
      calculateEquivalent: sinon.stub().returns(0.0),
    };

    ReactionUpdateHandler.prototype.checkMassPolymer.call(ctx, ref, product, {});

    const loading = product.residues[0].custom_info.loading;
    expect(loading === null || loading === undefined || Number.isFinite(loading)).toBe(true);
    expect(Number.isNaN(loading)).toBe(false);
  });

  it('sets equivalent even when amount_g is 0', () => {
    const ref = makeRef();
    const product = {
      amount_g: 0,
      amount_mol: 0,
      equivalent: 0.5,
      molecule: { molecular_weight: 2000 },
      residues: [{ custom_info: { loading: null, loading_type: null } }],
    };
    const ctx = {
      calculateEquivalent: sinon.stub().returns(0.0),
    };

    ReactionUpdateHandler.prototype.checkMassPolymer.call(ctx, ref, product, {});

    expect(product.equivalent).toBe(0.0);
  });
});

// The default residue of a product ('external' without a value) must not block the
// mass-difference loading; a loading the user chose must still be kept.
describe('ReactionUpdateHandler#checkMassPolymer — loading_type of the product residue', () => {
  // 0.025 mmol on 50 mg of resin; a 51 mg product of MW 150 gives equivalent 0.8
  const makeRef = () => ({
    amount_mol: 0.000025,
    amount_g: 0.05,
    coefficient: 1,
    contains_residues: true,
    loading: 0.5,
    residues: [{ custom_info: { loading: 0.5 } }],
    molecule: { molecular_weight: 100 },
  });

  const defaultProductResidue = () => {
    const sample = new Sample({ reaction_product: true });
    sample.setDefaultResidue();
    return sample.residues[0];
  };

  const runCheck = (residue) => {
    const product = {
      id: 'prod-1',
      amount_g: 0.051,
      amount_mol: 0,
      equivalent: 0,
      contains_residues: true,
      molecule: { molecular_weight: 150 },
      residues: [residue],
    };
    const ctx = { context: { notifications: { add: sinon.spy() } } };
    ctx.calculateEquivalent = ReactionUpdateHandler.prototype.calculateEquivalent.bind(ctx);
    ReactionUpdateHandler.prototype.checkMassPolymer.call(ctx, makeRef(), product, {});
    return product;
  };

  it('calculates the loading for the default residue of a new product', () => {
    const product = runCheck(defaultProductResidue());
    const { loading, loading_type: loadingType } = product.residues[0].custom_info;

    expect(product.equivalent).toBeCloseTo(0.8, 6);
    expect(loading).toBeCloseTo(0.3922, 4);
    expect(loadingType).toEqual('mass_diff');
  });

  it('calculates the loading when external_loading is the hstore string "0.0"', () => {
    const residue = defaultProductResidue();
    residue.custom_info.external_loading = '0.0';
    const product = runCheck(residue);

    expect(product.residues[0].custom_info.loading).toBeCloseTo(0.3922, 4);
  });

  it('keeps a loading the user entered as external estimation', () => {
    const residue = defaultProductResidue();
    Object.assign(residue.custom_info, { external_loading: '1.2', loading: '1.2' });
    const product = runCheck(residue);

    expect(product.residues[0].custom_info.loading).toEqual('1.2');
    expect(product.residues[0].custom_info.loading_type).toEqual('external');
  });

  it('keeps an elemental-analysis loading', () => {
    const residue = defaultProductResidue();
    Object.assign(residue.custom_info, { loading_type: 'found', loading: 0.7 });
    const product = runCheck(residue);

    expect(product.residues[0].custom_info.loading).toEqual(0.7);
    expect(product.residues[0].custom_info.loading_type).toEqual('found');
  });

  it('recalculates a residue already on mass_diff', () => {
    const residue = defaultProductResidue();
    Object.assign(residue.custom_info, { loading_type: 'mass_diff', loading: 0.1 });
    const product = runCheck(residue);

    expect(product.residues[0].custom_info.loading).toBeCloseTo(0.3922, 4);
  });
});

// B4 regression: yield clamp must not push to 100% when reference has no amount
describe('ReactionUpdateHandler#updatedSamplesForAmountChange — yield clamp with no reference amount', () => {
  let gasStoreStub;

  beforeEach(() => {
    gasStoreStub = sinon.stub(GasPhaseReactionStore, 'getState').returns({ reactionVesselSizeValue: 0 });
  });

  afterEach(() => {
    gasStoreStub.restore();
  });

  const makeRef = (amount_mol) => ({
    id: 'ref-1',
    reference: true,
    amount_mol,
    amount_g: amount_mol > 0 ? 50 : 0,
    amount_value: amount_mol > 0 ? 50 : 0,
    coefficient: 1,
    molecule: { molecular_weight: 100 },
    residues: [{ custom_info: { loading: 0.5 } }],
    contains_residues: true,
    loading: amount_mol > 0 ? 0.5 : 0,
    decoupled: false,
    gas_type: 'off',
  });

  const buildCtx = (ref) => {
    const checkMassPolymer = sinon.spy();
    const checkMassMolecule = sinon.stub().returns({ mFull: 55, errorMsg: null });
    const triggerNotification = sinon.spy();
    return {
      props: {
        reaction: {
          referenceMaterial: ref,
          updateReferenceAmountForLockedEquivalents: sinon.stub(),
        },
      },
      lockEquivColumn: false,
      checkMassMolecule,
      checkMassPolymer,
      triggerNotification,
    };
  };

  it('sets equivalent to 0 when reference has no amount and product has real mass', () => {
    const ref = makeRef(0);
    const ctx = buildCtx(ref);
    const product = {
      id: 'prod-1',
      contains_residues: false,
      gas_type: 'off',
      coefficient: 1,
      equivalent: NaN,
      amount_g: 30,
      amount_mol: 0.2,
      molecule_molecular_weight: 150,
      molecule: { molecular_weight: 150 },
      purity: 1,
      residues: [],
      decoupled: false,
      reference: false,
    };
    const reactant = {
      id: 'react-1',
      gas_type: 'off',
      amount_value: 100,
      amount_mol: 100,
      coefficient: 1,
      molecule_molecular_weight: 36.5,
      molecule: { molecular_weight: 36.5 },
      purity: 1,
      decoupled: false,
      reference: false,
      equivalent: 1,
      contains_residues: false,
    };

    ReactionUpdateHandler.prototype.updatedSamplesForAmountChange.call(
      ctx, [product], reactant, 'products'
    );

    expect(product.equivalent).toBe(0.0);
  });

  it('sets equivalent to 1.0 when product has real mass and reference has real amount with NaN equivalent', () => {
    const ref = makeRef(0.025);
    const ctx = buildCtx(ref);
    const product = {
      id: 'prod-1',
      contains_residues: false,
      gas_type: 'off',
      coefficient: 1,
      equivalent: NaN,
      amount_g: 30,
      amount_mol: 0.2,
      maxAmount: 100,
      molecule_molecular_weight: 150,
      molecule: { molecular_weight: 150 },
      purity: 1,
      residues: [],
      decoupled: false,
      reference: false,
    };
    const reactant = {
      id: 'react-1',
      gas_type: 'off',
      amount_value: 100,
      amount_mol: 100,
      coefficient: 1,
      molecule_molecular_weight: 36.5,
      molecule: { molecular_weight: 36.5 },
      purity: 1,
      decoupled: false,
      reference: false,
      equivalent: 1,
      contains_residues: false,
    };

    ReactionUpdateHandler.prototype.updatedSamplesForAmountChange.call(
      ctx, [product], reactant, 'products'
    );

    expect(product.equivalent).toBe(1.0);
  });
});

describe('ReactionUpdateHandler#resolveReactionVolumeForConcentrationOrWarn', () => {
  it('warns and returns null when no reaction volume can be resolved', () => {
    // Locked volume + no usable concentration-basis volume + all-solid materials =>
    // reactionVolumeForConcentration() is null. The edit must surface a
    // warning rather than silently proceed with an unusable volume.
    const reaction = { reactionVolumeForConcentration: () => null };
    const instance = { showReactionVolumeRequiredWarning: sinon.spy() };

    const result = ReactionUpdateHandler.prototype
      .resolveReactionVolumeForConcentrationOrWarn.call(instance, reaction);

    expect(result).toBe(null);
    expect(instance.showReactionVolumeRequiredWarning.calledOnce).toBe(true);
  });

  it('returns the volume without warning when one is available', () => {
    const reaction = { reactionVolumeForConcentration: () => 0.01 };
    const instance = { showReactionVolumeRequiredWarning: sinon.spy() };

    const result = ReactionUpdateHandler.prototype
      .resolveReactionVolumeForConcentrationOrWarn.call(instance, reaction);

    expect(result).toBe(0.01);
    expect(instance.showReactionVolumeRequiredWarning.called).toBe(false);
  });
});

describe('ReactionUpdateHandler vessel-size input', () => {
  const newHandler = (reaction, onInputChange) => {
    const handler = new ReactionUpdateHandler({
      reaction, onReactionChange: sinon.spy(), onLockEquivColChange: () => {},
    });
    handler.props.onInputChange = onInputChange;
    return handler;
  };

  ['updateVesselSize', 'updateVesselSizeOnBlur', 'updateVesselSizeOnPaste'].forEach((handler) => {
    const isPaste = handler === 'updateVesselSizeOnPaste';
    const inputEvent = (raw) => (isPaste ? {
      target: { value: '', selectionStart: 0, selectionEnd: 0 },
      clipboardData: { getData: () => raw },
      preventDefault: sinon.spy(),
    } : { target: { value: raw } });

    ['l', 'ml'].forEach((unit) => {
      const grouped = [
        ['1,000.5', '1000.5'],
        ['1.000,5', '1000.5'],
        ['12,345,678.90', '12345678.90'],
        ['12.345.678,90', '12345678.90'],
        ['1,000.50000000000000001', '1000.50000000000000001'],
      ];
      [
        ...(isPaste ? grouped : []),
        ['12,5', '12.5'],
        ['0', '0'],
        ['.5', '.5'],
        ['5.', '5.'],
        ['.', '.'],
        ['', ''],
      ].forEach(([raw, normalized]) => {
        it(`${handler} preserves ${JSON.stringify(raw)} as ${JSON.stringify(normalized)} in ${unit}`, () => {
          const onInputChange = sinon.spy();
          const reaction = Reaction.buildEmpty(1);
          reaction.vessel_size = { unit };
          const instance = newHandler(reaction, onInputChange);
          const handleMaterialsChange = sinon.stub(instance, 'handleMaterialsChange');

          instance[handler](inputEvent(raw));

          expect(onInputChange.calledOnceWithExactly('vesselSizeAmount', normalized)).toBe(true);
          if (handler === 'updateVesselSizeOnBlur' && normalized === '') {
            expect(handleMaterialsChange.called).toBe(false);
          } else {
            const numericValue = parseFloat(normalized) || 0;
            expect(handleMaterialsChange.calledOnceWithExactly({
              type: 'VesselSizeChanged',
              vesselSizeInLiters: unit === 'l' ? numericValue : numericValue * 0.001,
            })).toBe(true);
          }
        });
      });

      const rejected = ['1.2.5', '12.3.45', '1,,25', '12,5 ml', '500abc.2xyz', '1.013e5', '1,00.5', '-5', '−5'];
      if (!isPaste) { rejected.push('0.250,', '21.500,', ...grouped.map(([raw]) => raw)); }
      rejected.forEach((raw) => {
        it(`${handler} rejects ${JSON.stringify(raw)} and keeps the previous vessel size in ${unit}`, () => {
          const onInputChange = sinon.spy();
          const reaction = Reaction.buildEmpty(1);
          reaction.vessel_size = { amount: '42', unit };
          const instance = newHandler(reaction, onInputChange);
          const handleMaterialsChange = sinon.stub(instance, 'handleMaterialsChange');

          instance[handler](inputEvent(raw));

          expect(onInputChange.called).toBe(false);
          expect(handleMaterialsChange.called).toBe(false);
          expect(reaction.vessel_size).toEqual({ amount: '42', unit });
        });
      });
    });
  });

  it('keeps a typed 0.250 L vessel and gas amounts unchanged when a stray comma is added', () => {
    const reaction = Reaction.buildEmpty(1);
    reaction.vessel_size = { amount: '', unit: 'l' };
    const onInputChange = sinon.spy((field, value) => { reaction.vessel_size.amount = value; });
    const instance = newHandler(reaction, onInputChange);
    const handleMaterialsChange = sinon.stub(instance, 'handleMaterialsChange');
    ['0', '0.', '0.2', '0.25', '0.250'].forEach((value) => instance.updateVesselSize({ target: { value } }));
    onInputChange.resetHistory();
    handleMaterialsChange.resetHistory();

    instance.updateVesselSize({ target: { value: '0.250,' } });
    instance.updateVesselSizeOnBlur({ target: { value: reaction.vessel_size.amount } });

    expect(reaction.vessel_size.amount).toBe('0.250');
    expect(handleMaterialsChange.calledOnceWithExactly({
      type: 'VesselSizeChanged', vesselSizeInLiters: 0.25,
    })).toBe(true);
  });
});

describe('ReactionUpdateHandler#updatedSamplesForVesselSizeChange', () => {
  it('releases a feedstock preserveConcentration so it recomputes on vessel change', () => {
    const feedstock = {
      isFeedstock: () => true,
      isGas: () => false,
      preserveConcentration: true,
    };
    const instance = { calculateEquivalentForGasProduct: sinon.spy() };

    const [result] = ReactionUpdateHandler.prototype
      .updatedSamplesForVesselSizeChange.call(instance, [feedstock], 0.5);

    expect(result.preserveConcentration).toBe(false);
  });

  it('does not touch preserveConcentration on non-feedstock materials', () => {
    const reactant = {
      isFeedstock: () => false,
      isGas: () => false,
      preserveConcentration: true,
    };
    const instance = { calculateEquivalentForGasProduct: sinon.spy() };

    const [result] = ReactionUpdateHandler.prototype
      .updatedSamplesForVesselSizeChange.call(instance, [reactant], 0.5);

    expect(result.preserveConcentration).toBe(true);
  });
});

describe('ReactionUpdateHandler#switchVolumeLock', () => {
  it('releases preserved concentrations and toggles the lock', () => {
    const reaction = {
      isVolumeLocked: false,
      hasValidReactionVolume: true,
      resetPreservedConcentrationExcept: sinon.spy(),
    };
    const onInputChange = sinon.spy();
    const instance = {
      props: { reaction, onInputChange },
      showReactionVolumeRequiredWarning: sinon.spy(),
    };

    ReactionUpdateHandler.prototype.switchVolumeLock.call(instance);

    expect(reaction.resetPreservedConcentrationExcept.calledOnce).toBe(true);
    expect(onInputChange.calledOnceWith('lockReactionVolume', true)).toBe(true);
  });

  it('neither locks nor clears when locking without a valid volume', () => {
    const reaction = {
      isVolumeLocked: false,
      hasValidReactionVolume: false,
      resetPreservedConcentrationExcept: sinon.spy(),
    };
    const onInputChange = sinon.spy();
    const instance = {
      props: { reaction, onInputChange },
      showReactionVolumeRequiredWarning: sinon.spy(),
    };

    ReactionUpdateHandler.prototype.switchVolumeLock.call(instance);

    expect(instance.showReactionVolumeRequiredWarning.calledOnce).toBe(true);
    expect(reaction.resetPreservedConcentrationExcept.called).toBe(false);
    expect(onInputChange.called).toBe(false);
  });
});

describe('ReactionUpdateHandler#handleConcentrationModeChange', () => {
  it('releases preserved concentrations before recalculating with the new basis', () => {
    const reaction = {
      concentration_mode: Reaction.CONCENTRATION_MODES.REACTION_VOLUME,
      hasValidReactionVolume: true,
      resetPreservedConcentrationExcept: sinon.spy(),
      updateAllConcentrations: sinon.spy(),
    };
    const onInputChange = sinon.spy();
    const instance = {
      props: { reaction, onInputChange },
      showReactionVolumeRequiredWarning: sinon.spy(),
    };

    ReactionUpdateHandler.prototype.handleConcentrationModeChange.call(
      instance, Reaction.CONCENTRATION_MODES.SOLVENTS_ONLY
    );

    expect(reaction.resetPreservedConcentrationExcept.calledOnce).toBe(true);
    expect(reaction.concentration_mode).toBe(Reaction.CONCENTRATION_MODES.SOLVENTS_ONLY);
    expect(onInputChange.calledOnce).toBe(true);
    expect(reaction.updateAllConcentrations.calledOnce).toBe(true);
  });
});

describe('ReactionUpdateHandler#updateVolume', () => {
  it('releases preserved concentrations when changing an existing reaction-volume basis', () => {
    const reaction = {
      concentration_mode: Reaction.CONCENTRATION_MODES.REACTION_VOLUME,
      resetPreservedConcentrationExcept: sinon.spy(),
      updateAllConcentrations: sinon.spy(),
    };
    const onInputChange = sinon.spy();
    const instance = { props: { reaction, onInputChange } };

    ReactionUpdateHandler.prototype.updateVolume.call(instance, { value: 0.25 });

    expect(reaction.resetPreservedConcentrationExcept.calledOnce).toBe(true);
    expect(reaction.updateAllConcentrations.calledOnce).toBe(true);
    expect(reaction.resetPreservedConcentrationExcept.calledBefore(
      reaction.updateAllConcentrations
    )).toBe(true);
    expect(onInputChange.calledWith('volume', 0.25)).toBe(true);
    expect(onInputChange.calledWith('concentrationMode')).toBe(false);
  });

  it('records the volume without changing the basis or recomputing on a non-reaction-volume basis', () => {
    const reaction = {
      concentration_mode: Reaction.CONCENTRATION_MODES.SOLVENTS_ONLY,
      resetPreservedConcentrationExcept: sinon.spy(),
      updateAllConcentrations: sinon.spy(),
    };
    const onInputChange = sinon.spy();
    const instance = { props: { reaction, onInputChange } };

    ReactionUpdateHandler.prototype.updateVolume.call(instance, { value: 0.25 });

    expect(onInputChange.calledWith('volume', 0.25)).toBe(true);
    expect(onInputChange.calledWith('concentrationMode')).toBe(false);
    expect(reaction.resetPreservedConcentrationExcept.called).toBe(false);
    expect(reaction.updateAllConcentrations.called).toBe(false);
  });

  it('recomputes and warns when a set reaction volume is cleared on the reaction-volume basis', () => {
    const reaction = {
      concentration_mode: Reaction.CONCENTRATION_MODES.REACTION_VOLUME,
      volume: 5,
      resetPreservedConcentrationExcept: sinon.spy(),
      updateAllConcentrations: sinon.spy(),
    };
    const onInputChange = sinon.spy();
    const instance = {
      props: { reaction, onInputChange },
      showReactionVolumeRequiredWarning: sinon.spy(),
    };

    // NumeralInputWithUnitsCompo reports a cleared field as numeric 0, not ''.
    ReactionUpdateHandler.prototype.updateVolume.call(instance, { value: 0 });

    expect(reaction.updateAllConcentrations.calledOnce).toBe(true);
    expect(instance.showReactionVolumeRequiredWarning.calledOnce).toBe(true);
  });

  it('does not warn on a transient zero while typing a reaction volume from empty', () => {
    const reaction = {
      concentration_mode: Reaction.CONCENTRATION_MODES.REACTION_VOLUME,
      volume: null,
      resetPreservedConcentrationExcept: sinon.spy(),
      updateAllConcentrations: sinon.spy(),
    };
    const onInputChange = sinon.spy();
    const instance = {
      props: { reaction, onInputChange },
      showReactionVolumeRequiredWarning: sinon.spy(),
    };

    // Same callback shape as clearing (value 0), but no prior volume to remove.
    ReactionUpdateHandler.prototype.updateVolume.call(instance, { value: 0 });

    expect(reaction.updateAllConcentrations.calledOnce).toBe(true);
    expect(instance.showReactionVolumeRequiredWarning.called).toBe(false);
  });
});

describe('ReactionUpdateHandler#handleFixedVolumeConcentrationChange', () => {
  it('makes no change when the reaction volume cannot be resolved', () => {
    const reaction = {};
    const updatedSample = {
      concn: 0.5,
      setAmountFromConcentrationAndPreserve: sinon.spy(),
    };
    const instance = {
      props: { reaction },
      lockEquivColumn: false,
      resolveReactionVolumeForConcentrationOrWarn: sinon.stub().returns(null),
      updatedReactionWithSample: sinon.spy(),
      updatedSamplesForAmountChange: () => {},
    };

    const result = ReactionUpdateHandler.prototype
      .handleFixedVolumeConcentrationChange.call(instance, updatedSample, 2);

    expect(updatedSample.setAmountFromConcentrationAndPreserve.called).toBe(false);
    expect(instance.updatedReactionWithSample.called).toBe(false);
    expect(updatedSample.concn).toBe(0.5);
    expect(result).toBe(reaction);
  });

  it('applies the concentration when a reaction volume is available', () => {
    const reaction = {};
    const updatedReaction = {};
    const updatedSample = {
      concn: null,
      setAmountFromConcentrationAndPreserve: sinon.spy(),
    };
    const instance = {
      props: { reaction },
      lockEquivColumn: false,
      resolveReactionVolumeForConcentrationOrWarn: sinon.stub().returns(0.01),
      updatedReactionWithSample: sinon.stub().returns(updatedReaction),
      updatedSamplesForAmountChange: () => {},
    };

    const result = ReactionUpdateHandler.prototype
      .handleFixedVolumeConcentrationChange.call(instance, updatedSample, 2);

    expect(updatedSample.concn).toBe(2);
    expect(
      updatedSample.setAmountFromConcentrationAndPreserve.calledOnceWith(2, 0.01)
    ).toBe(true);
    expect(result).toBe(updatedReaction);
  });
});

describe('ReactionUpdateHandler#updatedReactionForConcentrationChange routing', () => {
  const buildInstance = (updatedSample, reactionOverrides = {}) => {
    const reaction = {
      gaseous: false,
      isVolumeLocked: false,
      findReactionSample: () => updatedSample,
      ...reactionOverrides,
    };
    return {
      props: { reaction },
      lockEquivColumn: false,
      guardConcentrationUpdate: sinon.stub().returns(true),
      handleFixedVolumeConcentrationChange: sinon.spy(),
      applyDerivedVolumeFromConcentration: sinon.spy(),
    };
  };

  it('derives the amount from a fixed volume when the sample has no amount', () => {
    const updatedSample = { amount_mol: 0, isFeedstock: () => false };
    const instance = buildInstance(updatedSample);

    ReactionUpdateHandler.prototype.updatedReactionForConcentrationChange.call(
      instance,
      { sampleID: 1, concentration: { value: 2 } }
    );

    expect(instance.handleFixedVolumeConcentrationChange.calledOnceWith(updatedSample, 2)).toBe(true);
    expect(instance.applyDerivedVolumeFromConcentration.called).toBe(false);
  });

  it('derives the reaction volume when the sample already has an amount', () => {
    const updatedSample = { amount_mol: 0.5, isFeedstock: () => false };
    const instance = buildInstance(updatedSample);

    ReactionUpdateHandler.prototype.updatedReactionForConcentrationChange.call(
      instance,
      { sampleID: 1, concentration: { value: 2 } }
    );

    expect(instance.applyDerivedVolumeFromConcentration.calledOnce).toBe(true);
    expect(instance.handleFixedVolumeConcentrationChange.called).toBe(false);
  });
});

// Regression tests for Bug 7 (ported from main after the update-handler refactor):
// Yield corrupted when a non-reference reactant amount changes in a polymer surface-chemistry reaction.
// Fix: updatedSamplesForAmountChange() now routes polymer products through checkMassPolymer
//      instead of the MW-based maxAmount formula when the product is NOT the updated sample.
describe('ReactionUpdateHandler#updatedSamplesForAmountChange — polymer product guard', () => {
  let gasStoreStub;

  // Polymer reference: surface-loaded starting material (is_partial=true)
  const makePolymerReference = () => ({
    id: 'ref-1',
    reference: true,
    amount_mol: 0.025,    // 0.5 mmol/g × 50 mg
    amount_g: 50,
    amount_value: 50,
    coefficient: 1,
    molecule: { molecular_weight: 100 },
    residues: [{ custom_info: { loading: 0.5 } }],
    contains_residues: true,
    loading: 0.5,
    decoupled: false,
    gas_type: 'off',
  });

  // Polymer product: resin-bound product with loading and a real yield
  const makePolymerProduct = (overrides = {}) => ({
    id: 'prod-1',
    contains_residues: true,
    gas_type: 'off',
    coefficient: 1,
    equivalent: 0.5,
    amount_g: 27,
    amount_mol: 0.012,
    molecule_molecular_weight: 2000,
    molecule: { molecular_weight: 2000 },
    purity: 1,
    residues: [{ custom_info: { loading: 0.4, loading_type: null } }],
    decoupled: false,
    reference: false,
    ...overrides,
  });

  // Non-polymer reactant whose amount the user changed
  const makeReactant = () => ({
    id: 'react-1',
    gas_type: 'off',
    amount_value: 200,
    amount_mol: 200,
    coefficient: 1,
    molecule_molecular_weight: 36.5,
    molecule: { molecular_weight: 36.5 },
    purity: 1,
    decoupled: false,
    reference: false,
    equivalent: 8000,
    contains_residues: false,
  });

  // Build a minimal fake handler instance for the method's this-context
  const buildCtx = (referenceMaterial, { lockEquivColumn = false } = {}) => {
    const checkMassPolymer = sinon.spy();
    const checkMassMolecule = sinon.stub().returns({ mFull: 55, errorMsg: null });
    const triggerNotification = sinon.spy();
    return {
      props: {
        reaction: {
          referenceMaterial,
          updateReferenceAmountForLockedEquivalents: sinon.stub(),
        },
      },
      lockEquivColumn,
      checkMassMolecule,
      checkMassPolymer,
      triggerNotification,
    };
  };

  beforeEach(() => {
    gasStoreStub = sinon.stub(GasPhaseReactionStore, 'getState').returns({
      reactionVesselSizeValue: 0,
    });
  });

  afterEach(() => {
    gasStoreStub.restore();
  });

  it('calls checkMassPolymer for a polymer product that is NOT the updated sample', () => {
    const ref = makePolymerReference();
    const ctx = buildCtx(ref);
    const product = makePolymerProduct();
    const reactant = makeReactant();

    ReactionUpdateHandler.prototype.updatedSamplesForAmountChange.call(
      ctx,
      [product],
      reactant,
      'products'
    );

    expect(ctx.checkMassPolymer.calledOnce).toBe(true);
  });

  it('does not call triggerNotification for a polymer product when a reactant amount changes', () => {
    const ref = makePolymerReference();
    const ctx = buildCtx(ref);
    const product = makePolymerProduct();
    const reactant = makeReactant();

    ReactionUpdateHandler.prototype.updatedSamplesForAmountChange.call(
      ctx,
      [product],
      reactant,
      'products'
    );

    expect(ctx.triggerNotification.called).toBe(false);
  });

  it('does not call checkMassPolymer for a non-polymer product (no regression)', () => {
    const ref = makePolymerReference();
    const ctx = buildCtx(ref);
    const normalProduct = makePolymerProduct({
      id: 'prod-2',
      contains_residues: false,
      molecule_molecular_weight: 150,
      molecule: { molecular_weight: 150 },
      residues: [],
    });
    const reactant = makeReactant();

    ReactionUpdateHandler.prototype.updatedSamplesForAmountChange.call(
      ctx,
      [normalProduct],
      reactant,
      'products'
    );

    expect(ctx.checkMassPolymer.called).toBe(false);
  });

  it('calls checkMassPolymer when the polymer product IS the updated sample', () => {
    // Ensures the pre-existing if-branch (sample.id === updatedSample.id) still works
    const ref = makePolymerReference();
    const ctx = buildCtx(ref);
    const product = makePolymerProduct();

    ReactionUpdateHandler.prototype.updatedSamplesForAmountChange.call(
      ctx,
      [product],
      product,  // updatedSample IS the polymer product
      'products'
    );

    expect(ctx.checkMassPolymer.calledOnce).toBe(true);
  });
});

// Regression tests for the second polymer code path:
// calculateEquivalentForProduct must route polymer products through checkMassPolymer
// instead of the MW-based equivalent formula (which gives 0 when amount_g is null).
describe('ReactionUpdateHandler#calculateEquivalentForProduct — polymer guard', () => {
  let gasStoreStub;

  const makeRef = () => ({
    amount_mol: 0.1,
    amount_g: 200,
    coefficient: 1,
    molecule: { molecular_weight: 100 },
    residues: [{ custom_info: { loading: 0.5 } }],
    contains_residues: true,
    loading: 0.5,
  });

  const buildCtx = (referenceMaterial) => {
    const checkMassPolymer = sinon.spy();
    const checkMassMolecule = sinon.stub().returns({ mFull: 55, errorMsg: null });
    const triggerNotification = sinon.spy();
    return {
      props: { reaction: { referenceMaterial } },
      checkMassMolecule,
      checkMassPolymer,
      triggerNotification,
    };
  };

  beforeEach(() => {
    gasStoreStub = sinon.stub(GasPhaseReactionStore, 'getState').returns({
      reactionVesselSizeValue: 0,
    });
  });

  afterEach(() => {
    gasStoreStub.restore();
  });

  it('calls checkMassPolymer for a polymer product (contains_residues=true)', () => {
    const ref = makeRef();
    const ctx = buildCtx(ref);
    const polymerProduct = {
      id: 'prod-1',
      contains_residues: true,
      gas_type: 'off',
      isGas: () => false,
      amount_g: null,
      molecule_molecular_weight: 2000,
      purity: 1,
    };

    ReactionUpdateHandler.prototype.calculateEquivalentForProduct.call(
      ctx,
      polymerProduct,
      ref,
      1.0
    );

    expect(ctx.checkMassPolymer.calledOnce).toBe(true);
  });

  it('does not call checkMassPolymer for a non-polymer product (contains_residues=false)', () => {
    const ref = makeRef();
    const ctx = buildCtx(ref);
    const normalProduct = {
      id: 'prod-2',
      contains_residues: false,
      gas_type: 'off',
      isGas: () => false,
      amount_g: 50,
      molecule_molecular_weight: 150,
      purity: 1,
    };

    ReactionUpdateHandler.prototype.calculateEquivalentForProduct.call(
      ctx,
      normalProduct,
      ref,
      1.0
    );

    expect(ctx.checkMassPolymer.called).toBe(false);
  });
});

// B3 regression: checkMassPolymer must not write Infinity/NaN when product has no mass
describe('ReactionUpdateHandler#checkMassPolymer — zero amount_g guard', () => {
  const makeRef = () => ({
    amount_mol: 0.025,
    amount_g: 50,
    coefficient: 1,
    contains_residues: true,
    loading: 0.5,
    residues: [{ custom_info: { loading: 0.5 } }],
    molecule: { molecular_weight: 100 },
  });

  it('does not write Infinity or NaN to loading when amount_g is 0', () => {
    const ref = makeRef();
    const product = {
      amount_g: 0,
      amount_mol: 0,
      equivalent: 0,
      molecule: { molecular_weight: 2000 },
      residues: [{ custom_info: { loading: null, loading_type: null } }],
    };
    const ctx = {
      calculateEquivalent: sinon.stub().returns(0.0),
    };

    ReactionUpdateHandler.prototype.checkMassPolymer.call(ctx, ref, product, {});

    const loading = product.residues[0].custom_info.loading;
    expect(loading === null || loading === undefined || Number.isFinite(loading)).toBe(true);
    expect(Number.isNaN(loading)).toBe(false);
  });

  it('sets equivalent even when amount_g is 0', () => {
    const ref = makeRef();
    const product = {
      amount_g: 0,
      amount_mol: 0,
      equivalent: 0.5,
      molecule: { molecular_weight: 2000 },
      residues: [{ custom_info: { loading: null, loading_type: null } }],
    };
    const ctx = {
      calculateEquivalent: sinon.stub().returns(0.0),
    };

    ReactionUpdateHandler.prototype.checkMassPolymer.call(ctx, ref, product, {});

    expect(product.equivalent).toBe(0.0);
  });
});

// B4 regression: yield clamp must not push to 100% when reference has no amount
describe('ReactionUpdateHandler#updatedSamplesForAmountChange — yield clamp with no reference amount', () => {
  let gasStoreStub;

  beforeEach(() => {
    gasStoreStub = sinon.stub(GasPhaseReactionStore, 'getState').returns({ reactionVesselSizeValue: 0 });
  });

  afterEach(() => {
    gasStoreStub.restore();
  });

  const makeRef = (amount_mol) => ({
    id: 'ref-1',
    reference: true,
    amount_mol,
    amount_g: amount_mol > 0 ? 50 : 0,
    amount_value: amount_mol > 0 ? 50 : 0,
    coefficient: 1,
    molecule: { molecular_weight: 100 },
    residues: [{ custom_info: { loading: 0.5 } }],
    contains_residues: true,
    loading: amount_mol > 0 ? 0.5 : 0,
    decoupled: false,
    gas_type: 'off',
  });

  const buildCtx = (ref) => {
    const checkMassPolymer = sinon.spy();
    const checkMassMolecule = sinon.stub().returns({ mFull: 55, errorMsg: null });
    const triggerNotification = sinon.spy();
    return {
      props: {
        reaction: {
          referenceMaterial: ref,
          updateReferenceAmountForLockedEquivalents: sinon.stub(),
        },
      },
      lockEquivColumn: false,
      checkMassMolecule,
      checkMassPolymer,
      triggerNotification,
    };
  };

  it('sets equivalent to 0 when reference has no amount and product has real mass', () => {
    const ref = makeRef(0);
    const ctx = buildCtx(ref);
    const product = {
      id: 'prod-1',
      contains_residues: false,
      gas_type: 'off',
      coefficient: 1,
      equivalent: NaN,
      amount_g: 30,
      amount_mol: 0.2,
      molecule_molecular_weight: 150,
      molecule: { molecular_weight: 150 },
      purity: 1,
      residues: [],
      decoupled: false,
      reference: false,
    };
    const reactant = {
      id: 'react-1',
      gas_type: 'off',
      amount_value: 100,
      amount_mol: 100,
      coefficient: 1,
      molecule_molecular_weight: 36.5,
      molecule: { molecular_weight: 36.5 },
      purity: 1,
      decoupled: false,
      reference: false,
      equivalent: 1,
      contains_residues: false,
    };

    ReactionUpdateHandler.prototype.updatedSamplesForAmountChange.call(
      ctx, [product], reactant, 'products'
    );

    expect(product.equivalent).toBe(0.0);
  });

  it('sets equivalent to 1.0 when product has real mass and reference has real amount with NaN equivalent', () => {
    const ref = makeRef(0.025);
    const ctx = buildCtx(ref);
    const product = {
      id: 'prod-1',
      contains_residues: false,
      gas_type: 'off',
      coefficient: 1,
      equivalent: NaN,
      amount_g: 30,
      amount_mol: 0.2,
      maxAmount: 100,
      molecule_molecular_weight: 150,
      molecule: { molecular_weight: 150 },
      purity: 1,
      residues: [],
      decoupled: false,
      reference: false,
    };
    const reactant = {
      id: 'react-1',
      gas_type: 'off',
      amount_value: 100,
      amount_mol: 100,
      coefficient: 1,
      molecule_molecular_weight: 36.5,
      molecule: { molecular_weight: 36.5 },
      purity: 1,
      decoupled: false,
      reference: false,
      equivalent: 1,
      contains_residues: false,
    };

    ReactionUpdateHandler.prototype.updatedSamplesForAmountChange.call(
      ctx, [product], reactant, 'products'
    );

    expect(product.equivalent).toBe(1.0);
  });
});

// Bug fix: checkMassMolecule must NOT fire material-loss warning when product has no mass entered.
// When user changes reference compound value with no product mass, massExperimental=0 which is
// always < mFull, causing a false positive. Fixed by guarding with massExperimental > 0.
describe('ReactionUpdateHandler#checkMassMolecule — no false material-loss warning', () => {
  let notificationStub;

  const buildInstance = () => {
    notificationStub = sinon.stub();
    const instance = Object.create(ReactionUpdateHandler.prototype);
    instance.context = { notifications: { add: notificationStub } };
    return instance;
  };

  const buildRef = (overrides = {}) => ({
    amount_mol: 0.01,
    amount_g: 1.0,
    decoupled: false,
    molecular_mass: 0,
    molecule: { molecular_weight: 100 },
    coefficient: 1,
    ...overrides,
  });

  const buildProduct = (overrides = {}) => ({
    amount_g: 0,
    contains_residues: true,
    decoupled: false,
    molecular_mass: 0,
    molecule: { molecular_weight: 200 },
    coefficient: 1,
    ...overrides,
  });

  it('does NOT fire warning when product mass is 0 and deltaM < 0 (expect weight loss)', () => {
    const instance = buildInstance();
    // deltaM = 50 - 100 = -50 (weight loss), mFull = 1.0 + 0.01*(-50) = 0.5
    // massExperimental = 0 → should NOT warn (zero = no value entered)
    const ref = buildRef({ molecule: { molecular_weight: 100 } });
    const product = buildProduct({ amount_g: 0, molecule: { molecular_weight: 50 } });
    instance.checkMassMolecule(ref, product);
    expect(notificationStub.called).toBe(false);
  });

  it('DOES fire warning when product mass is entered and is less than possible (weight loss)', () => {
    const instance = buildInstance();
    // deltaM = 50 - 100 = -50, mFull = 0.5g; entering 0.1g < 0.5g → should warn
    const ref = buildRef({ molecule: { molecular_weight: 100 } });
    const product = buildProduct({ amount_g: 0.1, molecule: { molecular_weight: 50 } });
    instance.checkMassMolecule(ref, product);
    expect(notificationStub.calledOnce).toBe(true);
    expect(notificationStub.firstCall.args[0].level).toBe('error');
  });

  it('does NOT fire warning when product mass is 0 and deltaM > 0 (expect weight gain)', () => {
    const instance = buildInstance();
    // deltaM = 200 - 100 = 100 (weight gain)
    const ref = buildRef({ molecule: { molecular_weight: 100 } });
    const product = buildProduct({ amount_g: 0, molecule: { molecular_weight: 200 } });
    instance.checkMassMolecule(ref, product);
    expect(notificationStub.called).toBe(false);
  });
});

// S1 fix: calculateEquivalent/checkMassMolecule run once per polymer product per
// recompute pass (a single edit can touch every product in the reaction), so their
// notifications.add calls need a stable uid — otherwise react-hot-toast stacks one
// toast per product instead of collapsing repeats of the same underlying condition.
describe('ReactionUpdateHandler#checkMassMolecule / #calculateEquivalent — toast dedupe uid', () => {
  let notificationStub;

  const buildInstance = () => {
    notificationStub = sinon.stub();
    const instance = Object.create(ReactionUpdateHandler.prototype);
    instance.context = { notifications: { add: notificationStub } };
    return instance;
  };

  const buildRef = (overrides = {}) => ({
    amount_mol: 0.01,
    amount_g: 1.0,
    decoupled: false,
    molecular_mass: 0,
    molecule: { molecular_weight: 100 },
    coefficient: 1,
    ...overrides,
  });

  const buildProduct = (overrides = {}) => ({
    id: 1,
    amount_g: 0.1,
    contains_residues: true,
    decoupled: false,
    molecular_mass: 0,
    molecule: { molecular_weight: 50 },
    coefficient: 1,
    ...overrides,
  });

  it('checkMassMolecule uses distinct uids for distinct products', () => {
    const instance = buildInstance();
    const ref = buildRef({ molecule: { molecular_weight: 100 } });
    instance.checkMassMolecule(ref, buildProduct({ id: 11 }));
    instance.checkMassMolecule(ref, buildProduct({ id: 22 }));
    expect(notificationStub.calledTwice).toBe(true);
    expect(notificationStub.firstCall.args[0].uid).toBe('polymer-mass-error-11');
    expect(notificationStub.secondCall.args[0].uid).toBe('polymer-mass-error-22');
  });

  it('checkMassMolecule uses the same uid across repeat passes for the same product', () => {
    const instance = buildInstance();
    const ref = buildRef({ molecule: { molecular_weight: 100 } });
    const product = buildProduct({ id: 33 });
    instance.checkMassMolecule(ref, product);
    instance.checkMassMolecule(ref, product);
    expect(notificationStub.calledTwice).toBe(true);
    expect(notificationStub.firstCall.args[0].uid).toBe('polymer-mass-error-33');
    expect(notificationStub.secondCall.args[0].uid).toBe('polymer-mass-error-33');
  });

  it('calculateEquivalent uids the "no residues on reference" toast by reference id', () => {
    const instance = buildInstance();
    const ref = buildRef({ contains_residues: false, id: 44 });
    instance.calculateEquivalent(ref, buildProduct());
    expect(notificationStub.calledOnce).toBe(true);
    expect(notificationStub.firstCall.args[0].uid).toBe('polymer-equivalent-no-residues-44');
  });

  it('calculateEquivalent uids the "no loading on reference" toast by reference id', () => {
    const instance = buildInstance();
    const ref = buildRef({ contains_residues: true, loading: 0, id: 55 });
    instance.calculateEquivalent(ref, buildProduct());
    expect(notificationStub.calledOnce).toBe(true);
    expect(notificationStub.firstCall.args[0].uid).toBe('polymer-equivalent-no-loading-55');
  });
});
