/* global describe, context, it */

import expect from 'expect';
import sinon from 'sinon';
import SampleFactory from 'factories/SampleFactory';
import Sample from 'src/models/Sample.js';
import Reaction from 'src/models/Reaction';
import Component from 'src/models/Component';
import MoleculesFetcher from 'src/fetchers/MoleculesFetcher';
import ComponentStore from 'src/stores/alt/stores/ComponentStore';
// App imports resolve through the repository root across the spec package boundary.
// eslint-disable-next-line import/no-extraneous-dependencies
import SampleForm from 'src/apps/mydb/elements/details/samples/propertiesTab/SampleForm';

describe('Sample', async () => {
  const referenceSample = await SampleFactory.build('SampleFactory.water_100g');
  const product = await SampleFactory.build('SampleFactory.water_100g');

  describe('mixture amount snapshots', () => {
    it('stores null for an unavailable amount instead of a display placeholder', () => {
      const sample = new Sample({
        sample_type: 'Mixture', amount_value: 0.5, amount_unit: 'g',
      });
      sample.setAmount({ value: 9, unit: 'g' });
      expect(sample.sample_details.previous_amount_mol).toBe(null);
      expect(sample.sample_details.previous_amount_g).toBe(0.5);
    });

    it('retains numeric reference-component amounts in snapshots', () => {
      const sample = new Sample({ sample_type: 'Mixture', amount_value: 10, amount_unit: 'g' });
      sample.initialComponents([new Component({ id: 1, reference: true, relative_molecular_weight: 5000 })]);
      sample.setAmount({ value: 5, unit: 'g' });
      expect(sample.sample_details.previous_amount_mol).toBeCloseTo(0.002, 10);
      expect(sample.sample_details.previous_amount_g).toBe(10);
    });
  });

  describe('fixed-mass product ratio rollback', () => {
    ['target', 'real'].forEach((amountType) => {
      ['ratio', 'liquid properties', 'volume'].forEach((missing) => {
        it(`keeps ${amountType} data when a ratio edit cannot redistribute mass because of ${missing}`, () => {
          const sample = new Sample({
            id: 'ratio-product', sample_type: 'Mixture', amountType, amount_value: 10, amount_unit: 'g',
            sample_details: { total_mixture_volume_l: 0 },
          });
          sample.initialComponents([100, 200, 300].map((weight, index) => new Component({
            id: index + 1, position: index, reference: index === 0,
            material_group: index === 2 ? 'liquid' : 'solid', equivalent: [1, 1, 2][index],
            amount_mol: 10 * [1, 1, 2][index] / 900, density: index === 2 ? 0.8 : 0,
            purity: 1, molecule: { molecular_weight: weight },
          })));
          sample.belongTo = new Reaction({ type: 'reaction', products: [sample] });
          if (missing === 'ratio') sample.components[2].equivalent = 'n.d';
          else if (missing === 'liquid properties') sample.components[2].density = 0;
          else sample.sample_details.total_mixture_volume_l = 0.02;
          sample.updateChecksum();
          const before = JSON.parse(JSON.stringify(sample.serializeMaterial()));

          const applied = sample.updateComponentRatio(sample.components[1], 2, 'solid');

          expect(applied).toBe(false);
          expect(JSON.parse(JSON.stringify(sample.serializeMaterial()))).toEqual(before);
          expect(sample.isPendingToSave).toBe(false);
        });
      });
    });
  });

  describe('legacy mixture input units', () => {
    [
      ['mol', 'l'], ['l', 'mol'], ['mol', 'g'], ['g', 'l'], ['g', 'g'],
    ].forEach(([target, real]) => {
      it(`remembers target=${target} and real=${real} independently without dirtying the sample`, () => {
        const details = Object.freeze({ note: 'Keep this detail' });
        const sample = new Sample({
          id: 245, sample_type: 'Mixture', is_new: false,
          target_amount_value: 0.02, target_amount_unit: target,
          real_amount_value: 0.01, real_amount_unit: real, sample_details: details,
        });
        const expected = {};
        if (target !== 'g') expected.target = target;
        if (real !== 'g') expected.real = real;

        expect(sample.sample_details.reaction_amount_input_units || {}).toEqual(expected);
        expect(sample.sample_details.note).toBe('Keep this detail');
        expect(details).toEqual({ note: 'Keep this detail' });
        expect(sample.isEdited).toBe(false);
        expect(sample.isPendingToSave).toBe(false);
      });
    });

    ['target', 'real'].forEach((amountType) => {
      it(`records a ${amountType} unit supplied through the active amount proxy`, () => {
        const sample = new Sample({
          id: 245, sample_type: 'Mixture', amountType, amount_value: 0.02, amount_unit: 'mol',
        });
        expect(sample.sample_details.reaction_amount_input_units).toEqual({ [amountType]: 'mol' });
        expect(sample.isPendingToSave).toBe(false);
      });
    });

    it('fills only missing entries and never modifies the supplied metadata', () => {
      const units = Object.freeze({ real: 'g' });
      const details = Object.freeze({ reaction_amount_input_units: units });
      const sample = new Sample({
        id: 245, sample_type: 'Mixture', target_amount_unit: 'l', real_amount_unit: 'mol',
        sample_details: details,
      });
      expect(sample.sample_details.reaction_amount_input_units).toEqual({ target: 'l', real: 'g' });
      expect(units).toEqual({ real: 'g' });
      expect(sample.isPendingToSave).toBe(false);
    });
  });

  describe('legacy mixture reference state', () => {
    const legacyData = (amountType, unit = 'mol', previousMass = 10, amount = { g: 10, mol: 0.02, l: 0.01 }[unit]) => ({
      id: 42, sample_type: 'Mixture', amountType, density: 1, molarity_value: 0,
      [`${amountType}_amount_unit`]: unit, [`${amountType}_amount_value`]: amount,
      sample_details: { reference_component_changed: true, previous_amount_mol: 0.04, previous_amount_g: previousMass },
    });
    const referenceComponents = (amountMol = 0.04) => [new Component({
      id: 1, position: 0, reference: true, equivalent: 1, relative_molecular_weight: 250, amount_mol: amountMol,
    })];

    [0, 10].forEach((previousMass) => {
      it(`does not replace a stored molar quantity during construction, snapshot=${previousMass}`, () => {
        const sample = new Sample(legacyData('target', 'mol', previousMass));
        expect(sample.amount_unit).toBe('mol');
        expect(sample.amount_value).toBe(0.02);
        expect(sample.sample_details.reference_component_changed).toBe(true);
        expect(sample.isPendingToSave).toBe(false);
      });
    });

    ['target', 'real'].forEach((amountType) => {
      ['g', 'mol', 'l'].forEach((unit) => {
        [false, true].forEach((lock) => {
          it(`normalizes ${amountType} with its actual reaction lock, unit=${unit}, lock=${lock}`, () => {
            const state = ComponentStore.getState();
            const stub = sinon.stub(ComponentStore, 'getState').returns({
              ...state, lockReactionEquivColumnByReaction: { 101: lock, 999: !lock },
            });
            try {
              const data = legacyData(amountType, unit);
              data.tag = { taggable_data: { reaction_id: 999 } };
              // Put id last to verify child initialization does not depend on payload key order.
              const reaction = new Reaction({ products: [data], id: 101 });
              const sample = reaction.products[0];
              const expectedMass = unit === 'mol' && lock ? 5 : 10;
              expect(reaction.isPendingToSave).toBe(false);
              sample.initialComponents(referenceComponents(expectedMass / 250));

              expect(sample.sample_details.reference_component_changed).toBe(false);
              if (unit !== 'g') expect(sample.sample_details.reaction_amount_input_units[amountType]).toBe(unit);
              expect(data.sample_details.reference_component_changed).toBe(true);
              expect(sample.amount_g).toBeCloseTo(expectedMass, 12);
              expect(sample.amount_mol).toBeCloseTo(expectedMass / 250, 12);
              expect(sample.isPendingToSave).toBe(false);

              const payload = sample.serializeMaterial();
              // A settled quantity must survive reopening even if the UI lock changes.
              stub.returns({ ...state, lockReactionEquivColumnByReaction: { 101: !lock } });
              const reloadedReaction = new Reaction({ id: 101, products: [payload] });
              const reloaded = reloadedReaction.products[0];
              reloaded.initialComponents(payload.components.map(Component.deserializeData));
              expect(reloaded.amount_g).toBeCloseTo(expectedMass, 12);
              expect(reloaded.amount_mol).toBeCloseTo(expectedMass / 250, 12);
              expect(reloaded.sample_details.reference_component_changed).toBe(false);
              expect(reloaded.isPendingToSave).toBe(false);
            } finally {
              stub.restore();
            }
          });
        });
      });

      it(`keeps the current ${amountType} molar quantity when the previous mass is zero`, () => {
        const sample = new Sample(legacyData(amountType, 'mol', 0));
        sample.initialComponents(referenceComponents(0.02));

        expect(sample.amount_value).toBe(0.02);
        expect(sample.amount_unit).toBe('mol');
        expect(sample.amount_g).toBe(5);
        expect(sample.sample_details.reference_component_changed).toBe(false);
        const payload = sample.serializeMaterial();
        expect(payload[`${amountType}_amount_value`]).toBe(0.02);
        expect(payload[`${amountType}_amount_unit`]).toBe('mol');
        expect(sample.isPendingToSave).toBe(false);
      });

      it(`keeps an explicit zero ${amountType} quantity despite a positive previous mass`, () => {
        const sample = new Sample(legacyData(amountType, 'mol', 10, 0));
        sample.initialComponents(referenceComponents(0));

        expect(sample.amount_value).toBe(0);
        expect(sample.amount_g).toBe(0);
        expect(sample.isPendingToSave).toBe(false);
      });

      it(`preserves unresolved ${amountType} data until the linked reaction is known`, () => {
        const data = legacyData(amountType);
        data.tag = { taggable_data: { resources: [{ resource_context_type: 'Reaction', resource_context_id: 101 }] } };
        const sample = new Sample(data);
        sample.initialComponents(referenceComponents());
        sample.prepareMixtureForSave();

        const payload = sample.serializeMaterial();
        expect(payload[`${amountType}_amount_value`]).toBe(0.02);
        expect(payload[`${amountType}_amount_unit`]).toBe('mol');
        expect(payload.sample_details.reference_component_changed).toBe(true);
        expect(sample.sample_details.reference_component_changed).toBe(true);
        expect(sample.isPendingToSave).toBe(false);
      });
    });

    it('reloads a stock liquid component without halving its entered volume', () => {
      const sample = new Sample({ sample_type: 'Mixture', parent_id: 1, amount_value: 1, amount_unit: 'g' });
      const component = new Component({
        id: 2, position: 0, reference: true, material_group: 'liquid', purity: 0.5,
        amount_mol: 0.005, amount_l: 0.01, relative_molecular_weight: 200,
        density: 0, starting_molarity_value: 1, molecule: { molecular_weight: 100 },
      });
      sample.initialComponents([component]);
      expect(component.amount_l).toBeCloseTo(0.01, 12);
      sample.initialComponents([Component.deserializeData(component.serializeComponent())]);
      expect(sample.components[0].amount_l).toBeCloseTo(0.01, 12);
    });
  });

  describe('Sample.updateSampleType()', () => {
    it('clears inherited density and molarity when a single molecule becomes a mixture', () => {
      const sample = new Sample({
        sample_type: 'Micromolecule', amount_value: 7.26, amount_unit: 'g', density: 0.864, molarity_value: 2,
      });

      sample.updateSampleType('Mixture');

      expect(sample.isMixture()).toBe(true);
      expect(sample.density).toBe(0);
      expect(sample.molarity_value).toBe(0);
      expect(sample.amount_g).toBe(7.26);
    });

    ['l', 'mol'].forEach((unit) => {
      it(`preserves known mass when clearing a single molecule's ${unit} conversion basis`, () => {
        const sample = new Sample({
          sample_type: 'Micromolecule', amount_value: unit === 'l' ? 0.01 : 0.05, amount_unit: unit,
          density: 0.8, molarity_value: 0, purity: 0.5, molecule: { molecular_weight: 100 },
        });
        const massG = sample.amount_g;

        sample.updateSampleType('Mixture');

        expect(sample.amount_unit).toBe('g');
        expect(sample.amount_g).toBeCloseTo(massG, 12);
        expect(sample.density).toBe(0);
        expect(sample.molarity_value).toBe(0);
      });
    });

    it('retains calculated density when reselecting the mixture type', () => {
      const sample = new Sample({ sample_type: 'Mixture', density: 0.864 });

      sample.updateSampleType('Mixture');

      expect(sample.density).toBe(0.864);
    });

    it('retains single-molecule density and molarity when reselecting its type', () => {
      const sample = new Sample({ sample_type: 'Micromolecule', density: 0.864, molarity_value: 2 });

      sample.updateSampleType('Micromolecule');

      expect(sample.density).toBe(0.864);
      expect(sample.molarity_value).toBe(2);
    });
  });

  describe('Sample single-molecule conversion through the form', () => {
    let sandbox;

    beforeEach(() => { sandbox = sinon.createSandbox(); });
    afterEach(() => { sandbox.restore(); });

    const quantities = [
      { name: 'grams', value: 0.587, unit: 'g', density: 0.864, molarity: 0 },
      { name: 'millimoles', value: 0.005, unit: 'mol', density: 0.864, molarity: 0 },
      { name: 'milliliters', value: 0.00068, unit: 'l', density: 0.864, molarity: 0 },
      { name: 'stock molarity', value: 0.00068, unit: 'l', density: 0, molarity: 0.5 },
    ];

    ['target', 'real'].forEach((amountType) => {
      quantities.forEach(({ name, value, unit, density, molarity }) => {
        it(`keeps the known ${amountType} mass after component creation from ${name}`, async () => {
          const molecule = { id: 501, cano_smiles: 'CCCC(C)CO', molecular_weight: 102.2, molfile: 'source molfile' };
          const sample = new Sample({
            id: 315, sample_type: 'Micromolecule', amountType, purity: 1, density, molarity_value: molarity,
            [`${amountType}_amount_value`]: value, [`${amountType}_amount_unit`]: unit,
            molecule, molfile: molecule.molfile,
          });
          const knownMass = sample.amount_g;
          const fetch = sandbox.stub(MoleculesFetcher, 'fetchBySmi').resolves(molecule);
          const create = sandbox.spy(sample, 'createComponentsFromCurrentSample');
          const form = Object.create(SampleForm.prototype);
          form.props = { sample, handleSampleChanged: sinon.spy() };
          form.setState = (state) => { form.state = { ...form.state, ...state }; };

          form.handleSampleTypeChanged({ value: 'Mixture', label: 'Mixture' });
          await create.firstCall.returnValue;

          sinon.assert.calledOnce(fetch);
          expect(sample.components).toHaveLength(1);
          expect(sample.amount_unit).toBe('g');
          expect(sample.amount_g).toBeCloseTo(knownMass, 12);
          expect(sample.total_mixture_mass_g).toBeCloseTo(knownMass, 12);
          expect(sample.density).toBe(0);
          expect(sample.molarity_value).toBe(0);
          expect(sample.components[0].amount_mol).toBe(0);
          expect(sample.components[0].amount_g).toBe(0);
          expect(sample.components[0].amount_l).toBe(0);
          expect(sample.components[0].equivalent).toBe(1);
          sinon.assert.calledTwice(form.props.handleSampleChanged);

          const payload = JSON.parse(JSON.stringify(sample.serializeMaterial()));
          expect(payload[`${amountType}_amount_value`]).toBeCloseTo(knownMass, 12);
          expect(payload[`${amountType}_amount_unit`]).toBe('g');
          const reopened = new Sample(payload);
          reopened.initialComponents(payload.components.map(Component.deserializeData));
          expect(reopened.amount_g).toBeCloseTo(knownMass, 12);
        });
      });
    });

    it('keeps the latest mass entered while component molecules are loading', async () => {
      const molecule = { id: 501, cano_smiles: 'CCO', molecular_weight: 46 };
      const sample = new Sample({
        sample_type: 'Micromolecule', amount_value: 3, amount_unit: 'g', molecule,
      });
      let resolveMolecule;
      sandbox.stub(MoleculesFetcher, 'fetchBySmi').returns(new Promise((resolve) => { resolveMolecule = resolve; }));
      sample.updateSampleType('Mixture');
      const conversion = sample.createComponentsFromCurrentSample();

      sample.setAmount({ value: 4, unit: 'g' });
      resolveMolecule(molecule);
      await conversion;

      expect(sample.amount_g).toBe(4);
      expect(sample.total_mixture_mass_g).toBe(4);
      expect(sample.components[0].amount_mol).toBe(0);
    });

    it('keeps a molar quantity with less than full purity as known physical mass', async () => {
      const molecule = { id: 501, cano_smiles: 'CCO', molecular_weight: 46 };
      const sample = new Sample({
        sample_type: 'Micromolecule', amount_value: 0.005, amount_unit: 'mol', purity: 0.5, molecule,
      });
      const knownMass = sample.amount_g;
      sandbox.stub(MoleculesFetcher, 'fetchBySmi').resolves(molecule);
      sample.updateSampleType('Mixture');

      await sample.createComponentsFromCurrentSample();

      expect(sample.amount_g).toBeCloseTo(knownMass, 12);
      expect(sample.purity).toBe(0.5);
      expect(sample.components[0].amount_mol).toBe(0);
    });

    it('keeps zero quantities finite when converting an empty sample', async () => {
      const molecule = { id: 501, cano_smiles: 'CCO', molecular_weight: 46 };
      const sample = new Sample({
        sample_type: 'Micromolecule', amount_value: 0, amount_unit: 'g', molecule,
      });
      sandbox.stub(MoleculesFetcher, 'fetchBySmi').resolves(molecule);
      sample.updateSampleType('Mixture');

      await sample.createComponentsFromCurrentSample();

      expect(sample.amount_g).toBe(0);
      expect(sample.components[0].amount_mol).toBe(0);
      expect(sample.components[0].amount_g).toBe(0);
      expect(sample.components[0].amount_l).toBe(0);
    });

    it('keeps unallocated mass when a compound has multiple structure fragments', async () => {
      const sample = new Sample({
        sample_type: 'Micromolecule', amount_value: 3, amount_unit: 'g', purity: 1,
        density: 0.8, molarity_value: 0, molecule: { cano_smiles: 'CCO.CC' },
      });
      sandbox.stub(MoleculesFetcher, 'fetchBySmi').callsFake(async (smiles) => ({
        id: smiles === 'CCO' ? 1 : 2, cano_smiles: smiles, molecular_weight: 46,
      }));
      sample.updateSampleType('Mixture');

      await sample.createComponentsFromCurrentSample();

      expect(sample.amount_g).toBe(3);
      expect(sample.total_mixture_mass_g).toBe(3);
      expect(sample.components).toHaveLength(2);
      expect(sample.components.map((component) => component.amount_mol)).toEqual([0, 0]);
    });

    it('keeps the known mass if the molecule lookup fails during conversion', async () => {
      const sample = new Sample({
        sample_type: 'Micromolecule', amount_value: 3, amount_unit: 'g',
        molecule: { cano_smiles: 'CCO', molecular_weight: 46 },
      });
      sandbox.stub(MoleculesFetcher, 'fetchBySmi').resolves(undefined);
      sample.updateSampleType('Mixture');

      await sample.createComponentsFromCurrentSample();

      expect(sample.amount_g).toBe(3);
      expect(sample.total_mixture_mass_g).toBe(3);
    });
  });

  describe('Sample.calculateMaxAmount()', () => {
    context('when input is valid', () => {
      it('returns amount of 100', () => {
        product.coefficient = 1;
        referenceSample.coefficient = 1;
        product.calculateMaxAmount(referenceSample);

        expect(product.maxAmount).toBeCloseTo(100, 5);
      });
    });

    context('when product coefficient is two', () => {
      it('returns amount of 200', () => {
        product.coefficient = 2;
        referenceSample.coefficient = 1;
        product.calculateMaxAmount(referenceSample);
        expect(product.maxAmount).toBeCloseTo(200, 5);
      });
    });

    context('when product coefficient is zero', () => {
      it('amount is 100 because zero coefficient was set to one', () => {
        product.coefficient = 0;
        referenceSample.coefficient = 1;
        product.calculateMaxAmount(referenceSample);
        expect(product.maxAmount).toBeCloseTo(100, 5);
      });
    });

    context('when reference coefficient is four', () => {
      it('returns amount of 25', () => {
        product.coefficient = 1;
        referenceSample.coefficient = 4;
        product.calculateMaxAmount(referenceSample);

        expect(product.maxAmount).toBeCloseTo(25, 5);
      });
    });
  });

  describe('Sample.copyFromSampleAndCollectionId()', () => {
    it('should copy amount_value when sample_type is Mixture', () => {
      const sample = new Sample();
      sample.sample_type = 'Mixture';
      sample.amount_value = 50;
      sample.buildCopy = () => new Sample(); // Ensure buildCopy returns a Sample instance

      const collectionId = 123;
      const newSample = Sample.copyFromSampleAndCollectionId(sample, collectionId);

      expect(newSample.amount_value).toEqual(50);
    });

    it('should NOT copy amount_value when sample_type is not Mixture', () => {
      const sample = new Sample();
      sample.sample_type = 'Solid';
      sample.amount_value = 50;
      sample.buildCopy = () => new Sample(); // Ensure buildCopy returns a Sample instance

      const collectionId = 123;
      const newSample = Sample.copyFromSampleAndCollectionId(sample, collectionId);

      expect(newSample.amount_value).toBeUndefined();
    });
  });

  describe('Sample.isMixtureLiquid()', () => {
    it('returns false when not a mixture', () => {
      const s = new Sample();
      s.sample_type = 'Solid';
      expect(s.isMixtureLiquid()).toBe(false);
    });

    it('returns true when solvents are present', () => {
      const s = new Sample();
      s.sample_type = 'Mixture';
      s.solvent = [{ id: 1 }];
      expect(s.isMixtureLiquid()).toBe(true);
    });

    it('returns true when total volume is present', () => {
      const s = new Sample();
      s.sample_type = 'Mixture';
      s.amount_unit = 'l';
      s.amount_value = 1;
      expect(s.isMixtureLiquid()).toBe(true);
    });

    it('returns true when any component is liquid', () => {
      const s = new Sample();
      s.sample_type = 'Mixture';
      s.components = [{ material_group: 'solid' }, { material_group: 'liquid' }];
      expect(s.isMixtureLiquid()).toBe(true);
    });
  });

  describe('Sample.preferred_label', () => {
    it('uses external label when present', () => {
      const s = new Sample();
      s.external_label = 'EXT-123';
      s.molecule = { iupac_name: 'IUPAC' };
      expect(s.preferred_label).toBe('EXT-123');
    });

    it('falls back to molecule iupac_name when no external label', () => {
      const s = new Sample();
      s.molecule = { iupac_name: 'IUPAC' };
      expect(s.preferred_label).toBe('IUPAC');
    });
  });

  describe('Sample.calculateMixtureVolume()', () => {
    it('returns 0 for non-mixture or invalid input', () => {
      const s = new Sample();
      s.sample_type = 'Solid';
      expect(s.calculateMixtureVolume(100)).toBe(0);
    });

    it('uses density to compute volume when available', () => {
      const s = new Sample();
      s.sample_type = 'Mixture';
      s.density = 1.0; // g/ml
      const volume = s.calculateMixtureVolume(100); // g
      expect(volume).toBeCloseTo(0.1, 6); // 100 g / (1 g/ml) / 1000 = 0.1 L
    });

    it('uses molarity and molecular weight when density is not available', () => {
      const s = new Sample();
      s.sample_type = 'Mixture';
      s.density = 0; // not used
      s.molarity_value = 2; // mol/L
      const volume = s.calculateMixtureVolume(10, 0.5, 100); // (10*0.5)/(2*100) = 0.025 L
      expect(volume).toBeCloseTo(0.025, 6);
    });

    it('returns 0 when neither density nor valid molarity/mw are provided', () => {
      const s = new Sample();
      s.sample_type = 'Mixture';
      s.density = 0;
      s.molarity_value = 0;
      const volume = s.calculateMixtureVolume(10, 1.0, null);
      expect(volume).toBe(0);
    });
  });

  describe('Sample.calculateMixtureAmountMol()', () => {
    it('returns n.d when no reference component', () => {
      const s = new Sample();
      expect(s.calculateMixtureAmountMol()).toBe('n.d');
    });

    it('returns reference amount_mol when reference changed flag is set', () => {
      const s = new Sample();
      const refComp = new Component({});
      refComp.amount_mol = 3;
      refComp.reference = true;
      refComp.component_properties = {};
      s.initialComponents([refComp]);
      s.sample_details = { reference_component_changed: true };
      expect(s.calculateMixtureAmountMol()).toBe(3);
    });

    it('calculates amount_mol as total mass / relative MW when available', () => {
      const s = new Sample();
      const refComp = new Component({});
      refComp.reference = true;
      refComp.amount_mol = 1;
      refComp.component_properties = { relative_molecular_weight: 18 };
      // Provide convenience getter compatibility
      refComp.relative_molecular_weight = 18;
      s.initialComponents([refComp]);
      s.sample_type = 'Mixture';
      s.amount_unit = 'g';
      s.amount_value = 36;
      s.sample_details = { reference_component_changed: false };
      expect(s.calculateMixtureAmountMol()).toBeCloseTo(2, 6);
    });

    it('falls back to reference amount_mol or "n.d" when data missing', () => {
      const s1 = new Sample();
      const ref1 = new Component({});
      ref1.reference = true;
      ref1.amount_mol = 1.5;
      ref1.component_properties = { relative_molecular_weight: 0 };
      ref1.relative_molecular_weight = 0;
      s1.initialComponents([ref1]);
      expect(s1.calculateMixtureAmountMol()).toBe(1.5);

      const s2 = new Sample();
      const ref2 = new Component({});
      ref2.reference = true;
      ref2.component_properties = {};
      s2.initialComponents([ref2]);
      expect(s2.calculateMixtureAmountMol()).toBe('n.d');
    });
  });

  describe('Sample.setReferenceComponent()', () => {
    it('uses the new reference for displayed ratios, subsequent edits and saved component amounts', () => {
      const sample = new Sample({ sample_type: 'Mixture', amount_value: 4.5, amount_unit: 'g' });
      sample.initialComponents([0.01, 0.02, 0.005].map((amount, index) => new Component({
        id: index + 1, position: index, reference: index === 0, amount_mol: amount,
        amount_g: amount * 100, equivalent: amount / 0.01, relative_molecular_weight: 4.5 / amount,
        molecule: { molecular_weight: 100 }, material_group: 'solid', purity: 1,
      })));

      sample.setReferenceComponent(1, { preserveRatios: true });

      expect(sample.components.map((component) => component.equivalent)).toEqual([0.5, 1, 0.25]);
      expect(sample.components.map((component) => component.amount_mol)).toEqual([0.01, 0.02, 0.005]);
      sample.updateComponentRatio(sample.components[2], 1, 'solid', { lockAmountColumnSolids: false });
      expect(sample.components[2].amount_mol).toBeCloseTo(0.02, 12);
      const saved = sample.serializeMaterial().components;
      const referenceMol = saved[1].component_properties.amount_mol;
      saved.forEach(({ component_properties: properties }) => {
        expect(properties.equivalent).toBeCloseTo(properties.amount_mol / referenceMol, 12);
      });
    });

    it('rebases ratios while preserving composition through reaction reference switches and reloads', () => {
      const massG = 7.7617331;
      const amounts = [0.004195364, 0.008390728, 0.008390728];
      const ratios = [1, 2, 2];
      let mixture = new Sample({ sample_type: 'Mixture', amount_value: massG, amount_unit: 'g' });
      mixture.initialComponents(amounts.map((amount, index) => new Component({
        id: index + 1, position: index, reference: index === 0,
        amount_mol: amount, equivalent: ratios[index], relative_molecular_weight: massG / amount,
      })));

      [1, 2, 0].forEach((referenceIndex) => {
        mixture.setReferenceComponent(referenceIndex, { preserveRatios: true });

        expect(mixture.components.map((component) => component.equivalent))
          .toEqual(ratios.map((ratio) => ratio / ratios[referenceIndex]));
        expect(mixture.amount_g).toBeCloseTo(massG, 10);
        expect(mixture.amount_mol).toBeCloseTo(amounts[referenceIndex], 12);
        mixture.components.forEach((component, index) => {
          expect(component.amount_mol).toBeCloseTo(amounts[index], 12);
        });

        const payload = JSON.parse(JSON.stringify(mixture.serializeMaterial()));
        mixture = new Sample(payload);
        mixture.initialComponents(payload.components.map(Component.deserializeData));

        expect(mixture.reference_component.id).toBe(referenceIndex + 1);
        expect(mixture.components.map((component) => component.equivalent))
          .toEqual(ratios.map((ratio) => ratio / ratios[referenceIndex]));
        expect(mixture.amount_mol).toBeCloseTo(amounts[referenceIndex], 12);
        expect(mixture.isEdited).toBe(false);
      });
    });

    const buildWithClearedComponent = () => {
      const sample = new Sample({ sample_type: 'Mixture', amount_value: 1, amount_unit: 'g' });
      const components = [0.01, 0, 0].map((amount, index) => new Component({
        id: index + 1, position: index, reference: index === 0,
        amount_mol: amount, amount_g: amount * 100, relative_molecular_weight: index === 0 ? 100 : 0,
        material_group: 'liquid', density: 1, purity: 1, molecule: { molecular_weight: 100 },
      }));
      sample.initialComponents(components);
      // This ratio belonged to the old reference, before the component was cleared.
      components[1].equivalent = 2;
      return { sample, components };
    };

    ['selection', 'position-0 fallback'].forEach((path) => {
      it(`does not refill a cleared component from an old reference's ratio via ${path}`, () => {
        const { sample, components: [oldReference, cleared, newReference] } = buildWithClearedComponent();
        if (path === 'selection') {
          sample.setReferenceComponent(2);
        } else {
          oldReference.reference = false;
          oldReference.position = 1;
          cleared.position = 2;
          newReference.position = 0;
          sample.updateMixtureComponentEquivalent();
        }

        expect(sample.reference_component).toBe(newReference);
        expect(oldReference.equivalent).toBe('n.d');
        expect(cleared.equivalent).toBe('n.d');
        newReference.amount_mol = 0.01;
        newReference.amount_g = 1;
        sample.updateMixtureComponentsFromReferenceAmount();
        sample.calculateTotalMixtureMass();

        expect(oldReference.amount_mol).toBe(0.01);
        expect(cleared.amount_mol).toBe(0);
        expect(cleared.equivalent).toBe('n.d');
        expect(sample.serializeMaterial().components.find((component) => component.id === cleared.id)
          .component_properties.amount_mol).toBe(0);
      });
    });

    it('keeps a positive typed ratio when reselecting the same empty reference', () => {
      const { sample, components: [reference, other] } = buildWithClearedComponent();
      reference.amount_mol = 0;
      reference.amount_g = 0;
      sample.amount_value = 0;
      sample.setReferenceComponent(0);

      expect(other.equivalent).toBe(2);
      reference.amount_mol = 0.01;
      sample.updateMixtureComponentsFromReferenceAmount();
      expect(other.amount_mol).toBe(0.02);
    });

    ['g', 'mol', 'l'].forEach((unit) => {
      it(`keeps moles and conserves physical mass over repeated constrained ${unit} reference switches`, () => {
        const sample = new Sample({
          sample_type: 'Mixture', amountType: 'target', equivalent: 2, density: 1, molarity_value: 0,
          target_amount_value: { g: 3.4, mol: 0.012, l: 0.0034 }[unit], target_amount_unit: unit,
          sample_details: { total_mixture_mass_g: 3.4, reference_component_changed: false },
          solvent: [{ amount_l: 0.001, density: 1 }],
        });
        sample.initialComponents([
          new Component({
            id: 1, position: 0, reference: true, material_group: 'solid', purity: 1,
            amount_mol: 0.012, amount_g: 1.2, relative_molecular_weight: 3.4 / 0.012,
            molecule: { molecular_weight: 100 },
          }),
          new Component({
            id: 2, position: 1, reference: false, material_group: 'solid', purity: 1,
            amount_mol: 0.006, amount_g: 1.2, relative_molecular_weight: 3.4 / 0.006,
            molecule: { molecular_weight: 200 },
          }),
        ]);

        for (let cycle = 0; cycle < 3; cycle += 1) {
          [1, 0].forEach((index) => {
            const scale = index === 1 ? 2 : 1;
            expect(sample.setReferenceComponent(index, { preserveAmountMol: true })).toBe(true);

            expect(sample.amount_unit).toBe(unit);
            expect(sample.amount_mol).toBeCloseTo(0.012, 12);
            expect(sample.equivalent).toBe(2);
            expect(sample.amount_g).toBeCloseTo(3.4 * scale, 12);
            expect(sample.components[0].amount_mol).toBeCloseTo(0.012 * scale, 12);
            expect(sample.components[1].amount_mol).toBeCloseTo(0.006 * scale, 12);
            expect(sample.solvent[0].amount_l).toBeCloseTo(0.001 * scale, 12);
            const componentMass = sample.components.reduce((sum, component) => sum + component.amount_g, 0);
            expect(componentMass + sample.solvent[0].amount_l * 1000).toBeCloseTo(sample.amount_g, 12);
          });
        }
      });
    });

    [1, 0.4].forEach((purity) => {
      it(`retains moles and mass conversion for a molarity-based volume with purity ${purity}`, () => {
        const sample = new Sample({
          sample_type: 'Mixture', amountType: 'target', equivalent: 2, density: 0, molarity_value: 2, purity,
          target_amount_value: 0.017, target_amount_unit: 'l',
          sample_details: { reference_component_changed: false },
        });
        sample.initialComponents([100, 200].map((weight, index) => new Component({
          id: index + 1, position: index, reference: index === 0, material_group: 'solid', purity: 1,
          amount_mol: 0.012 / (index + 1), amount_g: 1.2,
          relative_molecular_weight: 3.4 / (0.012 / (index + 1)),
          molecule: { molecular_weight: weight },
        })));

        expect(sample.setReferenceComponent(1, { preserveAmountMol: true })).toBe(true);

        expect(sample.amount_unit).toBe('l');
        expect(sample.amount_value).toBeCloseTo(0.017, 12);
        expect(sample.amount_mol).toBeCloseTo(0.012, 12);
        expect(sample.amount_g).toBeCloseTo(6.8, 12);
        expect(sample.equivalent).toBe(2);
      });
    });

    ['target', 'real'].forEach((amountType) => {
      ['mol', 'g'].forEach((unit) => {
        it(`preserves mass and component amounts across ${amountType} ${unit} reference switches and reloads`, () => {
          const massG = 11.1004442;
          const amounts = [0.006, 0.012, 0.012];
          const componentMasses = [4.9556973, 1.1056610, 5.0390859];
          let sample = new Sample({
            id: 1341, sample_type: 'Mixture', amountType,
            [`${amountType}_amount_value`]: unit === 'mol' ? 0.006 : massG,
            [`${amountType}_amount_unit`]: unit,
            sample_details: { total_mixture_mass_g: 7.7617 },
          });
          sample.initialComponents(amounts.map((amount, index) => new Component({
            id: index + 1, position: index, reference: index === 0,
            amount_mol: amount, amount_g: componentMasses[index],
            relative_molecular_weight: massG / amount, material_group: 'solid', purity: 1,
            molecule: { id: index + 1, molecular_weight: componentMasses[index] / amount },
          })));

          [1, 0].forEach((referenceIndex) => {
            sample.setReferenceComponent(referenceIndex);

            expect(sample.amount_g).toBeCloseTo(massG, 10);
            expect(sample.amount_mol).toBeCloseTo(amounts[referenceIndex], 12);
            expect(sample.amount_unit).toBe(unit);
            sample.components.forEach((component, index) => {
              expect(component.amount_mol).toBeCloseTo(amounts[index], 12);
              expect(component.amount_g).toBeCloseTo(componentMasses[index], 10);
              expect(component.equivalent).toBeCloseTo(amounts[index] / amounts[referenceIndex], 12);
            });

            sample.prepareMixtureForSave();
            const payload = JSON.parse(JSON.stringify(sample.serializeMaterial()));
            expect(payload[`${amountType}_amount_value`]).toBeCloseTo(
              unit === 'mol' ? amounts[referenceIndex] : massG, 12
            );
            const reloaded = new Sample(payload);
            reloaded.initialComponents(payload.components.map((component, index) => Component.deserializeData({
              ...component,
              component_properties: {
                ...component.component_properties,
                molecule: { id: index + 1, molecular_weight: componentMasses[index] / amounts[index] },
              },
            })));
            expect(reloaded.amount_g).toBeCloseTo(massG, 10);
            expect(reloaded.amount_mol).toBeCloseTo(amounts[referenceIndex], 12);
            sample = reloaded;
          });
        });
      });
    });
  });

  describe('Sample.initialComponents()', () => {
    it('edits a portion component mass without changing the stock component', () => {
      const stock = new Sample({ id: 500, sample_type: 'Mixture', short_label: 'stock', children_count: 0 });
      stock.initialComponents([new Component({
        id: 501, position: 0, reference: true, material_group: 'solid', purity: 1,
        amount_mol: 0.012, amount_g: 1.2, molecule: { molecular_weight: 100 },
      })]);
      stock.calculateTotalMixtureMass();
      const portion = stock.buildChildWithoutCounter();

      portion.components[0].handleVolumeChange({ value: 2.125, unit: 'g' }, 0);

      expect(portion.components[0].amount_mol).toBeCloseTo(0.02125, 12);
      expect(stock.components[0].amount_mol).toBeCloseTo(0.012, 12);
      expect(stock.components[0].amount_g).toBeCloseTo(1.2, 12);
    });

    [false, true].forEach((hasTotalVolume) => {
      it(`initializes a legacy stock before cloning a solvent-containing portion, total volume=${hasTotalVolume}`, () => {
        const stock = new Sample({
          id: 'legacy-stock', short_label: 'stock', children_count: 0,
          sample_type: 'Mixture', amount_value: 0, amount_unit: 'g',
          sample_details: hasTotalVolume ? { total_mixture_volume_l: 0.001 } : undefined,
          solvent: [{ amount_l: 0.001, density: 1 }],
        });
        stock.initialComponents([new Component({
          id: 'solute', position: 0, reference: true, material_group: 'solid', purity: 1,
          amount_mol: 0.01, amount_g: 1, molecule: { id: 101, molecular_weight: 100 },
        })]);

        const portion = stock.buildChildWithoutCounter();

        expect(portion.sample_details.total_mixture_mass_g).toBe(2);
        expect(portion.components[0].relative_molecular_weight).toBe(200);
        expect(portion.amount_g).toBe(2);
        portion.setAmount({ value: 1, unit: 'g' });
        expect(portion.components[0].amount_mol).toBeCloseTo(0.005, 12);
        expect(portion.components[0].amount_g).toBeCloseTo(0.5, 12);
        expect(portion.solvent[0].amount_l).toBeCloseTo(0.0005, 12);
        portion.calculateTotalMixtureMass();
        expect(portion.amount_g).toBeCloseTo(1, 12);
        expect(stock.amount_g).toBe(2);
        expect(stock.sample_details.total_mixture_mass_g).toBe(2);
        expect(stock.components[0].amount_mol).toBe(0.01);
        expect(stock.components[0].amount_g).toBe(1);
        expect(stock.solvent[0].amount_l).toBe(0.001);
      });
    });

    it('preserves stock relative molecular weights when a scaled reaction child is saved and reloaded', () => {
      const stock = new Sample({
        id: 'stock',
        short_label: 'stock',
        children_count: 0,
        sample_type: 'Mixture',
        sample_details: { total_mixture_mass_g: 1000 },
      });
      stock.initialComponents([
        new Component({
          id: 'secondary', position: 1, amount_mol: 10, relative_molecular_weight: 100,
          material_group: 'solid', amount_g: 200,
          molecule: { id: 102, molecular_weight: 20 },
        }),
        new Component({
          id: 'primary', position: 0, amount_mol: 20, relative_molecular_weight: 50,
          material_group: 'solid', amount_g: 800,
          molecule: { id: 101, molecular_weight: 40 },
        }),
      ]);
      const child = stock.buildChildWithoutCounter();
      child.setAmount({ value: 5, unit: 'g' });
      child.updateMixtureComponentAmounts();
      child.prepareMixtureForSave();
      expect(stock.components.map((component) => component.amount_g)).toEqual([800, 200]);
      expect(stock.components.map((component) => component.amount_mol)).toEqual([20, 10]);
      expect(stock.sample_details.total_mixture_mass_g).toBe(1000);
      expect(stock.isEdited).toBe(false);

      const payload = JSON.parse(JSON.stringify(child.serializeMaterial()));
      expect(payload.sample_details.total_mixture_mass_g).toBe(1000);
      expect(payload.components[0].component_properties.amount_mol).toBeCloseTo(0.1, 10);
      expect(payload.components[1].component_properties.amount_mol).toBeCloseTo(0.05, 10);

      // Older saves kept stock masses alongside the portion's molar amounts.
      payload.components[0].component_properties.amount_g = 800;
      payload.components[1].component_properties.amount_g = 200;
      // The component API enriches persisted molecule IDs with molecule data.
      payload.components.forEach((component, index) => {
        component.component_properties.molecule = {
          id: stock.components[index].molecule.id,
          molecular_weight: stock.components[index].molecule_molecular_weight,
        };
      });

      const reloaded = new Sample(payload);
      const components = payload.components.map(Component.deserializeData);
      reloaded.initialComponents(components);

      expect(reloaded.components.map((component) => component.relative_molecular_weight)).toEqual([50, 100]);
      expect(reloaded.amount_g).toBe(5);
      expect(reloaded.components.map((component) => component.amount_g)).toEqual([4, 1]);
      expect(reloaded.amount_mol).toBeCloseTo(0.1, 10);
      expect(reloaded.components[1].equivalent).toBeCloseTo(0.5, 10);
      expect(reloaded.isEdited).toBe(false);
      reloaded.calculateEquivalentFromReferenceMaterial({ amount_mol: 0.001 });
      expect(reloaded.equivalent).toBeCloseTo(100, 10);

      reloaded.setReferenceComponent(1);
      reloaded.initialComponents(reloaded.components);
      expect(reloaded.amount_mol).toBeCloseTo(0.05, 10);
      expect(reloaded.components[0].equivalent).toBeCloseTo(2, 10);
      expect(reloaded.components.map((component) => component.relative_molecular_weight)).toEqual([50, 100]);
      expect(reloaded.isEdited).toBe(false);

      reloaded.setReferenceComponent(0);
      expect(reloaded.amount_mol).toBeCloseTo(0.1, 10);

      reloaded.calculateTotalMixtureMass();
      reloaded.calculateTotalMixtureMass();
      expect(reloaded.amount_g).toBe(5);
      expect(reloaded.amount_mol).toBeCloseTo(0.1, 10);
      expect(reloaded.components.map((component) => component.relative_molecular_weight)).toEqual([50, 100]);
    });

    it('recalculates a liquid reaction portion without using its cloned stock volume', () => {
      const stock = new Sample({
        id: 'liquid-stock', short_label: 'stock', children_count: 0,
        sample_type: 'Mixture', density: 1, amountType: 'target',
        target_amount_value: 1, target_amount_unit: 'g',
        sample_details: { total_mixture_mass_g: 1, total_mixture_volume_l: 0.001 },
      });
      stock.initialComponents([new Component({
        id: 'liquid', position: 0, reference: true, material_group: 'liquid',
        amount_g: 1, amount_l: 0.001, amount_mol: 0.01, relative_molecular_weight: 100,
        density: 1, molecule: { id: 101, molecular_weight: 100 },
      })]);
      const child = stock.buildChildWithoutCounter();
      child.setAmount({ value: 0.5, unit: 'g' });
      child.prepareMixtureForSave();
      const payload = JSON.parse(JSON.stringify(child.serializeMaterial()));
      payload.components[0].component_properties.amount_g = 1;
      payload.components[0].component_properties.amount_l = 0.001;
      payload.components[0].component_properties.molecule = { id: 101, molecular_weight: 100 };
      const reloaded = new Sample(payload);
      reloaded.initialComponents(payload.components.map(Component.deserializeData));

      reloaded.calculateTotalMixtureMass();
      reloaded.calculateTotalMixtureMass();

      expect(reloaded.amount_g).toBeCloseTo(0.5, 10);
      expect(reloaded.amount_mol).toBeCloseTo(0.005, 10);
      expect(reloaded.components[0].amount_l).toBeCloseTo(0.0005, 10);
      expect(reloaded.components[0].relative_molecular_weight).toBeCloseTo(100, 10);
      expect(reloaded.total_mixture_volume_l).toBeCloseTo(0.0005, 10);
      expect(reloaded.density).toBeCloseTo(1, 10);
      expect(stock.components[0].amount_l).toBeCloseTo(0.001, 10);
      expect(stock.total_mixture_volume_l).toBeCloseTo(0.001, 10);

      // An explicit composition-volume edit must retain the newly entered volume.
      reloaded.setTotalMixtureVolume(0.002);
      expect(reloaded.total_mixture_volume_l).toBeCloseTo(0.002, 10);
      expect(reloaded.total_mixture_mass_g).toBeCloseTo(2, 10);
    });
  });

  describe('Sample.updateComponentAmounts()', () => {
    it('rescales from a valid relative molecular weight without a molecule MW', () => {
      const sample = new Sample({ sample_type: 'Mixture', amount_value: 0.2, amount_unit: 'g' });
      const component = new Component({
        reference: true,
        equivalent: 1,
        amount_mol: 0.1,
        relative_molecular_weight: 50,
      });
      sample.initialComponents([component]);

      expect(component.molecule_molecular_weight).toBeFalsy();
      sample.updateComponentAmounts();

      expect(component.amount_mol).toBeCloseTo(0.004, 10);
      expect(component.relative_molecular_weight).toBe(50);
    });

    it('keeps component amounts and ratios stable when the reference changes', () => {
      const sample = new Sample({ amount_value: 1000.124, amount_unit: 'g' });
      sample.components = [
        {
          id: 'icosane',
          reference: true,
          relative_molecular_weight: 2825825.158875,
          amount_mol: 0.000353923,
          equivalent: 1,
        },
        {
          id: 'octane',
          reference: false,
          relative_molecular_weight: 921311.970455,
          amount_mol: 0.001085543,
          equivalent: 3.067175,
        },
      ];

      sample.updateComponentAmounts();

      sample.components[0].reference = false;
      sample.components[1].reference = true;
      sample.updateComponentAmounts();

      sample.components[0].reference = true;
      sample.components[1].reference = false;
      sample.updateComponentAmounts();

      expect(sample.components[0].amount_mol).toBeCloseTo(0.000353923, 8);
      expect(sample.components[1].amount_mol).toBeCloseTo(0.001085543, 8);
      expect(sample.components[1].equivalent).toBe(3.067175);
    });
  });

  describe('loading explicit zero component ratios', () => {
    [0, 'n.d'].forEach((ratio) => {
      it(`keeps a saved ${ratio} ratio when another component needs ratio initialization`, () => {
        const sample = new Sample({ sample_type: 'Mixture', amount_value: 10, amount_unit: 'g' });
        const components = [
          { equivalent: 1, amount_mol: 0.01 },
          { equivalent: ratio, amount_mol: 0 },
          { amount_mol: 0.02 },
        ].map((properties, index) => new Component({
          id: index + 1, position: index, reference: index === 0, material_group: 'solid', purity: 1,
          molecule: { molecular_weight: 100 }, ...properties,
        }));

        sample.initialComponents(components);

        expect(sample.components[1].equivalent).toBe(ratio);
        expect(sample.components[2].equivalent).toBe(2);

        // An explicit amount clear still derives an unknown ratio, even after loading a zero.
        sample.components[1].handleAmountChange({ value: 0, unit: 'mol' }, 0);
        sample.updateMixtureComponentEquivalent();
        expect(sample.components[1].equivalent).toBe('n.d');
      });
    });
  });

  describe('Sample.prepareMixtureForSave()', () => {
    it('persists a settled reference-component state', () => {
      const sample = new Sample();
      sample.sample_type = 'Mixture';
      sample.sample_details = { reference_component_changed: true };
      sample.components = [{
        reference: true,
        molecule: { molecular_weight: 114.23 },
        relative_molecular_weight: 2825825.158875,
      }];

      sample.prepareMixtureForSave();

      expect(sample.sample_details.reference_component_changed).toBe(false);
      expect(sample.sample_details.reference_molecular_weight).toBe(114.23);
      expect(sample.sample_details.reference_relative_molecular_weight).toBe(2825825.158875);
    });
  });

  describe('Sample.updateMixtureComponentEquivalent()', () => {
    const buildMixture = () => {
      const s = new Sample();
      s.sample_type = 'Mixture';
      const ref = new Component({});
      ref.reference = true;
      ref.component_properties = {};
      const other = new Component({});
      other.reference = false;
      other.component_properties = {};
      s.initialComponents([ref, other]);
      return { s, ref, other };
    };

    it('keeps a user-entered ratio when the reference has no amount', () => {
      const { s, other } = buildMixture();
      // Reference has amount_mol 0 (no values entered anywhere).
      other.equivalent = 2;
      s.updateMixtureComponentEquivalent();
      expect(other.equivalent).toBe(2);
    });

    it("marks a non-reference component with no ratio as 'n.d' when the reference has no amount", () => {
      const { s, other } = buildMixture();
      other.equivalent = 'n.d';
      s.updateMixtureComponentEquivalent();
      expect(other.equivalent).toBe('n.d');
    });

    [0, -1, NaN, Infinity].forEach((ratio) => {
      it(`shows n.d for ratio ${ratio} when the reference has no amount`, () => {
        const { s, other } = buildMixture();
        other.equivalent = ratio;

        s.updateMixtureComponentEquivalent();

        expect(other.equivalent).toBe('n.d');
      });
    });

    it('derives the ratio from amounts when the reference has an amount', () => {
      const { s, ref, other } = buildMixture();
      ref.amount_mol = 2;
      other.amount_mol = 1;
      s.updateMixtureComponentEquivalent();
      expect(other.equivalent).toBeCloseTo(0.5, 6);
    });

    it('keeps a cleared component ratio as n.d during mixture refresh', () => {
      const { s, ref, other } = buildMixture();
      ref.amount_mol = 2;
      other.amount_mol = 0;
      other.equivalent = 0;

      s.updateMixtureComponentEquivalent();

      expect(other.equivalent).toBe('n.d');
      expect(other.amount_mol).toBe(0);
      expect(ref.equivalent).toBe(1);
    });
  });

  describe('Sample.updateMixtureComponentsFromReferenceAmount()', () => {
    const buildMixture = () => {
      const s = new Sample();
      s.sample_type = 'Mixture';
      const ref = new Component({});
      ref.reference = true;
      ref.material_group = 'liquid';
      ref.component_properties = {};
      const other = new Component({});
      other.reference = false;
      other.material_group = 'liquid';
      other.component_properties = {};
      s.initialComponents([ref, other]);
      return { s, ref, other };
    };

    it('fills in the amount from the ratio when the component has no amount yet', () => {
      const { s, ref, other } = buildMixture();
      // User typed a ratio while the reference had no amount; component amount is 0.
      other.equivalent = 2;
      other.amount_mol = 0;
      // Now the reference amount is entered.
      ref.amount_mol = 10;
      s.updateMixtureComponentsFromReferenceAmount();
      expect(other.equivalent).toBe(2);
      expect(other.amount_mol).toBeCloseTo(20, 6);
    });

    it('fills a solid from its typed ratio with Mass locked without overwriting its purity', () => {
      const { s, ref, other } = buildMixture();
      other.material_group = 'solid';
      other.parent_id = s.id;
      other.molecule = { molecular_weight: 100 };
      other.amount_g = 0;
      other.amount_mol = 0;
      other.equivalent = 2;
      other.purity = 0.5;
      ref.amount_mol = 0.01;
      const state = sinon.stub(ComponentStore, 'getState').returns({
        lockAmountColumnSolidsBySample: { [s.id]: true },
      });
      try {
        s.updateMixtureComponentsFromReferenceAmount();

        expect(other.amount_mol).toBeCloseTo(0.02, 12);
        expect(other.amount_g).toBeCloseTo(4, 12);
        expect(other.purity).toBe(0.5);
      } finally {
        state.restore();
      }
    });

    it('keeps an existing amount fixed and re-derives its ratio when the reference amount changes', () => {
      const { s, ref, other } = buildMixture();
      // Component already has its own amount (20 mmol) and ratio 2 vs reference 10 mmol.
      other.equivalent = 2;
      other.amount_mol = 20;
      // Change reference 10 -> 20 mmol; amount stays 20, ratio re-derived (20/20 = 1).
      ref.amount_mol = 20;
      s.updateMixtureComponentsFromReferenceAmount();
      expect(other.amount_mol).toBeCloseTo(20, 6);
      expect(other.equivalent).toBeCloseTo(1, 6);
    });

    [2, 15].forEach((correctedMassG) => {
      it(`keeps a ratio-generated amount when a committed reference mass is corrected from 1 to ${correctedMassG} g`, () => {
        const { s, ref, other } = buildMixture();
        [ref, other].forEach((component) => {
          component.molecule = { molecular_weight: 100 };
          component.material_group = 'solid';
          component.purity = 1;
          component.amount_mol = 0;
        });
        other.equivalent = 2;
        const commitReferenceMass = (massG) => {
          ref.handleVolumeChange({ value: massG, unit: 'g' }, s.amount_l);
          s.updateMixtureComponentsFromReferenceAmount();
          s.calculateTotalMixtureMass();
        };

        // Each call represents a value committed after a debounce pause or blur.
        commitReferenceMass(1);
        expect(other.amount_mol).toBeCloseTo(0.02, 12);
        expect(other.amount_g).toBeCloseTo(2, 12);
        expect(other.equivalent).toBe(2);

        commitReferenceMass(correctedMassG);
        expect(ref.amount_mol).toBeCloseTo(correctedMassG / 100, 12);
        expect(other.amount_mol).toBeCloseTo(0.02, 12);
        expect(other.amount_g).toBeCloseTo(2, 12);
        expect(other.equivalent).toBeCloseTo(2 / correctedMassG, 12);
        expect(s.amount_g).toBeCloseTo(correctedMassG + 2, 12);
        expect(s.serializeMaterial().components[1].component_properties.equivalent)
          .toBeCloseTo(2 / correctedMassG, 12);
      });
    });

    it('re-derives the ratio (and keeps the amount) for a component with no ratio yet', () => {
      const { s, ref, other } = buildMixture();
      other.equivalent = 'n.d';
      other.amount_mol = 4;
      ref.amount_mol = 8;
      s.updateMixtureComponentsFromReferenceAmount();
      expect(other.amount_mol).toBeCloseTo(4, 6);
      expect(other.equivalent).toBeCloseTo(0.5, 6);
    });

    it('preserves a typed ratio when the reference still has no amount', () => {
      const { s, ref, other } = buildMixture();
      other.equivalent = 3;
      ref.amount_mol = 0;
      s.updateMixtureComponentsFromReferenceAmount();
      expect(other.equivalent).toBe(3);
    });

    it('materialises a ratio-driven amount when the reference amount appears via a density edit', () => {
      const { s, ref, other } = buildMixture();
      // Reference is a liquid with a volume but no amount yet; the other component has a
      // typed ratio and no amount.
      ref.material_group = 'liquid';
      ref.molecule = { molecular_weight: 100 };
      ref.amount_l = 0.001; // 1 mL
      ref.amount_mol = 0;
      other.equivalent = 2;
      other.amount_mol = 0;

      // Density edit derives the reference amount from volume + density.
      ref.handleDensityChange({ value: 0.8, unit: 'g/ml' }, false);
      expect(ref.amount_mol).toBeGreaterThan(0);

      s.updateMixtureComponentsFromReferenceAmount();
      expect(other.equivalent).toBe(2);
      expect(other.amount_mol).toBeCloseTo(ref.amount_mol * 2, 9);
    });
  });

  describe('Sample.updateComponentAmounts()', () => {
    // icosane (ref, ratio 1, MW 282.55) + octane (ratio 2, MW 114.23)
    const buildMixture = (totalMassG) => {
      const s = new Sample();
      s.sample_type = 'Mixture';

      const ref = new Component({});
      ref.reference = true;
      ref.material_group = 'solid';
      ref.molecule = { molecular_weight: 282.55 };
      ref.equivalent = 1;
      ref.component_properties = {};

      const other = new Component({});
      other.reference = false;
      other.material_group = 'solid';
      other.molecule = { molecular_weight: 114.23 };
      other.equivalent = 2;
      other.component_properties = {};

      s.initialComponents([ref, other]);
      s.amount_value = totalMassG;
      s.amount_unit = 'g';
      return { s, ref, other };
    };

    it('distributes the total mass into component amounts by ratio and molar mass', () => {
      const { s, ref, other } = buildMixture(1); // 1 g total
      const denom = (1 * 282.55) + (2 * 114.23); // Σ ratio * molar mass
      s.updateComponentAmounts();
      expect(ref.amount_mol).toBeCloseTo(1 / denom, 9);
      expect(other.amount_mol).toBeCloseTo(2 / denom, 9);
    });

    it('conserves the total mass across the components', () => {
      const { s, ref, other } = buildMixture(0.5); // 0.5 g total
      s.updateComponentAmounts();
      const massBack = (ref.amount_mol * 282.55) + (other.amount_mol * 114.23);
      expect(massBack).toBeCloseTo(0.5, 9);
    });

    it('includes component purity when initializing amounts from ratios', () => {
      const { s, ref, other } = buildMixture(1);
      ref.purity = 0.5;
      other.purity = 0.8;
      const denominator = (282.55 / 0.5) + (2 * 114.23 / 0.8);

      s.updateComponentAmounts();

      expect(ref.amount_mol).toBeCloseTo(1 / denominator, 10);
      expect(other.amount_mol).toBeCloseTo(2 / denominator, 10);
      expect(ref.amount_g + other.amount_g).toBeCloseTo(1, 10);
    });

    [undefined, null, 0].forEach((volume) => {
      it(`initializes a gram mixture with residual density and entered volume ${volume}`, () => {
        const { s, ref, other } = buildMixture(10);
        s.density = 0.8;
        s.sample_details = { total_mixture_volume_l: volume };
        expect(s.amount_l).toBeCloseTo(0.0125, 12);

        s.setAmount({ value: 10, unit: 'g' });

        expect(ref.amount_mol).toBeCloseTo(10 / (282.55 + 2 * 114.23), 12);
        expect(other.amount_mol).toBeCloseTo(ref.amount_mol * 2, 12);
        expect(ref.amount_g + other.amount_g).toBeCloseTo(10, 12);
        s.calculateTotalMixtureMass();
        expect(s.amount_g).toBeCloseTo(10, 12);
        expect(s.density).toBe(0);
        expect(s.sample_details.total_mixture_volume_l).toBe(volume);
      });
    });

    ['stored', 'litre amount', 'internal solvent'].forEach((source) => {
      it(`does not distribute solvent-free mass when a positive volume comes from ${source}`, () => {
        const { s, ref, other } = buildMixture(10);
        s.density = 0.8;
        s.sample_details = source === 'stored' ? { total_mixture_volume_l: 0.01 } : {};
        if (source === 'litre amount') { s.amount_unit = 'l'; s.amount_value = 0.01; }
        if (source === 'internal solvent') s.solvent = [{ amount_l: 0.001, density: 1 }];

        s.updateComponentAmounts();

        expect(ref.amount_mol || 0).toBe(0);
        expect(other.amount_mol || 0).toBe(0);
      });
    });

    it('does not infer a composition from an unknown ratio when residual density is present', () => {
      const { s, ref, other } = buildMixture(10);
      s.density = 0.8;
      other.equivalent = 'n.d';

      s.updateComponentAmounts();

      expect(ref.amount_mol || 0).toBe(0);
      expect(other.amount_mol || 0).toBe(0);
      expect(s.amount_g).toBe(10);
    });

    it('reads entered volume without normalizing or modifying a reaction portion', () => {
      const { s } = buildMixture(10);
      s.parent_id = 123;
      s.sample_details = Object.freeze({ total_mixture_mass_g: 20, total_mixture_volume_l: 0.01 });

      expect(s.enteredMixtureTotalVolume()).toBe(0.01);
      expect(s.sample_details).toEqual({ total_mixture_mass_g: 20, total_mixture_volume_l: 0.01 });
      expect(s.amount_g).toBe(10);
    });

    ['clear', 'merge'].forEach((operation) => {
      it(`does not restore a component after ${operation}, save/reload, and a mass edit`, async () => {
        const { s, ref, other } = buildMixture(1);
        ref.id = 'reference';
        other.id = 'cleared';
        ref.molecule.id = 101;
        other.molecule.id = 102;
        ref.amount_mol = 0.001;
        other.amount_mol = 0.002;
        ref.updatePhysicalAmounts();
        other.updatePhysicalAmounts();

        let duplicate;
        if (operation === 'merge') {
          duplicate = new Component({
            id: 'duplicate', material_group: 'solid', amount_mol: 0.003,
            molecule: { id: 102, molecular_weight: 114.23 },
          });
          duplicate.updatePhysicalAmounts();
          s.components.push(duplicate);
        }
        s.calculateTotalMixtureMass();
        expect(other.relative_molecular_weight).toBeGreaterThan(0);

        if (operation === 'merge') {
          await s.mergeComponents(duplicate, 'solid', other, 'solid');
        } else {
          other.handleAmountChange({ value: 0, unit: 'mol' }, 0);
          s.calculateTotalMixtureMass();
          s.updateMixtureComponentEquivalent();
        }

        const payload = JSON.parse(JSON.stringify(s.serializeMaterial()));
        payload.components.forEach((entry, index) => {
          entry.component_properties.molecule = s.components[index].molecule;
        });
        const reloaded = new Sample(payload);
        reloaded.initialComponents(payload.components.map(Component.deserializeData));
        reloaded.setAmount({ value: reloaded.amount_g * 2, unit: 'g' });

        const reloadedOther = reloaded.components.find((entry) => entry.id === 'cleared');
        const reloadedRef = reloaded.components.find((entry) => entry.id === 'reference');
        expect(reloadedOther.amount_mol).toBe(0);
        expect(reloadedOther.amount_g).toBe(0);
        expect(reloadedOther.relative_molecular_weight).toBe(0);
        expect(reloadedRef.amount_mol).toBeCloseTo(0.002, 10);

        const savedComponents = JSON.parse(JSON.stringify(reloaded.serializeMaterial().components));
        const savedOther = savedComponents.find((entry) => entry.id === 'cleared');
        expect(savedOther.component_properties.amount_mol).toBe(0);
        expect(savedOther.component_properties.relative_molecular_weight).toBe(0);
        expect(Component.deserializeData(savedOther).amount_mol).toBe(0);
      });
    });

    [
      { name: 'solvent mass', totalVolumeL: 0, solvent: [{ amount_l: 0.01, density: 1 }] },
      { name: 'total-volume mass', totalVolumeL: 0.01, solvent: [] },
    ].forEach(({ name, totalVolumeL, solvent }) => {
      const buildSolution = () => {
        const mixture = buildMixture(0);
        const { s, ref, other } = mixture;
        ref.molecule = { molecular_weight: 100 };
        other.molecule = { molecular_weight: 200 };
        ref.amount_mol = 0.001;
        other.amount_mol = 0.002;
        ref.updatePhysicalAmounts();
        other.updatePhysicalAmounts();
        s.solvent = solvent.map((entry) => ({ ...entry }));
        s.sample_details = { total_mixture_volume_l: totalVolumeL };
        s.calculateTotalMixtureMass();
        expect(s.total_mixture_mass_g).toBeCloseTo(10.5, 10);
        return mixture;
      };

      it(`retains ${name} in relative-MW scaling`, () => {
        const { s, ref, other } = buildSolution();
        s.amount_value = 5.25;

        s.updateComponentAmounts();

        expect(ref.amount_mol).toBeCloseTo(0.0005, 10);
        expect(other.amount_mol).toBeCloseTo(0.001, 10);
        expect(ref.amount_g + other.amount_g).toBeCloseTo(0.25, 10);
        expect(other.amount_mol / ref.amount_mol).toBeCloseTo(2, 10);
      });

      it(`preserves valid relative-MW scaling with ${name} when another weight is missing`, () => {
        const { s, ref, other } = buildSolution();
        other.relative_molecular_weight = 0;
        s.amount_value = 5.25;

        s.updateComponentAmounts();

        expect(ref.amount_mol).toBeCloseTo(0.0005, 10);
        expect(other.amount_mol).toBeCloseTo(0.002, 10);
        expect(other.amount_g).toBeCloseTo(0.4, 10);
      });

      it(`does not allocate ${name} to solutes when all relative weights are missing`, () => {
        const { s, ref, other } = buildSolution();
        ref.relative_molecular_weight = 0;
        other.relative_molecular_weight = 0;
        s.amount_value = 5.25;

        s.updateComponentAmounts();

        expect(ref.amount_mol).toBeCloseTo(0.001, 10);
        expect(other.amount_mol).toBeCloseTo(0.002, 10);
        expect(ref.amount_g + other.amount_g).toBeCloseTo(0.5, 10);
      });
    });

    it('works from zero prior amounts (no dependence on relative_molecular_weight)', () => {
      const { s, ref, other } = buildMixture(1);
      // Components start with no amounts / no relative MW, as when a mass is first
      // entered on a mixture reaction material.
      expect(ref.amount_mol == null || ref.amount_mol === 0).toBe(true);
      s.updateComponentAmounts();
      expect(ref.amount_mol).toBeGreaterThan(0);
      expect(other.amount_mol).toBeGreaterThan(0);
      expect(other.amount_mol).toBeCloseTo(ref.amount_mol * 2, 9);
    });

    it('does not mutate amounts when a ratio is unknown (n.d)', () => {
      const { s, ref, other } = buildMixture(1);
      other.equivalent = 'n.d'; // composition unknown, not zero
      s.updateComponentAmounts();
      expect(ref.amount_mol == null || ref.amount_mol === 0).toBe(true);
      expect(other.amount_mol == null || other.amount_mol === 0).toBe(true);
    });
  });

  describe('Sample.updateComponentAmounts() with an indeterminate ratio', () => {
    const buildQaMixture = () => {
      const sample = new Sample({ sample_type: 'Mixture' });
      const components = [
        { id: 'benzophenone', molecular_weight: 182.2179, amount_mol: 0.005, reference: true },
        { id: 'benzoic-acid', molecular_weight: 122.12134, amount_mol: 0.005, reference: false },
        { id: 'phenol', molecular_weight: 94.11124, amount_mol: 0.01, reference: false },
      ].map(({ molecular_weight, ...data }, position) => {
        const component = new Component({
          ...data, position, material_group: 'solid', purity: 1,
          molecule: { id: position + 1, molecular_weight },
        });
        component.updatePhysicalAmounts();
        return component;
      });
      sample.initialComponents(components);
      sample.amount_value = components.reduce((sum, component) => sum + component.amount_g, 0);
      sample.amount_unit = 'g';
      return sample;
    };

    ['zero', 'reset', 'missing'].forEach((ratioState) => {
      ['setAmount', 'setAmountAndNormalizeToGram'].forEach((setter) => {
        it(`preserves all component quantities with a ${ratioState} ratio during ${setter}`, () => {
          const sample = buildQaMixture();
          const benzoic = sample.components[1];
          if (ratioState === 'reset') benzoic.resetAmounts();
          else benzoic.equivalent = ratioState === 'zero' ? 0 : null;
          const before = JSON.parse(JSON.stringify(sample.serializeMaterial().components));

          sample[setter]({ value: 6, unit: 'g' });

          expect(sample.amount_g).toBe(6);
          expect(sample.components[0].amount_mol).toBe(0.005);
          expect(sample.components[2].amount_mol).toBe(0.01);
          expect(benzoic.amount_mol).toBe(ratioState === 'reset' ? 0 : 0.005);
          expect(JSON.parse(JSON.stringify(sample.serializeMaterial().components))).toEqual(before);
        });
      });
    });

    it('initializes the same dry composition when every ratio is positive', () => {
      const sample = buildQaMixture();
      sample.components.forEach((component) => {
        component.amount_mol = 0;
        component.updatePhysicalAmounts();
      });

      sample.setAmountAndNormalizeToGram({ value: 6, unit: 'g' });

      const [benzophenone, benzoic, phenol] = sample.components;
      expect(benzoic.amount_mol).toBeCloseTo(benzophenone.amount_mol, 12);
      expect(phenol.amount_mol).toBeCloseTo(benzophenone.amount_mol * 2, 12);
      expect(sample.components.reduce((sum, component) => sum + component.amount_g, 0)).toBeCloseTo(6, 12);
    });

    it('uses valid relative weights to conserve mass even with a saved zero ratio', () => {
      const sample = buildQaMixture();
      sample.calculateTotalMixtureMass();
      const previousMassG = sample.amount_g;
      sample.components[1].equivalent = 0;

      sample.setAmountAndNormalizeToGram({ value: 6, unit: 'g' });

      expect(sample.components[1].amount_mol).toBeCloseTo(0.005 * 6 / previousMassG, 12);
      expect(sample.components.reduce((sum, component) => sum + component.amount_g, 0)).toBeCloseTo(6, 12);
      expect(sample.components[1].equivalent).toBe(0);
    });
  });

  describe('Sample ratio edit after an unresolved mixture mass', () => {
    [
      { density: 0, molarity: 0 },
      { density: 0, molarity: 2 },
      { density: 1, molarity: 2 },
    ].forEach(({ density, molarity }) => {
      it(`keeps the entered 10 g with liquid density=${density} and stock molarity=${molarity}`, () => {
        const mixture = new Sample({
          sample_type: 'Mixture', amountType: 'target', amount_value: 10, amount_unit: 'g',
        });
        mixture.initialComponents(['solid', 'liquid'].map((materialGroup, index) => new Component({
          id: index + 1, position: index, reference: index === 0, material_group: materialGroup,
          equivalent: index === 0 ? 1 : 0, amount_mol: 0, amount_g: 0, amount_l: 0,
          purity: 1, density: index === 1 ? density : 0,
          starting_molarity_value: index === 1 ? molarity : 0, molecule: { molecular_weight: 100 },
        })));

        mixture.updateComponentRatio(mixture.components[1], 1, 'liquid');

        expect(mixture.amount_g).toBe(10);
        expect(mixture.components.map((component) => component.amount_mol)).toEqual(
          density ? [0.05, 0.05] : [0, 0]
        );
        expect(mixture.components[1].amount_l).toBe(density ? 0.005 : 0);
        expect(mixture.components.map((component) => component.equivalent)).toEqual([1, 1]);
        expect(mixture.serializeMaterial().target_amount_value).toBe(10);
      });
    });

    const build = () => {
      const sample = new Sample({ sample_type: 'Mixture' });
      sample.initialComponents([100, 200, 300].map((molecularWeight, index) => new Component({
        id: index + 1, position: index, reference: index === 0,
        equivalent: [1, 0, 2][index], amount_mol: 0,
        amount_g: 0, relative_molecular_weight: 0, material_group: 'solid', purity: 1,
        molecule: { id: index + 1, molecular_weight: molecularWeight },
      })));
      sample.setAmountAndNormalizeToGram({ value: 6, unit: 'g' });
      return sample;
    };
    const editRatio = (sample, ratio) => {
      const SampleDetailsComponents = require(
        'src/apps/mydb/elements/details/samples/propertiesTab/SampleDetailsComponents'
      ).default;
      const editor = new SampleDetailsComponents({ sample, onChange: () => {} });
      editor.onChangeComponent({ type: 'ratioChanged', sampleID: 2, newRatio: ratio, materialGroup: 'solid' });
    };

    [0, undefined].forEach((referenceMoles) => {
      it(`keeps 6000 mg and initializes amounts after fixing the ratio with reference amount ${referenceMoles}`, () => {
        const sample = build();
        sample.components[0].amount_mol = referenceMoles;

        editRatio(sample, 1);

        expect(sample.amount_g).toBeCloseTo(6, 12);
        expect(sample.total_mixture_mass_g).toBeCloseTo(6, 12);
        expect(sample.components.map((component) => component.amount_mol)).toEqual([6 / 900, 6 / 900, 12 / 900]);
        expect(sample.components.reduce((sum, component) => sum + component.amount_g, 0)).toBeCloseTo(6, 12);
        expect(sample.serializeMaterial().sample_details.total_mixture_mass_g).toBeCloseTo(6, 12);
      });
    });

    it('keeps the entered mass while another component ratio is still unresolved', () => {
      const sample = build();
      sample.components[2].equivalent = 0;

      editRatio(sample, 1);

      expect(sample.amount_g).toBe(6);
      expect(sample.components.map((component) => component.amount_mol)).toEqual([0, 0, 0]);
    });

    it('retains reference-amount-driven ratio edits once component quantities exist', () => {
      const sample = build();
      sample.components.forEach((component) => {
        component.amount_mol = 0.001;
        component.updatePhysicalAmounts();
      });
      sample.calculateTotalMixtureMass();

      editRatio(sample, 2);

      expect(sample.components[1].amount_mol).toBe(0.002);
      expect(sample.amount_g).toBeCloseTo(0.8, 12);
    });

    it('still clears the total when an explicit ratio edit removes the last known component amount', () => {
      const sample = build();
      sample.components[1].amount_mol = 0.001;
      sample.components[1].equivalent = 1;
      sample.components[1].updatePhysicalAmounts();
      sample.calculateTotalMixtureMass();

      editRatio(sample, 0);

      expect(sample.components[1].amount_mol).toBe(0);
      expect(sample.amount_g).toBe(0);
    });
  });

  describe('Sample.calculateRequiredTotalVolume()', () => {
    let sample;
    let referenceComponent;

    beforeEach(() => {
      sample = new Sample();
      referenceComponent = {
        purity: 1.0,
        starting_molarity_value: 0,
        amount_l: 0.1,
        amount_mol: 0.05,
        concn: 0.5,
        density: 1.0,
        molecule_molecular_weight: 18.015,
        material_group: 'liquid',
        reference: true
      };
      // Set up components array with a reference component
      sample.components = [referenceComponent];
    });

    context('when no reference component exists', () => {
      it('returns 0', () => {
        sample.components = [];
        const result = sample.calculateRequiredTotalVolume();
        expect(result).toBe(0);
      });
    });

    context('when concentration is 0 or negative', () => {
      it('returns 0 when concentration is 0', () => {
        referenceComponent.concn = 0;
        const result = sample.calculateRequiredTotalVolume();
        expect(result).toBe(0);
      });

      it('returns 0 when concentration is negative', () => {
        referenceComponent.concn = -0.5;
        const result = sample.calculateRequiredTotalVolume();
        expect(result).toBe(0);
      });
    });

    context('when material_group is liquid', () => {
      context('when starting_molarity_value is given and > 0', () => {
        it('calculates required volume using stock concentration formula', () => {
          referenceComponent.starting_molarity_value = 2.0;
          referenceComponent.amount_l = 0.1;
          referenceComponent.purity = 0.95;
          referenceComponent.concn = 0.5;

          const result = sample.calculateRequiredTotalVolume();
          const expected = (2.0 * 0.1 * 0.95) / 0.5; // 0.38
          expect(result).toBeCloseTo(expected, 5);
        });

        it('handles zero amount_l', () => {
          referenceComponent.starting_molarity_value = 2.0;
          referenceComponent.amount_l = 0;
          referenceComponent.purity = 0.95;
          referenceComponent.concn = 0.5;

          const result = sample.calculateRequiredTotalVolume();
          expect(result).toBe(0);
        });

        it('handles null amount_l', () => {
          referenceComponent.starting_molarity_value = 2.0;
          referenceComponent.amount_l = null;
          referenceComponent.purity = 0.95;
          referenceComponent.concn = 0.5;

          const result = sample.calculateRequiredTotalVolume();
          expect(result).toBe(0);
        });
      });

      context('when starting_molarity_value is 0 or not given, but density is given', () => {
        it('calculates required volume using density formula', () => {
          referenceComponent.starting_molarity_value = 0;
          referenceComponent.density = 1.2;
          referenceComponent.amount_l = 0.1;
          referenceComponent.purity = 0.9;
          referenceComponent.molecule_molecular_weight = 18.015;
          referenceComponent.concn = 0.3;

          const result = sample.calculateRequiredTotalVolume();
          const expected = (1.2 * 0.1 * 0.9) / (18.015 * 0.3) * 1000;
          expect(result).toBeCloseTo(expected, 5);
        });

        it('handles zero density', () => {
          referenceComponent.starting_molarity_value = 0;
          referenceComponent.density = 0;
          referenceComponent.amount_l = 0.1;
          referenceComponent.purity = 0.9;
          referenceComponent.molecule_molecular_weight = 18.015;
          referenceComponent.concn = 0.3;

          const result = sample.calculateRequiredTotalVolume();
          expect(result).toBe(0);
        });

        it('handles null amount_l with density', () => {
          referenceComponent.starting_molarity_value = 0;
          referenceComponent.density = 1.2;
          referenceComponent.amount_l = null;
          referenceComponent.purity = 0.9;
          referenceComponent.molecule_molecular_weight = 18.015;
          referenceComponent.concn = 0.3;

          const result = sample.calculateRequiredTotalVolume();
          expect(result).toBe(0);
        });
      });

      context('when neither starting_molarity_value nor density is available', () => {
        it('returns 0', () => {
          referenceComponent.starting_molarity_value = 0;
          referenceComponent.density = 0;
          referenceComponent.amount_l = 0.1;
          referenceComponent.purity = 0.9;
          referenceComponent.concn = 0.3;

          const result = sample.calculateRequiredTotalVolume();
          expect(result).toBe(0);
        });
      });
    });

    context('when material_group is solid', () => {
      it('calculates required volume using amount_mol and concentration', () => {
        referenceComponent.material_group = 'solid';
        referenceComponent.amount_mol = 0.05;
        referenceComponent.concn = 0.2;

        const result = sample.calculateRequiredTotalVolume();
        const expected = 0.05 / 0.2; // 0.25
        expect(result).toBeCloseTo(expected, 5);
      });

      it('handles zero amount_mol', () => {
        referenceComponent.material_group = 'solid';
        referenceComponent.amount_mol = 0;
        referenceComponent.concn = 0.2;

        const result = sample.calculateRequiredTotalVolume();
        expect(result).toBe(0);
      });

      it('handles null amount_mol', () => {
        referenceComponent.material_group = 'solid';
        referenceComponent.amount_mol = null;
        referenceComponent.concn = 0.2;

        const result = sample.calculateRequiredTotalVolume();
        expect(result).toBe(0);
      });
    });

    context('when material_group is neither liquid nor solid', () => {
      it('returns 0', () => {
        referenceComponent.material_group = 'gas';
        referenceComponent.amount_mol = 0.05;
        referenceComponent.concn = 0.2;

        const result = sample.calculateRequiredTotalVolume();
        expect(result).toBe(0);
      });
    });

    context('when purity is not 1.0', () => {
      it('applies purity correction for liquid with stock concentration', () => {
        referenceComponent.starting_molarity_value = 2.0;
        referenceComponent.amount_l = 0.1;
        referenceComponent.purity = 0.8;
        referenceComponent.concn = 0.5;

        const result = sample.calculateRequiredTotalVolume();
        const expected = (2.0 * 0.1 * 0.8) / 0.5; // 0.32
        expect(result).toBeCloseTo(expected, 5);
      });

      it('applies purity correction for liquid with density', () => {
        referenceComponent.starting_molarity_value = 0;
        referenceComponent.density = 1.0;
        referenceComponent.amount_l = 0.1;
        referenceComponent.purity = 0.7;
        referenceComponent.molecule_molecular_weight = 18.015;
        referenceComponent.concn = 0.3;

        const result = sample.calculateRequiredTotalVolume();
        const expected = (1.0 * 0.1 * 0.7) / (18.015 * 0.3) * 1000;
        expect(result).toBeCloseTo(expected, 5);
      });
    });

    context('edge cases', () => {
      it('handles very small concentration values', () => {
        referenceComponent.material_group = 'solid';
        referenceComponent.amount_mol = 0.001;
        referenceComponent.concn = 0.0001;

        const result = sample.calculateRequiredTotalVolume();
        const expected = 0.001 / 0.0001; // 10
        expect(result).toBeCloseTo(expected, 5);
      });

      it('handles very large concentration values', () => {
        referenceComponent.material_group = 'solid';
        referenceComponent.amount_mol = 10;
        referenceComponent.concn = 100;

        const result = sample.calculateRequiredTotalVolume();
        const expected = 10 / 100; // 0.1
        expect(result).toBeCloseTo(expected, 5);
      });
    });
  });

  describe('Sample.isMixture()', () => {
    it('should return true when sample_type is Mixture', () => {
      const sample = new Sample();
      sample.sample_type = 'Mixture';
      expect(sample.isMixture()).toBe(true);
    });

    it('should return false when sample_type is not Mixture', () => {
      const sample = new Sample();
      sample.sample_type = 'Micromolecule';
      expect(sample.isMixture()).toBe(false);
    });
  });

  describe('Sample.isMixtureLiquid()', () => {
    it('should return false when sample is not a mixture', () => {
      const sample = new Sample();
      sample.sample_type = 'Micromolecule';
      expect(sample.isMixtureLiquid()).toBe(false);
    });

    it('should return true when sample is mixture and has liquid components', () => {
      const sample = new Sample();
      sample.sample_type = 'Mixture';
      sample.components = [
        { material_group: 'liquid' },
        { material_group: 'solid' }
      ];
      expect(sample.isMixtureLiquid()).toBe(true);
    });

    it('should return false when sample is mixture but has no liquid components', () => {
      const sample = new Sample();
      sample.sample_type = 'Mixture';
      sample.components = [
        { material_group: 'solid' },
        { material_group: 'gas' }
      ];
      expect(sample.isMixtureLiquid()).toBe(false);
    });

    it('should return false when sample is mixture but has no components', () => {
      const sample = new Sample();
      sample.sample_type = 'Mixture';
      sample.components = [];
      expect(sample.isMixtureLiquid()).toBe(false);
    });
  });

  describe('Sample.hasComponents()', () => {
    it('should return true when components array has items', () => {
      const sample = new Sample();
      sample.components = [{ id: 1 }, { id: 2 }];
      expect(sample.hasComponents()).toBe(true);
    });

    it('should return false when components array is empty', () => {
      const sample = new Sample();
      sample.components = [];
      expect(sample.hasComponents()).toBe(false);
    });

    it('should be falsy when components is null', () => {
      const sample = new Sample();
      sample.components = null;
      expect(!!sample.hasComponents()).toBe(false);
    });

    it('should be falsy when components is undefined', () => {
      const sample = new Sample();
      sample.components = undefined;
      expect(!!sample.hasComponents()).toBe(false);
    });
  });

  describe('Sample.clearMoleculeData()', () => {
    it('clears molecule, molfile, and sample_svg_file for mixtures', () => {
      const sample = new Sample();
      sample.sample_type = 'Mixture';
      sample.molecule = { id: 123 };
      sample.molfile = 'molfile content';
      sample.sample_svg_file = 'svg_file.svg';

      sample.clearMoleculeData();

      expect(sample.molecule).toBeNull();
      expect(sample.molfile).toBe('');
      expect(sample.sample_svg_file).toBeNull();
    });

    it('clears molecule and molfile but preserves sample_svg_file for non-mixtures', () => {
      const sample = new Sample();
      sample.sample_type = 'Micromolecule';
      sample.molecule = { id: 123 };
      sample.molfile = 'molfile content';
      sample.sample_svg_file = 'svg_file.svg';

      sample.clearMoleculeData();

      expect(sample.molecule).toBeNull();
      expect(sample.molfile).toBe('');
      expect(sample.sample_svg_file).toBe('svg_file.svg');
    });
  });

  describe('Sample.svgPath', () => {
    it('uses the sample-specific svg file when present and not anonymized', () => {
      const sample = new Sample();
      sample.sample_svg_file = 'sample.svg';
      sample.molecule = { molecule_svg_file: 'molecule.svg' };
      expect(sample.svgPath).toBe('/images/samples/sample.svg');
    });

    it('falls back to the molecule svg when sample_svg_file is anonymized', () => {
      // A collaborator shared at a detail level below 10 receives '***' for
      // sample_svg_file, but the molecule (and its svg) is already visible
      // from detail level 1 onward.
      const sample = new Sample();
      sample.sample_svg_file = '***';
      sample.molecule = { molecule_svg_file: 'molecule.svg' };
      expect(sample.svgPath).toBe('/images/molecules/molecule.svg');
    });

    it('falls back to the molecule svg when there is no sample-specific svg file', () => {
      const sample = new Sample();
      sample.sample_svg_file = null;
      sample.molecule = { molecule_svg_file: 'molecule.svg' };
      expect(sample.svgPath).toBe('/images/molecules/molecule.svg');
    });

    it('shows the no-image wildcard when anonymized and no molecule svg is available', () => {
      const sample = new Sample();
      sample.sample_svg_file = '***';
      sample.molecule = null;
      expect(sample.svgPath).toBe('/images/wild_card/no_image_180.svg');
    });

    it('returns an empty string when neither svg is available', () => {
      const sample = new Sample();
      sample.sample_svg_file = null;
      sample.molecule = null;
      expect(sample.svgPath).toBe('');
    });
  });

  describe('Sample.deleteMixtureComponent()', () => {
    it('removes the specified component from components array', () => {
      const sample = new Sample();
      sample.sample_type = 'Mixture';
      const comp1 = {
        id: 1, material_group: 'solid', amount_g: 5, position: 0
      };
      const comp2 = {
        id: 2, material_group: 'solid', amount_g: 10, position: 1
      };
      sample.components = [comp1, comp2];

      sample.deleteMixtureComponent(comp1);

      expect(sample.components.length).toBe(1);
      expect(sample.components[0]).toBe(comp2);
    });

    it('updates component positions after deletion', () => {
      const sample = new Sample();
      sample.sample_type = 'Mixture';
      const comp1 = {
        id: 1, material_group: 'solid', amount_g: 5, position: 0, reference: true
      };
      const comp2 = {
        id: 2, material_group: 'solid', amount_g: 10, position: 1
      };
      const comp3 = {
        id: 3, material_group: 'solid', amount_g: 15, position: 2
      };
      sample.components = [comp1, comp2, comp3];

      sample.deleteMixtureComponent(comp2);

      expect(sample.components[0].position).toBe(0);
      expect(sample.components[1].position).toBe(1);
    });

    it('recalculates total mixture mass after deletion', () => {
      const sample = new Sample();
      sample.sample_type = 'Mixture';
      const comp1 = {
        id: 1, material_group: 'solid', amount_g: 5, position: 0
      };
      const comp2 = {
        id: 2, material_group: 'solid', amount_g: 10, position: 1
      };
      sample.components = [comp1, comp2];

      sample.deleteMixtureComponent(comp1);

      expect(sample.sample_details.total_mixture_mass_g).toBeCloseTo(10, 6);
    });

    it('clears molecule data when last component is deleted', () => {
      const sample = new Sample();
      sample.sample_type = 'Mixture';
      sample.molecule = { id: 123 };
      sample.molfile = 'test molfile';
      sample.sample_svg_file = 'test.svg';
      const comp1 = {
        id: 1, material_group: 'solid', amount_g: 5, position: 0
      };
      sample.components = [comp1];

      sample.deleteMixtureComponent(comp1);

      expect(sample.components.length).toBe(0);
      expect(sample.molecule).toBeNull();
      expect(sample.molfile).toBe('');
      expect(sample.sample_svg_file).toBeNull();
    });

    it('does not clear molecule data when other components remain', () => {
      const sample = new Sample();
      sample.sample_type = 'Mixture';
      sample.molecule = { id: 123 };
      sample.molfile = 'test molfile';
      sample.sample_svg_file = 'test.svg';
      const comp1 = {
        id: 1, material_group: 'solid', amount_g: 5, position: 0, reference: true
      };
      const comp2 = {
        id: 2, material_group: 'solid', amount_g: 10, position: 1
      };
      sample.components = [comp1, comp2];

      sample.deleteMixtureComponent(comp1);

      expect(sample.components.length).toBe(1);
      expect(sample.molecule.id).toBe(123);
      expect(sample.molfile).toBe('test molfile');
      expect(sample.sample_svg_file).toBe('test.svg');
    });

    it('handles deletion when components array is empty', () => {
      const sample = new Sample();
      sample.sample_type = 'Mixture';
      sample.components = [];
      const comp1 = {
        id: 1, material_group: 'solid', amount_g: 5
      };

      expect(() => sample.deleteMixtureComponent(comp1)).not.toThrow();
      expect(sample.components.length).toBe(0);
    });

    it('handles deletion of non-existent component', () => {
      const sample = new Sample();
      sample.sample_type = 'Mixture';
      const comp1 = {
        id: 1, material_group: 'solid', amount_g: 5, position: 0
      };
      const comp2 = {
        id: 2, material_group: 'solid', amount_g: 10, position: 1
      };
      const nonExistent = { id: 999 };
      sample.components = [comp1, comp2];

      sample.deleteMixtureComponent(nonExistent);

      expect(sample.components.length).toBe(2);
    });
  });

  describe('Sample.isNoStructureSample()', () => {
    it('should return true when molecule has DUMMY inchikey and molfile is null', () => {
      const sample = new Sample();
      sample.molecule = { inchikey: 'DUMMY' };
      sample.molfile = null;
      expect(sample.isNoStructureSample()).toBe(true);
    });

    it('should return false when molecule has real inchikey', () => {
      const sample = new Sample();
      sample.molecule = { inchikey: 'BQJCRHHNABKAKU-KBQPJGBKSA-N' };
      sample.molfile = null;
      expect(sample.isNoStructureSample()).toBe(false);
    });

    it('should return false when molfile is not null', () => {
      const sample = new Sample();
      sample.molecule = { inchikey: 'DUMMY' };
      sample.molfile = 'some molfile content';
      expect(sample.isNoStructureSample()).toBe(false);
    });

    it('should return false when molecule is null', () => {
      const sample = new Sample();
      sample.molecule = null;
      sample.molfile = null;
      expect(sample.isNoStructureSample()).toBe(false);
    });
  });

  describe('Sample.getMoleculeId()', () => {
    it('should return M{id} when decoupled and has molfile', () => {
      const sample = new Sample();
      sample.id = 123;
      sample.decoupled = true;
      sample.molfile = 'some molfile content';
      expect(sample.getMoleculeId()).toBe('M123');
    });

    it('should include molecule id and any-any when not decoupled and no stereo', () => {
      const sample = new Sample();
      sample.id = 123;
      sample.decoupled = false;
      sample.molecule = { id: 77 };
      sample.stereo = null;
      expect(sample.getMoleculeId()).toBe('M77_any_any');
    });

    it('should include molecule id and any-any when decoupled without molfile (fallback path)', () => {
      const sample = new Sample();
      sample.id = 123;
      sample.decoupled = true;
      sample.molfile = null;
      sample.molecule = { id: 55 };
      sample.stereo = null;
      expect(sample.getMoleculeId()).toBe('M55_any_any');
    });
  });

  describe('Sample.getChildrenCount()', () => {
    it('should return children_count from static object when available', () => {
      const sample = new Sample();
      sample.id = 123;
      Sample.children_count[123] = 5;
      expect(sample.getChildrenCount()).toBe(5);
    });

    it('should return instance children_count when static not available', () => {
      const sample = new Sample();
      sample.id = 123;
      delete Sample.children_count[123];
      sample.children_count = 3;
      expect(sample.getChildrenCount()).toBe(3);
    });

    it('should be NaN when neither static nor instance count available', () => {
      const sample = new Sample();
      sample.id = 123;
      delete Sample.children_count[123];
      expect(Number.isNaN(sample.getChildrenCount())).toBe(true);
    });
  });

  describe('Sample.buildSplitShortLabel()', () => {
    it('should build split short label with incremented children count', () => {
      const sample = new Sample();
      sample.short_label = 'A';
      sample.getChildrenCount = () => 2;

      const result = sample.buildSplitShortLabel();
      expect(result).toBe('A-3');
    });

    it('should handle short_label with existing split notation', () => {
      const sample = new Sample();
      sample.short_label = 'A-2';
      sample.getChildrenCount = () => 1;

      const result = sample.buildSplitShortLabel();
      expect(result).toBe('A-2-2');
    });
  });

  describe('Sample.buildCopy()', () => {
    it('should create a copy of the sample', () => {
      const sample = new Sample();
      sample.name = 'Test Sample';
      sample.purity = 0.95;
      sample.molecule = { id: 1, iupac_name: 'Test Molecule' };

      const copy = sample.buildCopy();

      expect(copy).toBeInstanceOf(Sample);
      expect(copy.name).toBe('Test Sample');
      expect(copy.purity).toBe(0.95);
      expect(copy.molecule).toEqual(sample.molecule);
    });

    it('should handle sample with stereo information', () => {
      const sample = new Sample();
      sample.stereo = { abs: 'R', rel: 'S' };

      const copy = sample.buildCopy();

      expect(copy.stereo).toEqual({ abs: 'R', rel: 'S' });
    });
  });

  describe('Sample.buildChild()', () => {
    it('should increment counter and create child sample', () => {
      const originalCounter = Sample.counter;
      const sample = new Sample();
      sample.name = 'Parent Sample';

      const child = sample.buildChild();

      expect(Sample.counter).toBe(originalCounter + 1);
      expect(child).toBeInstanceOf(Sample);
    });
  });

  describe('Sample.buildChildWithoutCounter()', () => {
    it('should create child sample without incrementing counter', () => {
      const originalCounter = Sample.counter;
      const sample = new Sample();
      sample.name = 'Parent Sample';
      sample.external_label = 'EXT-001';

      const child = sample.buildChildWithoutCounter();

      expect(Sample.counter).toBe(originalCounter);
      expect(child).toBeInstanceOf(Sample);
      expect(child.name).toBe('Parent Sample');
      expect(child.external_label).toBe('EXT-001');
    });
  });

  describe('Sample.updateConcentrationFromSolvent() for gas products', () => {
    it('derives concn from persisted ppm so it survives reload', async () => {
      const gasSample = await SampleFactory.build('SampleFactory.water_100g');
      gasSample.gas_type = 'gas';
      gasSample.gas_phase_data = { part_per_million: 1000 };
      gasSample.concn = null;

      // concn is transient; the ppm is what persists, so a reload-time
      // recompute must rebuild concn from ppm rather than leaving it blank.
      gasSample.updateConcentrationFromSolvent(undefined);

      expect(gasSample.concn).toBeCloseTo(1000 * 4.1e-8, 12);
    });

    it('sets concn to 0 when ppm is missing', async () => {
      const gasSample = await SampleFactory.build('SampleFactory.water_100g');
      gasSample.gas_type = 'gas';
      gasSample.gas_phase_data = {};
      gasSample.concn = 0.5;

      gasSample.updateConcentrationFromSolvent(undefined);

      expect(gasSample.concn).toBe(0);
    });
  });

  describe('Sample.serialize()', () => {
    it('should serialize sample with all properties', () => {
      const sample = new Sample();
      sample.name = 'Test Sample';
      sample.external_label = 'EXT-001';
      sample.target_amount_value = 100;
      sample.target_amount_unit = 'mg';
      sample.purity = 0.95;
      sample.short_label = 'A';
      sample.solvent = 'Water';
      sample.location = 'Fridge A1';
      sample.molfile = 'molfile content';
      sample.molecule = { id: 1, iupac_name: 'Test Molecule' };
      sample.sample_svg_file = 'test.svg';
      sample.is_top_secret = true;
      sample.dry_solvent = 'DMSO';
      sample.parent_id = 123;
      sample.density = 1.2;
      sample.boiling_point_upperbound = 100;
      sample.boiling_point_lowerbound = 80;
      sample.melting_point_upperbound = 50;
      sample.melting_point_lowerbound = 40;
      sample.residues = [{ type: 'test' }];
      sample.elemental_compositions = [{ formula: 'C6H12O6' }];
      sample.is_split = true;
      sample.is_new = true;
      sample.imported_readout = 'test readout';
      sample.container = { id: 1 };
      sample.xref = { id: 1 };
      sample.stereo = { abs: 'R' };
      sample.user_labels = ['label1', 'label2'];
      sample.decoupled = true;
      sample.molecular_mass = 180.16;
      sample.sum_formula = 'C6H12O6';
      sample.inventory_sample = true;
      sample.segments = [{ id: 1 }];
      sample.sample_type = 'Micromolecule';
      sample.sample_details = { test: 'detail' };

      const serialized = sample.serialize();

      expect(serialized.name).toBe('Test Sample');
      expect(serialized.external_label).toBe('EXT-001');
      expect(serialized.target_amount_value).toBe(100);
      expect(serialized.target_amount_unit).toBe('mg');
      expect(serialized.purity).toBe(0.95);
      expect(serialized.short_label).toBe('A');
      expect(serialized.solvent).toBe('Water');
      expect(serialized.location).toBe('Fridge A1');
      expect(serialized.molfile).toBe('molfile content');
      expect(serialized.molecule_id).toBe(1);
      expect(serialized.sample_svg_file).toBe('test.svg');
      expect(serialized.is_top_secret).toBe(true);
      expect(serialized.dry_solvent).toBe('DMSO');
      expect(serialized.parent_id).toBe(123);
      expect(serialized.density).toBe(1.2);
      expect(serialized.boiling_point_upperbound).toBe(100);
      expect(serialized.boiling_point_lowerbound).toBe(80);
      expect(serialized.melting_point_upperbound).toBe(50);
      expect(serialized.melting_point_lowerbound).toBe(40);
      expect(serialized.residues).toEqual([{ type: 'test' }]);
      expect(serialized.elemental_compositions).toEqual([{ formula: 'C6H12O6' }]);
      expect(serialized.is_split).toBe(true);
      expect(serialized.is_new).toBe(true);
      expect(serialized.imported_readout).toBe('test readout');
      expect(serialized.container).toEqual({ id: 1 });
      expect(serialized.xref).toEqual({ id: 1 });
      expect(serialized.stereo).toEqual({ abs: 'R' });
      expect(serialized.user_labels).toEqual(['label1', 'label2']);
      expect(serialized.decoupled).toBe(true);
      expect(serialized.molecular_mass).toBe(180.16);
      expect(serialized.sum_formula).toBe('C6H12O6');
      expect(serialized.inventory_sample).toBe(true);
      expect(serialized.segments).toHaveLength(1);
      expect(serialized.sample_type).toBe('Micromolecule');
      expect(serialized.sample_details).toEqual({ test: 'detail' });
    });

    it('should handle null molecule_id when molecule id is _none_', () => {
      const sample = new Sample();
      sample.molecule = { id: '_none_' };

      const serialized = sample.serialize();

      expect(serialized).not.toHaveProperty('molecule_id');
    });

    it('should handle empty user_labels', () => {
      const sample = new Sample();
      sample.user_labels = null;

      const serialized = sample.serialize();

      expect(serialized.user_labels).toEqual([]);
    });
  });

  describe('Sample.cleanBoilingMelting()', () => {
    it('should set boiling_point and melting_point to null', () => {
      const sample = new Sample();
      sample.boiling_point = 100;
      sample.melting_point = 50;

      sample.cleanBoilingMelting();

      expect(sample.boiling_point).toBeNull();
      expect(sample.melting_point).toBeNull();
    });
  });

  describe('Sample.filterElementalComposition()', () => {
    it('should keep only formula entry (id null) and append found entry', () => {
      const sample = new Sample();
      sample.elemental_compositions = [
        { composition_type: 'formula', id: 1, formula: 'C6H12O6' },
        { composition_type: 'loading', id: 2, loading: 0.5 }
      ];

      sample.filterElementalComposition();

      expect(sample.elemental_compositions.length).toBe(2);
      expect(sample.elemental_compositions[0].composition_type).toBe('formula');
      expect(sample.elemental_compositions[0].id).toBeNull();
      expect(sample.elemental_compositions[1].composition_type).toBe('found');
    });
  });

  // Residue helpers rely on a richer structure and are covered elsewhere; skipping here

  // Skipping low-level residue mutation tests in this suite

  describe('Sample.filterSampleData()', () => {
    it('should reset numeric amount fields to defaults', () => {
      const sample = new Sample();
      sample.target_amount_value = 123;
      sample.real_amount_value = 456;

      sample.filterSampleData();

      expect(sample.target_amount_value).toBe(0);
      expect(sample.real_amount_value).toBe(0);
    });
  });

  describe('Sample.updateRange()', () => {
    it('should update range fields correctly', () => {
      const sample = new Sample();

      sample.updateRange('boiling_point', 80, 100);

      expect(sample.boiling_point_lowerbound).toBe(80);
      expect(sample.boiling_point_upperbound).toBe(100);
      expect(sample.boiling_point_display).toBe('80 – 100');
    });

    it('should handle empty string bounds', () => {
      const sample = new Sample();
      sample.updateRange('melting_point', '', '');
      expect(sample.melting_point_lowerbound).toBe('');
      expect(sample.melting_point_upperbound).toBe('');
      expect(sample.melting_point_display).toBe('');
    });

    it('should handle equal bounds as single value', () => {
      const sample = new Sample();
      sample.updateRange('boiling_point', 100, 100);
      expect(sample.boiling_point_lowerbound).toBe(100);
      expect(sample.boiling_point_upperbound).toBe('');
      expect(sample.boiling_point_display).toBe('100');
    });

    it('should treat positive infinity upper bound as open-ended', () => {
      const sample = new Sample();
      sample.updateRange('melting_point', 300, Number.POSITIVE_INFINITY, '>300');
      expect(sample.melting_point_lowerbound).toBe(300);
      expect(sample.melting_point_upperbound).toBe('');
      expect(sample.melting_point_display).toBe('>300');
      expect(sample.xref.melting_point_label).toBe('>300');
    });

    it('should treat negative infinity lower bound as open-ended', () => {
      const sample = new Sample();
      sample.updateRange('boiling_point', Number.NEGATIVE_INFINITY, 50, '<50');
      expect(sample.boiling_point_lowerbound).toBe('');
      expect(sample.boiling_point_upperbound).toBe(50);
      expect(sample.boiling_point_display).toBe('<50');
      expect(sample.xref.boiling_point_label).toBe('<50');
    });

    it('should remove the xref label when an empty label is supplied', () => {
      const sample = new Sample();
      sample.xref = { melting_point_label: '>300' };
      sample.updateRange('melting_point', '', '', '');
      expect(sample.xref.melting_point_label).toBeUndefined();
      expect(sample.melting_point_display).toBe('');
    });
  });

  describe('Sample.prepareRangeBound (via constructor)', () => {
    it('uses xref label as display when present', () => {
      const sample = new Sample({
        melting_point: '300..Infinity',
        xref: { melting_point_label: '>300' },
      });
      expect(sample.melting_point_display).toBe('>300');
    });

    it('formats open-upper bound without xref label as bare number', () => {
      const sample = new Sample({ melting_point: '300..Infinity' });
      expect(sample.melting_point_lowerbound).toBe(300);
      expect(sample.melting_point_upperbound).toBeNull();
      expect(sample.melting_point_display).toBe('300');
    });

    it('formats open-lower bound without xref label using "<" notation', () => {
      const sample = new Sample({ melting_point: '-Infinity..200' });
      expect(sample.melting_point_lowerbound).toBeNull();
      expect(sample.melting_point_upperbound).toBe(200);
      expect(sample.melting_point_display).toBe('<200');
    });
  });

  describe('Sample.applyMixturePropertiesToSample()', () => {
    it('should apply mixture properties to target sample', () => {
      const sourceSample = new Sample();
      sourceSample.sample_type = 'Mixture';
      sourceSample.sample_details = { total_mixture_mass_g: 50 };

      const targetSample = new Sample();
      const calls = [];
      targetSample.setAmount = (arg) => calls.push(arg);

      sourceSample.applyMixturePropertiesToSample(targetSample);

      expect(calls.length).toBe(1);
      expect(calls[0]).toEqual({ value: 50, unit: 'g' });
    });

    it('should not apply properties when not a mixture', () => {
      const sourceSample = new Sample();
      sourceSample.sample_type = 'Micromolecule';
      sourceSample.sample_details = { total_mixture_mass_g: 50 };

      const targetSample = new Sample();
      const calls = [];
      targetSample.setAmount = (arg) => calls.push(arg);

      sourceSample.applyMixturePropertiesToSample(targetSample);

      expect(calls.length).toBe(0);
    });

    it('should not apply properties when sample_details is undefined', () => {
      const sourceSample = new Sample();
      sourceSample.sample_type = 'Mixture';
      sourceSample.sample_details = undefined;

      const targetSample = new Sample();
      const calls = [];
      targetSample.setAmount = (arg) => calls.push(arg);

      sourceSample.applyMixturePropertiesToSample(targetSample);

      expect(calls.length).toBe(0);
    });
  });

  describe('Sample static methods', () => {
    describe('Sample.copyFromSampleAndCollectionId()', () => {
      it('should handle sample with buildCopy method', () => {
        const originalSample = new Sample();
        originalSample.sample_type = 'Mixture';
        originalSample.amount_value = 100;
        originalSample.buildCopy = () => {
          const copy = new Sample();
          copy.sample_type = 'Mixture';
          copy.amount_value = 100;
          return copy;
        };

        const result = Sample.copyFromSampleAndCollectionId(originalSample, 123);

        expect(result).toBeInstanceOf(Sample);
        expect(result.amount_value).toBe(100);
      });
    });
  });

  describe('Sample getters and setters', () => {
    describe('is_top_secret getter', () => {
      it('should return _is_top_secret value', () => {
        const sample = new Sample();
        sample._is_top_secret = true;
        expect(sample.is_top_secret).toBe(true);
      });
    });

    describe('isSplit setter', () => {
      it('should set is_split property', () => {
        const sample = new Sample();
        sample.isSplit = true;
        expect(sample.is_split).toBe(true);
      });
    });
  });

  describe('Sample edge cases and error handling', () => {
    // Constructor does not support null args, ensure undefined/empty does not throw

    it('should handle constructor with undefined args', () => {
      expect(() => new Sample(undefined)).not.toThrow();
    });

    it('should handle empty constructor', () => {
      expect(() => new Sample()).not.toThrow();
    });

    it('should handle serialize with null molecule', () => {
      const sample = new Sample();
      sample.molecule = null;

      const serialized = sample.serialize();

      expect(serialized).not.toHaveProperty('molecule');
      expect(serialized).not.toHaveProperty('molecule_id');
    });

    it('should handle serialize with null molecule_name', () => {
      const sample = new Sample();
      sample.molecule_name = null;

      const serialized = sample.serialize();

      expect(serialized).not.toHaveProperty('molecule_name_id');
    });
  });

  describe('Sample solvent scaling through zero mass', () => {
    it('clears the old solvent scaling basis when total mass is recomputed', () => {
      const mixture = new Sample({
        id: 600, sample_type: 'Mixture', amount_value: 0, amount_unit: 'g',
        solvent: [{ amount_l: 0.01, density: 1 }],
        sample_details: { solvent_scaling_mass_g: 11 },
      });
      mixture.initialComponents([new Component({
        id: 601, position: 0, reference: true, material_group: 'solid', purity: 1,
        amount_mol: 0, amount_g: 0, molecule: { molecular_weight: 100 },
      })]);

      mixture.calculateTotalMixtureMass();

      expect(mixture.amount_g).toBe(10);
      expect(mixture.sample_details.solvent_scaling_mass_g).toBeUndefined();
      expect(mixture.serializeMaterial().sample_details.solvent_scaling_mass_g).toBeUndefined();
      mixture.setAmount({ value: 0, unit: 'g' });
      mixture.setAmount({ value: 22, unit: 'g' });
      expect(mixture.solvent[0].amount_l).toBeCloseTo(0.022, 12);
    });

    ['setAmount', 'setAmountAndNormalizeToGram'].forEach((setter) => {
      [false, true].forEach((reloadAtZero) => {
        it(`recovers the solvent basis with ${setter}, reload at zero=${reloadAtZero}`, () => {
          let mixture = new Sample({
            id: 600, sample_type: 'Mixture', amount_value: 11, amount_unit: 'g',
            solvent: [{ amount_l: 0.01, density: 1 }],
          });
          mixture.initialComponents([new Component({
            id: 601, position: 0, reference: true, material_group: 'solid', purity: 1,
            amount_mol: 0.01, amount_g: 1, relative_molecular_weight: 1100,
            molecule: { molecular_weight: 100 },
          })]);

          mixture[setter]({ value: 0, unit: 'g' });
          mixture[setter]({ value: 0, unit: 'g' });
          expect(mixture.solvent[0].amount_l).toBe(0.01);
          if (reloadAtZero) {
            const payload = JSON.parse(JSON.stringify(mixture.serializeMaterial()));
            mixture = new Sample(payload);
            mixture.initialComponents(payload.components.map(Component.deserializeData));
          }
          mixture[setter]({ value: 22, unit: 'g' });

          expect(mixture.amount_g).toBe(22);
          expect(mixture.solvent[0].amount_l).toBeCloseTo(0.02, 12);
          expect(mixture.components[0].amount_mol).toBeCloseTo(0.02, 12);
          mixture[setter]({ value: 11, unit: 'g' });
          expect(mixture.solvent[0].amount_l).toBeCloseTo(0.01, 12);
        });
      });
    });
  });

  describe('Sample.setTotalMixtureVolume()', () => {
    ['target', 'real'].forEach((amountType) => {
      [false, true].forEach((hasSolvent) => {
        it(`keeps component mass when clearing ${amountType} volume, internal solvent=${hasSolvent}`, () => {
          const sample = new Sample({
            sample_type: 'Mixture', amountType,
            [`${amountType}_amount_value`]: 10, [`${amountType}_amount_unit`]: 'g', density: 2,
            sample_details: { total_mixture_mass_g: 10, total_mixture_volume_l: 0.005 },
            solvent: hasSolvent ? [{ amount_l: 0.005, density: 1 }] : [],
          });
          sample.initialComponents([150, 200].map((molecularWeight, index) => new Component({
            id: index + 1, position: index, reference: index === 0, material_group: 'solid', purity: 1,
            amount_mol: index === 0 ? 0.02 : 0.01, amount_g: index === 0 ? 3 : 2,
            relative_molecular_weight: index === 0 ? 500 : 1000,
            molecule: { molecular_weight: molecularWeight },
          })));
          sample.setTotalMixtureVolume(0.005);
          expect(sample.amount_g).toBeCloseTo(10, 12);

          sample.setTotalMixtureVolume(0);

          const expectedMass = hasSolvent ? 10 : 5;
          expect(sample.total_mixture_volume_l).toBe(0);
          expect(sample.density).toBe(0);
          expect(sample.amount_unit).toBe('g');
          expect(sample.amount_g).toBeCloseTo(expectedMass, 12);
          expect(sample.total_mixture_mass_g).toBeCloseTo(expectedMass, 12);
          expect(sample.amount_mol).toBeCloseTo(0.02, 12);
          expect(sample.components.map((component) => component.amount_mol)).toEqual([0.02, 0.01]);
          if (hasSolvent) expect(sample.solvent[0].amount_l).toBe(0.005);

          const payload = JSON.parse(JSON.stringify(sample.serializeMaterial()));
          expect(payload[`${amountType}_amount_unit`]).toBe('g');
          expect(payload[`${amountType}_amount_value`]).toBeCloseTo(expectedMass, 12);
          const reopened = new Sample(payload);
          reopened.initialComponents(payload.components.map(Component.deserializeData));
          expect(reopened.amount_g).toBeCloseTo(expectedMass, 12);
          expect(reopened.amount_mol).toBeCloseTo(0.02, 12);

          // A later positive volume must still use the volume-based quantity.
          sample.setTotalMixtureVolume(0.005);
          expect(sample.amount_unit).toBe('l');
          expect(sample.amount_l).toBe(0.005);
          expect(sample.amount_g).toBeCloseTo(10, 12);
        });
      });
    });
  });

  describe('Sample.calculateTotalMixtureMass()', () => {
    ['entered total', 'liters', 'zero'].forEach((volumeSource) => {
      it(`keeps the ${volumeSource} volume basis stable across recalculations`, () => {
        const sample = new Sample({
          sample_type: 'Mixture', density: 1.1,
          amount_value: volumeSource === 'liters' ? 0.01 : 11,
          amount_unit: volumeSource === 'liters' ? 'l' : 'g',
          sample_details: volumeSource === 'liters' ? {} : {
            total_mixture_volume_l: volumeSource === 'zero' ? 0 : 0.01,
          },
        });
        sample.components = [
          { material_group: 'solid', amount_g: 1 },
          { material_group: 'liquid', density: 0.8, amount_l: 0.0025 },
        ];

        for (let iteration = 0; iteration < 3; iteration += 1) {
          sample.calculateTotalMixtureMass();

          // A litre quantity supplies a density basis, not additional carrier mass.
          expect(sample.amount_g).toBeCloseTo(volumeSource === 'entered total' ? 11 : 3, 12);
          expect(sample.sample_details.total_mixture_volume_l).toBe(
            volumeSource === 'liters' ? undefined : volumeSource === 'zero' ? 0 : 0.01
          );
          expect(sample.enteredMixtureTotalVolume()).toBe(volumeSource === 'zero' ? 0 : 0.01);
          expect(sample.density).toBeCloseTo(volumeSource === 'zero' ? 0 : volumeSource === 'liters' ? 0.3 : 1.1, 12);
        }
      });
    });

    it('keeps a zero-mass portion total volume, including when liters have no density', () => {
      const portion = new Sample({
        id: 502, parent_id: 500, sample_type: 'Mixture', amount_value: 0.01, amount_unit: 'l', density: 0,
        sample_details: { total_mixture_mass_g: 11, total_mixture_volume_l: 0.01 },
      });

      portion.calculateTotalMixtureMass();
      portion.calculateTotalMixtureMass();

      expect(portion.sample_details.total_mixture_volume_l).toBe(0.01);
      expect(portion.serializeMaterial().sample_details.total_mixture_volume_l).toBe(0.01);
    });

    it('recalculates canonical relative molecular weights from the editor component amounts', () => {
      const sample = new Sample({ sample_type: 'Mixture', sample_details: {} });
      sample.components = [
        new Component({
          position: 0, reference: true, material_group: 'solid',
          amount_g: 36, amount_mol: 2, relative_molecular_weight: 999,
        }),
        new Component({
          position: 1, material_group: 'solid',
          amount_g: 14, amount_mol: 0.5, relative_molecular_weight: 333,
        }),
      ];

      sample.calculateTotalMixtureMass();

      expect(sample.total_mixture_mass_g).toBe(50);
      expect(sample.components.map((component) => component.relative_molecular_weight)).toEqual([25, 100]);
      expect(sample.sample_details.reference_relative_molecular_weight).toBe(25);

      sample.components[0].amount_g = 72;
      sample.components[0].amount_mol = 4;
      sample.calculateTotalMixtureMass();

      expect(sample.total_mixture_mass_g).toBe(86);
      expect(sample.components.map((component) => component.relative_molecular_weight)).toEqual([21.5, 172]);
      expect(sample.sample_details.reference_relative_molecular_weight).toBe(21.5);
    });

    it('sums solids and liquids, and includes solvents when total volume is NOT present', () => {
      const s = new Sample();
      s.sample_type = 'Mixture';
      // Components: one solid (amount_g), one liquid (density, amount_l)
      s.components = [
        { material_group: 'solid', amount_g: 12.5 },
        { material_group: 'liquid', density: 0.8, amount_l: 0.01 } // 0.8 g/mL * 10 mL = 8 g
      ];
      // Solvents contribute by amount_l and optional density
      s.solvent = [
        { amount_l: 0.002, density: 1.2 }, // 1.2 g/mL * 2 mL = 2.4 g
        { amount_l: 0.001 } // default density 1.0 g/mL -> 1 g
      ];

      s.calculateTotalMixtureMass();

      const expected = 12.5 + 8 + 2.4 + 1; // 23.9 g
      expect(s.sample_details.total_mixture_mass_g).toBeCloseTo(expected, 6);
    });

    it('when total volume IS present, skips solvents and adds remaining volume mass after subtracting liquid components', () => {
      const s = new Sample();
      s.sample_type = 'Mixture';
      s.components = [
        { material_group: 'solid', amount_g: 12.5 },
        { material_group: 'liquid', density: 0.8, amount_l: 0.01 } // 0.8 g/mL * 10 mL = 8 g
      ];
      s.solvent = [
        { amount_l: 0.002, density: 1.2 }, // would be 2.4 g if counted
        { amount_l: 0.001 } // would be 1 g if counted
      ];
      // Provide total volume = 10 mL
      // Calculation: solid (12.5) + liquid component (8) + remaining volume (10 - 8 = 2) = 22.5 g
      s.sample_details = { total_mixture_volume_l: 0.01 };

      s.calculateTotalMixtureMass();

      // Expected: 12.5 (solid) + 8 (liquid component) + (10 - 8) (remaining volume mass) = 22.5 g
      // The code subtracts liquid component mass from total volume mass, then adds the remainder
      const expected = 12.5 + 8 + (10 - 8); // = 22.5 g (solvents ignored)
      expect(s.sample_details.total_mixture_mass_g).toBeCloseTo(expected, 6);
    });

    it('does not error when not a mixture or has no components', () => {
      const s1 = new Sample();
      s1.sample_type = 'Micromolecule';
      s1.components = [];
      expect(() => s1.calculateTotalMixtureMass()).not.toThrow();

      const s2 = new Sample();
      s2.sample_type = 'Mixture';
      s2.components = [];
      expect(() => s2.calculateTotalMixtureMass()).not.toThrow();
    });

    it('updates density when total volume is provided afterwards', () => {
      const s = new Sample();
      s.sample_type = 'Mixture';
      s.components = [
        { material_group: 'liquid', density: 1.0, amount_l: 0.005, handleTotalVolumeChanges: () => {} } // 1.0 g/mL * 5 mL = 5 g
      ];

      s.calculateTotalMixtureMass(); // sets total_mixture_mass_g = 5 (no total volume yet)
      s.setTotalMixtureVolume(0.01); // 10 mL; recalculates: 5 g (component) + (10 - 5) g (remaining volume) = 10 g

      // density = total_mass_g / total_volume_mL = 10 g / 10 mL = 1.0 g/mL
      expect(s.density).toBeCloseTo(1.0, 6);
    });
  });

  describe('Sample.total_mixture_mass_g getter', () => {
    it('returns the total mixture mass when set and valid', () => {
      const s = new Sample();
      s.sample_details = { total_mixture_mass_g: 0.45 };
      expect(s.total_mixture_mass_g).toBe(0.45);
    });

    it('returns null when total_mixture_mass_g is not set', () => {
      const s = new Sample();
      s.sample_details = {};
      expect(s.total_mixture_mass_g).toBeNull();
    });

    it('returns null when total_mixture_mass_g is null', () => {
      const s = new Sample();
      s.sample_details = { total_mixture_mass_g: null };
      expect(s.total_mixture_mass_g).toBeNull();
    });

    it('returns null when total_mixture_mass_g is not a finite number', () => {
      const s = new Sample();
      s.sample_details = { total_mixture_mass_g: Infinity };
      expect(s.total_mixture_mass_g).toBeNull();

      s.sample_details = { total_mixture_mass_g: NaN };
      expect(s.total_mixture_mass_g).toBeNull();
    });

    it('returns null when sample_details is undefined', () => {
      const s = new Sample();
      s.sample_details = undefined;
      expect(s.total_mixture_mass_g).toBeNull();
    });
  });

  describe('Sample.updateMixtureDensity()', () => {
    it('sets density = total_mass_g / total_volume_mL for liquid mixtures with volume', () => {
      const s = new Sample();
      s.sample_type = 'Mixture';
      s.components = [{ material_group: 'liquid' }];
      s.sample_details = { total_mixture_mass_g: 7.5, total_mixture_volume_l: 0.015 }; // 15 mL

      s.updateMixtureDensity();

      // 7.5 g / 15 mL = 0.5 g/mL
      expect(s.density).toBeCloseTo(0.5, 6);
    });

    it('clears a saved density when no total volume was entered', () => {
      const sample = new Sample({
        sample_type: 'Mixture', amount_value: 7.26, amount_unit: 'g', density: 0.864,
        sample_details: { total_mixture_mass_g: 7.26 },
      });
      sample.components = [{ material_group: 'liquid' }];

      sample.updateMixtureDensity();
      sample.updateMixtureDensity();

      expect(sample.density).toBe(0);
      expect(sample.amount_g).toBe(7.26);
    });

    it('resets density to 0 when volume is missing', () => {
      const s = new Sample();
      s.sample_type = 'Mixture';
      s.components = [{ material_group: 'liquid' }];
      s.sample_details = { total_mixture_mass_g: 7.5, total_mixture_volume_l: 0 };

      s.updateMixtureDensity();
      expect(s.density).toBe(0);
    });
  });

  describe('Sample.updateConcentrationFromSolvent()', () => {
    let sample;
    let reaction;

    // Helper: build a solvent sample with a given volume in liters, used to
    // drive the real Reaction's combined-volume calculation.
    const buildSolvent = (volumeL) => new Sample({
      amount_value: volumeL,
      amount_unit: 'l',
    });

    beforeEach(() => {
      // Create sample with amount_mol by setting up a reference component
      // For mixtures, amount_mol uses calculateMixtureAmountMol() which requires a reference component
      sample = new Sample({
        amount_value: 0.1,
        amount_unit: 'mol',
        sample_type: 'Mixture'
      });
      // Set up a reference component so amount_mol returns a valid number
      const refComp = new Component({});
      refComp.amount_mol = 0.1;
      refComp.reference = true;
      refComp.component_properties = {};
      sample.initialComponents([refComp]);
      sample.sample_details = { reference_component_changed: true };

      // Use a real Reaction instance so that `reactionVolumeForConcentration`
      // and `calculateCombinedReactionVolume` exercise their production logic.
      reaction = Reaction.buildEmpty();
      reaction.volume = 0.5;
      reaction.concentration_mode = Reaction.CONCENTRATION_MODES.COMBINED;
      // Combined volume = 0.2 L (single solvent)
      reaction.solvents = [buildSolvent(0.2)];
    });

    it('uses reaction volume in reaction_volume mode', () => {
      reaction.concentration_mode = Reaction.CONCENTRATION_MODES.REACTION_VOLUME;
      reaction.volume = 0.5;

      sample.updateConcentrationFromSolvent(reaction);

      expect(sample.concn).toBeCloseTo(0.2, 5); // 0.1 mol / 0.5 L = 0.2 mol/L
    });

    it('uses combined volume in combined mode', () => {
      reaction.concentration_mode = Reaction.CONCENTRATION_MODES.COMBINED;
      reaction.solvents = [buildSolvent(0.2)];

      sample.updateConcentrationFromSolvent(reaction);

      expect(sample.concn).toBeCloseTo(0.5, 5); // 0.1 mol / 0.2 L = 0.5 mol/L
    });

    it('uses solvent volume only in solvents_only mode', () => {
      reaction.concentration_mode = Reaction.CONCENTRATION_MODES.SOLVENTS_ONLY;
      // Solvent volume is 0.1 L; a reactant volume must be ignored in this mode.
      reaction.solvents = [buildSolvent(0.1)];
      reaction.reactants = [buildSolvent(0.3)];

      sample.updateConcentrationFromSolvent(reaction);

      expect(sample.concn).toBeCloseTo(1.0, 5); // 0.1 mol / 0.1 L = 1.0 mol/L
    });

    it('sets concn to null when reaction volume is null and solvent volume is also null', () => {
      reaction.concentration_mode = Reaction.CONCENTRATION_MODES.REACTION_VOLUME;
      reaction.volume = null;
      // When reaction.volume is null, it falls back to the solvent volume
      reaction.solvents = [];

      sample.updateConcentrationFromSolvent(reaction);

      expect(sample.concn).toBe(null);
    });

    it('sets concn to null when reaction volume is 0 and solvent volume is also null', () => {
      reaction.concentration_mode = Reaction.CONCENTRATION_MODES.REACTION_VOLUME;
      reaction.volume = 0;
      // When reaction.volume is 0, it falls back to the solvent volume
      reaction.solvents = [];

      sample.updateConcentrationFromSolvent(reaction);

      expect(sample.concn).toBe(null);
    });

    it('sets concn to null when the default solvent volume is null', () => {
      reaction.solvents = [];

      sample.updateConcentrationFromSolvent(reaction);

      expect(sample.concn).toBe(null);
    });

    it('works for both mixtures and non-mixtures', () => {
      // Test for mixture - set up reference component so amount_mol returns a valid number
      const mixtureSample = new Sample({
        amount_value: 0.1,
        amount_unit: 'mol',
        sample_type: 'Mixture',
      });
      const refComp = new Component({});
      refComp.amount_mol = 0.1;
      refComp.reference = true;
      refComp.component_properties = {};
      mixtureSample.initialComponents([refComp]);
      mixtureSample.sample_details = { reference_component_changed: true };
      reaction.concentration_mode = Reaction.CONCENTRATION_MODES.REACTION_VOLUME;
      reaction.volume = 0.5;

      mixtureSample.updateConcentrationFromSolvent(reaction);
      expect(mixtureSample.concn).toBeCloseTo(0.2, 5);

      // Test for non-mixture - for non-mixtures, amount_mol is calculated differently
      // We'll use a sample with amount_value in grams and molecular weight to get amount_mol
      const nonMixtureSample = new Sample({
        amount_value: 18.015, // 1 mol of water in grams
        amount_unit: 'g',
        sample_type: 'Micromolecule',
        molecule: { molecular_weight: 18.015 }
      });
      reaction.concentration_mode = Reaction.CONCENTRATION_MODES.REACTION_VOLUME;
      reaction.volume = 0.5;

      nonMixtureSample.updateConcentrationFromSolvent(reaction);
      // 18.015 g / 18.015 g/mol = 1 mol, so concn = 1 mol / 0.5 L = 2 mol/L
      expect(nonMixtureSample.concn).toBeCloseTo(2.0, 5);
    });

    it('sets concn to null when amount_mol is invalid', () => {
      // Create sample with invalid amount_mol by not setting amount_value
      const sampleWithNullMol = new Sample({
        amount_value: null,
        amount_unit: 'mol',
        sample_type: 'Mixture',
      });
      reaction.concentration_mode = Reaction.CONCENTRATION_MODES.REACTION_VOLUME;
      reaction.volume = 0.5;

      sampleWithNullMol.updateConcentrationFromSolvent(reaction);

      expect(sampleWithNullMol.concn).toBe(null);
    });

    it('sets concn to null when reaction is null', () => {
      sample.updateConcentrationFromSolvent(null);

      expect(sample.concn).toBe(null);
    });

    it('keeps manually-entered concentration when preserveConcentration is set', () => {
      sample.concn = 1.23;
      sample.preserveConcentration = true;
      reaction.concentration_mode = Reaction.CONCENTRATION_MODES.REACTION_VOLUME;
      reaction.volume = 0.5;

      sample.updateConcentrationFromSolvent(reaction);

      expect(sample.concn).toBe(1.23);
    });

    it('resumes auto-updating concentration after preserveConcentration is cleared', () => {
      sample.concn = 1.23;
      sample.preserveConcentration = true;
      reaction.concentration_mode = Reaction.CONCENTRATION_MODES.REACTION_VOLUME;
      reaction.volume = 0.5;

      sample.updateConcentrationFromSolvent(reaction);
      expect(sample.concn).toBe(1.23);

      sample.preserveConcentration = false;
      sample.updateConcentrationFromSolvent(reaction);

      expect(sample.concn).toBeCloseTo(0.2, 5); // 0.1 mol / 0.5 L = 0.2 mol/L
    });

    it('derives gas-product concentration from persisted ppm, not amount/volume', () => {
      // Gas products derive concentration from ppm via the ideal gas law at
      // 25 °C, not from amount_mol / reaction_volume — see ReactionDetailsScheme.
      // The ppm persists while concn is transient, so it must be recomputed
      // from ppm on every pass (incl. load) rather than left blank.
      const gasProduct = new Sample({
        amount_value: 18.015, // 1 mol at MW 18.015
        amount_unit: 'g',
        sample_type: 'Micromolecule',
        molecule: { molecular_weight: 18.015 },
      });
      gasProduct.gas_type = 'gas';
      gasProduct.gas_phase_data = { part_per_million: 10000 };
      gasProduct.concn = null;
      reaction.concentration_mode = Reaction.CONCENTRATION_MODES.REACTION_VOLUME;
      reaction.volume = 0.5;

      gasProduct.updateConcentrationFromSolvent(reaction);

      // ppm-derived (10000 * 4.1e-8), NOT amount_mol / volume (1 / 0.5 = 2)
      expect(gasProduct.concn).toBeCloseTo(10000 * 4.1e-8, 12);
    });

    it('derives feedstock concentration from vessel volume in a gas-scheme reaction', () => {
      // Feedstocks live in the gas vessel; their concentration is derived from
      // vesselVolume, not the reaction volume.
      const feedstock = new Sample({
        amount_value: 18.015,
        amount_unit: 'g',
        sample_type: 'Micromolecule',
        molecule: { molecular_weight: 18.015 },
      });
      feedstock.gas_type = 'feedstock';
      reaction.gaseous = true;
      reaction.concentration_mode = Reaction.CONCENTRATION_MODES.REACTION_VOLUME;
      reaction.volume = 0.5; // reaction volume is intentionally different to confirm it's not used

      const vesselStub = sinon.stub(feedstock, 'fetchReactionVesselSizeFromStore').returns(2);
      feedstock.updateConcentrationFromSolvent(reaction);
      vesselStub.restore();

      // 18.015 g / 18.015 g/mol = 1 mol; 1 mol / 2 L (vessel) = 0.5 mol/L
      expect(feedstock.concn).toBeCloseTo(0.5, 5);
    });

    it('keeps user-entered feedstock concentration when preserveConcentration is set', () => {
      const feedstock = new Sample({
        amount_value: 18.015,
        amount_unit: 'g',
        sample_type: 'Micromolecule',
        molecule: { molecular_weight: 18.015 },
      });
      feedstock.gas_type = 'feedstock';
      feedstock.concn = 0.42;
      feedstock.preserveConcentration = true;
      reaction.gaseous = true;

      const vesselStub = sinon.stub(feedstock, 'fetchReactionVesselSizeFromStore').returns(2);
      feedstock.updateConcentrationFromSolvent(reaction);
      vesselStub.restore();

      expect(feedstock.concn).toBe(0.42);
    });

    it('sets feedstock concentration to null when vessel volume is unknown', () => {
      const feedstock = new Sample({
        amount_value: 18.015,
        amount_unit: 'g',
        sample_type: 'Micromolecule',
        molecule: { molecular_weight: 18.015 },
      });
      feedstock.gas_type = 'feedstock';
      reaction.gaseous = true;

      const vesselStub = sinon.stub(feedstock, 'fetchReactionVesselSizeFromStore').returns(null);
      feedstock.updateConcentrationFromSolvent(reaction);
      vesselStub.restore();

      expect(feedstock.concn).toBe(null);
    });

    it('still recalculates feedstock concentration when the reaction is not gaseous', () => {
      // Outside a gas-scheme reaction, gas_type carries no special semantics for
      // the concentration formula.
      const sample = new Sample({
        amount_value: 18.015,
        amount_unit: 'g',
        sample_type: 'Micromolecule',
        molecule: { molecular_weight: 18.015 },
      });
      sample.gas_type = 'feedstock';
      reaction.gaseous = false;
      reaction.concentration_mode = Reaction.CONCENTRATION_MODES.REACTION_VOLUME;
      reaction.volume = 0.5;

      sample.updateConcentrationFromSolvent(reaction);

      // 18.015 g / 18.015 g/mol = 1 mol; 1 mol / 0.5 L = 2 mol/L
      expect(sample.concn).toBeCloseTo(2.0, 5);
    });

    context('when product coefficient is zero', () => {
      it('amount is 100 because zero coefficient was set to one', () => {
        product.coefficient = 0;
        referenceSample.coefficient = 1;
        product.calculateMaxAmount(referenceSample);
        expect(product.maxAmount).toBeCloseTo(100, 5);
      });
    });

    context('when reference coefficient is four', () => {
      it('returns amount of 25', () => {
        product.coefficient = 1;
        referenceSample.coefficient = 4;
        product.calculateMaxAmount(referenceSample);

        expect(product.maxAmount).toBeCloseTo(25, 5);
      });
    });
  });

  describe('Sample.copyFromSampleAndCollectionId()', () => {
    it('should copy amount_value when sample_type is Mixture', () => {
      const sample = new Sample();
      sample.sample_type = 'Mixture';
      sample.amount_value = 50;
      sample.buildCopy = () => new Sample(); // Ensure buildCopy returns a Sample instance

      const collection_id = 123;
      const newSample = Sample.copyFromSampleAndCollectionId(sample, collection_id);

      expect(newSample.amount_value).toEqual(50);
    });

    it('should NOT copy amount_value when sample_type is not Mixture', () => {
      const sample = new Sample();
      sample.sample_type = 'Solid';
      sample.amount_value = 50;
      sample.buildCopy = () => new Sample(); // Ensure buildCopy returns a Sample instance

      const collection_id = 123;
      const newSample = Sample.copyFromSampleAndCollectionId(sample, collection_id);

      expect(newSample.amount_value).toBeUndefined();
    });
  });

  describe('Sample.isMixtureLiquid()', () => {
    it('returns false when not a mixture', () => {
      const s = new Sample();
      s.sample_type = 'Solid';
      expect(s.isMixtureLiquid()).toBe(false);
    });

    it('returns true when solvents are present', () => {
      const s = new Sample();
      s.sample_type = 'Mixture';
      s.solvent = [{ id: 1 }];
      expect(s.isMixtureLiquid()).toBe(true);
    });

    it('returns true when total volume is present', () => {
      const s = new Sample();
      s.sample_type = 'Mixture';
      s.amount_unit = 'l';
      s.amount_value = 1;
      expect(s.isMixtureLiquid()).toBe(true);
    });

    it('returns true when any component is liquid', () => {
      const s = new Sample();
      s.sample_type = 'Mixture';
      s.components = [{ material_group: 'solid' }, { material_group: 'liquid' }];
      expect(s.isMixtureLiquid()).toBe(true);
    });
  });

  describe('Sample.preferred_label', () => {
    it('uses external label when present', () => {
      const s = new Sample();
      s.external_label = 'EXT-123';
      s.molecule = { iupac_name: 'IUPAC' };
      expect(s.preferred_label).toBe('EXT-123');
    });

    it('falls back to molecule iupac_name when no external label', () => {
      const s = new Sample();
      s.molecule = { iupac_name: 'IUPAC' };
      expect(s.preferred_label).toBe('IUPAC');
    });
  });

  describe('Sample.calculateMixtureVolume()', () => {
    it('returns 0 for non-mixture or invalid input', () => {
      const s = new Sample();
      s.sample_type = 'Solid';
      expect(s.calculateMixtureVolume(100)).toBe(0);
    });

    it('uses density to compute volume when available', () => {
      const s = new Sample();
      s.sample_type = 'Mixture';
      s.density = 1.0; // g/ml
      const volume = s.calculateMixtureVolume(100); // g
      expect(volume).toBeCloseTo(0.1, 6); // 100 g / (1 g/ml) / 1000 = 0.1 L
    });

    it('uses molarity and molecular weight when density is not available', () => {
      const s = new Sample();
      s.sample_type = 'Mixture';
      s.density = 0; // not used
      s.molarity_value = 2; // mol/L
      const volume = s.calculateMixtureVolume(10, 0.5, 100); // (10*0.5)/(2*100) = 0.025 L
      expect(volume).toBeCloseTo(0.025, 6);
    });

    it('returns 0 when neither density nor valid molarity/mw are provided', () => {
      const s = new Sample();
      s.sample_type = 'Mixture';
      s.density = 0;
      s.molarity_value = 0;
      const volume = s.calculateMixtureVolume(10, 1.0, null);
      expect(volume).toBe(0);
    });
  });

  describe('Sample.calculateMixtureAmountMol()', () => {
    it('returns 0 when no reference component', () => {
      const s = new Sample();
      expect(s.calculateMixtureAmountMol()).toBe('n.d');
    });

    it('returns reference amount_mol when reference changed flag is set', () => {
      const s = new Sample();
      const refComp = new Component({});
      refComp.amount_mol = 3;
      refComp.reference = true;
      refComp.component_properties = {};
      s.initialComponents([refComp]);
      s.sample_details = { reference_component_changed: true };
      expect(s.calculateMixtureAmountMol()).toBe(3);
    });

    it('calculates amount_mol as total mass / relative MW when available', () => {
      const s = new Sample();
      const refComp = new Component({});
      refComp.reference = true;
      refComp.amount_mol = 1;
      refComp.component_properties = { relative_molecular_weight: 18 };
      // Provide convenience getter compatibility
      refComp.relative_molecular_weight = 18;
      s.initialComponents([refComp]);
      s.sample_type = 'Mixture';
      s.amount_unit = 'g';
      s.amount_value = 36;
      s.sample_details = { reference_component_changed: false };
      expect(s.calculateMixtureAmountMol()).toBeCloseTo(2, 6);
    });

    it('falls back to reference amount_mol or "n.d" when data missing', () => {
      const s1 = new Sample();
      const ref1 = new Component({});
      ref1.reference = true;
      ref1.amount_mol = 1.5;
      ref1.component_properties = { relative_molecular_weight: 0 };
      ref1.relative_molecular_weight = 0;
      s1.initialComponents([ref1]);
      expect(s1.calculateMixtureAmountMol()).toBe(1.5);

      const s2 = new Sample();
      const ref2 = new Component({});
      ref2.reference = true;
      ref2.component_properties = {};
      s2.initialComponents([ref2]);
      expect(s2.calculateMixtureAmountMol()).toBe('n.d');
    });
  });

  describe('Sample.calculateAmountBasedOnWeightPercentage()', () => {
    it('returns this when targetAmount is null or invalid', () => {
      const s = new Sample();
      s.weight_percentage = 0.3;

      expect(s.calculateAmountBasedOnWeightPercentage(null)).toBe(s);
      expect(s.calculateAmountBasedOnWeightPercentage({})).toBe(s);
      expect(s.calculateAmountBasedOnWeightPercentage({ value: 0 })).toBe(s);
      expect(s.calculateAmountBasedOnWeightPercentage({ value: -5, unit: 'g' })).toBe(s);
    });

    it('returns this when targetAmount has no unit', () => {
      const s = new Sample();
      s.weight_percentage = 0.3;
      const before = s.amount_value;

      const ret = s.calculateAmountBasedOnWeightPercentage({ value: 10 });

      expect(ret).toBe(s);
      expect(s.amount_value).toBe(before);
    });

    it('calculates amount based on weight percentage and sets equivalent to 0 for non-reference', () => {
      const s = new Sample();
      s.weight_percentage = 0.25; // 25%
      s.reference = false;
      let setAmountCalled = false;
      let setAmountArg = null;
      s.setAmount = (arg) => { setAmountCalled = true; setAmountArg = arg; };

      const ret = s.calculateAmountBasedOnWeightPercentage({ value: 20, unit: 'g' });

      expect(ret).toBe(s);
      expect(setAmountCalled).toBe(true);
      expect(setAmountArg).toEqual({ value: 5, unit: 'g' }); // 20 * 0.25 = 5
      expect(s.equivalent).toBe(0);
    });

    it('does not modify equivalent when sample is reference material', () => {
      const s = new Sample();
      s.weight_percentage = 0.4;
      s.reference = true;
      s.equivalent = 1;
      let setAmountCalled = false;
      let setAmountArg = null;
      s.setAmount = (arg) => { setAmountCalled = true; setAmountArg = arg; };

      s.calculateAmountBasedOnWeightPercentage({ value: 15, unit: 'mg' });

      expect(setAmountCalled).toBe(true);
      expect(setAmountArg).toEqual({ value: 6, unit: 'mg' }); // 15 * 0.4 = 6
      expect(s.equivalent).toBe(1); // Should remain unchanged
    });

    it('does nothing when weight_percentage is 0 or not set', () => {
      const s = new Sample();
      s.weight_percentage = 0;
      let setAmountCalled = false;
      s.setAmount = () => { setAmountCalled = true; };

      s.calculateAmountBasedOnWeightPercentage({ value: 10, unit: 'g' });

      expect(setAmountCalled).toBe(false);
    });
  });

  describe('Sample.updateYieldForWeightPercentageReference()', () => {
    it('returns this immediately when not weight_percentage_reference', () => {
      const s = new Sample();
      s.weight_percentage_reference = false;
      const originalEquivalent = s.equivalent;

      const ret = s.updateYieldForWeightPercentageReference();

      expect(ret).toBe(s);
      expect(s.equivalent).toBe(originalEquivalent);
    });

    it('sets equivalent to "n.d" when amountType is target', () => {
      const s = new Sample();
      s.weight_percentage_reference = true;
      s.amountType = 'target';

      const ret = s.updateYieldForWeightPercentageReference();

      expect(ret).toBe(s);
      expect(s.equivalent).toBe('n.d');
    });

    it('calculates equivalent when amountType is real and conversion is valid', () => {
      const s = new Sample();
      console.log("s before test:", s);
      s.weight_percentage_reference = true;
      s.amountType = 'real';
      s.target_amount_value = 10;
      // Mock amount_mol getter to return 1.5
      Object.defineProperty(s, 'amount_mol', {
        get: () => 1.5,
        configurable: true
      });
      s.convertGramToUnit = (value, unit) => {
        if (value === 10 && unit === 'mol') return 2;
        return null;
      };

      const ret = s.updateYieldForWeightPercentageReference();
      console.log("ret AFTER test:", ret);

      expect(ret).toBe(s);
      expect(s.equivalent).toEqual(0.75); // 1.5 / 2 = 0.75
    });

    it('caps equivalent at 1 when calculated yield exceeds 100%', () => {
      const s = new Sample();
      s.weight_percentage_reference = true;
      s.amountType = 'real';
      s.target_amount_value = 5;
      // Mock amount_mol getter to return 3
      Object.defineProperty(s, 'amount_mol', {
        get: () => 3,
        configurable: true
      });
      s.convertGramToUnit = () => 2; // Mock conversion to 2 mol

      const ret = s.updateYieldForWeightPercentageReference();

      expect(ret).toBe(s);
      expect(s.equivalent).toBe(1); // Should be capped at 1 (3/2 = 1.5 > 1)
    });

    it('sets equivalent to "n.d" when convertGramToUnit returns null', () => {
      const s = new Sample();
      s.weight_percentage_reference = true;
      s.amountType = 'real';
      s.target_amount_value = 10;
      s.convertGramToUnit = () => null;

      const ret = s.updateYieldForWeightPercentageReference();

      expect(ret).toBe(s);
      expect(s.equivalent).toBe('n.d');
    });

    it('sets equivalent to "n.d" when target_amount_value is 0 or negative', () => {
      const s = new Sample();
      s.weight_percentage_reference = true;
      s.amountType = 'real';
      s.target_amount_value = 0;
      s.convertGramToUnit = () => 2;

      const ret = s.updateYieldForWeightPercentageReference();

      expect(ret).toBe(s);
      expect(s.equivalent).toBe('n.d');
    });

    it('does nothing when amountType is neither target nor real', () => {
      const s = new Sample();
      s.weight_percentage_reference = true;
      s.amountType = 'unknown';
      const originalEquivalent = s.equivalent;

      const ret = s.updateYieldForWeightPercentageReference();

      expect(ret).toBe(s);
      expect(s.equivalent).toBe(originalEquivalent);
    });
  });

  describe('Sample.isPendingToSave (changed flag)', () => {
    const buildBaseline = () => {
      const s = Sample.buildEmpty(0);
      s.is_new = false;
      s.name = 'baseline';
      s.updateChecksum();
      return s;
    };

    it('is false for an unchanged persisted sample', () => {
      const s = buildBaseline();
      expect(s.isPendingToSave).toBe(false);
    });

    it('becomes true when sample.changed is set to true', () => {
      const s = buildBaseline();
      s.changed = true;
      expect(s.isPendingToSave).toBe(true);
    });

    it('is true when checksum-based isEdited triggers (name change)', () => {
      const s = buildBaseline();
      s.name = 'edited';
      expect(s.isPendingToSave).toBe(true);
    });

    it('resets changed to false when updateChecksum is called', () => {
      const s = buildBaseline();
      s.changed = true;
      expect(s.isPendingToSave).toBe(true);

      s.updateChecksum();

      expect(s.changed).toBe(false);
      expect(s.isPendingToSave).toBe(false);
    });
  });

  // Regression tests for Bug 8:
  // Dragged polymer molecule not treated as polymer until re-drawn.
  // Fix: Sample.buildNew() reads molecule.is_partial and sets contains_residues=true.
  describe('Sample.buildNew() — polymer propagation from Molecule source', () => {
    it('sets contains_residues when source molecule has is_partial=true', () => {
      const molecule = { is_partial: true, molfile: '', metrics: 'mMl' };
      const newSample = Sample.buildNew(molecule, 0);
      expect(newSample.contains_residues).toBe(true);
    });

    it('does not set contains_residues when source molecule has is_partial=false', () => {
      const molecule = { is_partial: false, molfile: '', metrics: 'mMl' };
      const newSample = Sample.buildNew(molecule, 0);
      expect(newSample.contains_residues).toBeFalsy();
    });

    it('does not set contains_residues when source molecule has is_partial undefined', () => {
      const molecule = { molfile: '', metrics: 'mMl' };
      const newSample = Sample.buildNew(molecule, 0);
      expect(newSample.contains_residues).toBeFalsy();
    });

    it('propagates contains_residues from a polymer Sample source', () => {
      const source = Sample.buildEmpty(0);
      source.contains_residues = true;
      const newSample = Sample.buildNew(source, 0);
      expect(newSample.contains_residues).toBe(true);
    });

    it('does not set contains_residues from a non-polymer Sample source', () => {
      const source = Sample.buildEmpty(0);
      source.contains_residues = false;
      const newSample = Sample.buildNew(source, 0);
      expect(newSample.contains_residues).toBeFalsy();
    });
  });

  describe('Sample.normalizeSmilesSet()', () => {
    it('returns fragments in sorted order', () => {
      expect(Sample.normalizeSmilesSet('CCO.C')).toBe('C.CCO');
    });

    it('is idempotent when already sorted', () => {
      expect(Sample.normalizeSmilesSet('C.CCO')).toBe('C.CCO');
    });

    it('returns empty string for null', () => {
      expect(Sample.normalizeSmilesSet(null)).toBe('');
    });

    it('returns empty string for empty string', () => {
      expect(Sample.normalizeSmilesSet('')).toBe('');
    });

    it('returns empty string for non-string input', () => {
      expect(Sample.normalizeSmilesSet(42)).toBe('');
    });

    it('handles a single fragment with no dot', () => {
      expect(Sample.normalizeSmilesSet('CCO')).toBe('CCO');
    });

    it('filters out empty fragments from leading/trailing dots', () => {
      expect(Sample.normalizeSmilesSet('.CCO.')).toBe('CCO');
    });
  });

  describe('Sample.sameSmilesSet()', () => {
    it('returns true for identical strings', () => {
      expect(Sample.sameSmilesSet('C.CCO', 'C.CCO')).toBe(true);
    });

    it('returns true when fragment order differs', () => {
      expect(Sample.sameSmilesSet('CCO.C', 'C.CCO')).toBe(true);
    });

    it('returns true for three fragments in any order', () => {
      expect(Sample.sameSmilesSet('A.B.C', 'C.A.B')).toBe(true);
    });

    it('returns false when fragment sets differ', () => {
      expect(Sample.sameSmilesSet('C.CCO', 'C.CC')).toBe(false);
    });

    it('returns false when one string has an extra fragment', () => {
      expect(Sample.sameSmilesSet('C.CCO', 'C.CCO.O')).toBe(false);
    });

    it('returns false when one input is null', () => {
      expect(Sample.sameSmilesSet(null, 'C.CCO')).toBe(false);
    });

    it('returns true when both inputs are null', () => {
      expect(Sample.sameSmilesSet(null, null)).toBe(true);
    });

    it('returns true when both inputs are empty string', () => {
      expect(Sample.sameSmilesSet('', '')).toBe(true);
    });
  });

  describe('Sample loading getter', () => {
    const buildPolymerSample = (loadingValue) => {
      const sample = new Sample();
      sample._contains_residues = true;
      sample.residues = [{ custom_info: { loading: loadingValue } }];
      return sample;
    };

    it('parses a numeric string to a float', () => {
      expect(buildPolymerSample('1.75').loading).toBe(1.75);
    });

    it('parses an integer string to a number', () => {
      expect(buildPolymerSample('3').loading).toBe(3);
    });

    it('returns an already-numeric value unchanged', () => {
      expect(buildPolymerSample(2.5).loading).toBe(2.5);
    });

    it('returns null as-is', () => {
      expect(buildPolymerSample(null).loading).toBeNull();
    });

    it('returns undefined as-is', () => {
      expect(buildPolymerSample(undefined).loading).toBeUndefined();
    });

    it('returns a non-numeric string unchanged', () => {
      expect(buildPolymerSample('n.d').loading).toBe('n.d');
    });

    it('returns false when contains_residues is false', () => {
      const sample = new Sample();
      sample._contains_residues = false;
      expect(sample.loading).toBe(false);
    });
  });

  describe('Sample external_loading getter', () => {
    const buildPolymerSample = (externalLoadingValue) => {
      const sample = new Sample();
      sample._contains_residues = true;
      sample.residues = [{ custom_info: { external_loading: externalLoadingValue } }];
      return sample;
    };

    it('parses a numeric string to a float', () => {
      expect(buildPolymerSample('0.5').external_loading).toBe(0.5);
    });

    it('parses an integer string to a number', () => {
      expect(buildPolymerSample('2').external_loading).toBe(2);
    });

    it('returns an already-numeric value unchanged', () => {
      expect(buildPolymerSample(1.75).external_loading).toBe(1.75);
    });

    it('returns null as-is', () => {
      expect(buildPolymerSample(null).external_loading).toBeNull();
    });

    it('returns undefined as-is', () => {
      expect(buildPolymerSample(undefined).external_loading).toBeUndefined();
    });

    it('returns 0.0 (the default) as a number, not a string', () => {
      expect(buildPolymerSample(0.0).external_loading).toBe(0);
      expect(typeof buildPolymerSample(0.0).external_loading).toBe('number');
    });

    it('returns a non-numeric string unchanged', () => {
      expect(buildPolymerSample('n.d').external_loading).toBe('n.d');
    });

    it('returns false when contains_residues is false', () => {
      const sample = new Sample();
      sample._contains_residues = false;
      expect(sample.external_loading).toBe(false);
    });
  });

  describe('Sample.setAmountFromConcentration()', () => {
    it('sets amount_value to volume * concentration in mol', async () => {
      const sample = await SampleFactory.build('reactionConcentrations.water_100g');

      const result = sample.setAmountFromConcentration(2, 0.5);

      expect(result).toBeCloseTo(1, 10);
      expect(sample.amount_value).toBeCloseTo(1, 10);
      expect(sample.amount_unit).toBe('mol');
    });

    it('returns null and leaves the sample unchanged when concentration is invalid', async () => {
      const sample = await SampleFactory.build('reactionConcentrations.water_100g');
      const originalValue = sample.amount_value;
      const originalUnit = sample.amount_unit;

      expect(sample.setAmountFromConcentration(0, 0.5)).toBe(null);
      expect(sample.setAmountFromConcentration(Number.NaN, 0.5)).toBe(null);

      expect(sample.amount_value).toBe(originalValue);
      expect(sample.amount_unit).toBe(originalUnit);
    });

    it('returns null and leaves the sample unchanged when volume is invalid', async () => {
      const sample = await SampleFactory.build('reactionConcentrations.water_100g');
      const originalValue = sample.amount_value;
      const originalUnit = sample.amount_unit;

      expect(sample.setAmountFromConcentration(2, 0)).toBe(null);
      expect(sample.setAmountFromConcentration(2, null)).toBe(null);

      expect(sample.amount_value).toBe(originalValue);
      expect(sample.amount_unit).toBe(originalUnit);
    });
  });

  describe('Sample.setAmountFromConcentrationAndPreserve()', () => {
    it('sets the amount from concentration and marks preserveConcentration', async () => {
      const sample = await SampleFactory.build('reactionConcentrations.water_100g');
      sample.preserveConcentration = false;

      sample.setAmountFromConcentrationAndPreserve(2, 0.5);

      expect(sample.amount_value).toBeCloseTo(1, 10);
      expect(sample.amount_unit).toBe('mol');
      expect(sample.preserveConcentration).toBe(true);
    });

    it('does not mark preserved when inputs are invalid', async () => {
      const sample = await SampleFactory.build('reactionConcentrations.water_100g');
      const originalValue = sample.amount_value;
      const originalUnit = sample.amount_unit;
      sample.preserveConcentration = false;

      sample.setAmountFromConcentrationAndPreserve(0, 0.5);
      sample.setAmountFromConcentrationAndPreserve(Number.NaN, 0.5);
      sample.setAmountFromConcentrationAndPreserve(2, 0);

      expect(sample.preserveConcentration).toBe(false);
      expect(sample.amount_value).toBe(originalValue);
      expect(sample.amount_unit).toBe(originalUnit);
    });
  });

  describe('Sample.mergeComponents() — same molecule', () => {
    function makeSample(comps) {
      const s = new Sample();
      s.sample_type = 'Mixture';
      s.components = comps;
      return s;
    }

    function makeComp(id, moleculeId, amounts = {}) {
      const comp = new Component({});
      comp.id = id;
      comp.molecule = { id: moleculeId };
      comp.amount_mol = amounts.mol ?? 0.01;
      comp.amount_g = amounts.g ?? 1.8;
      comp.amount_l = amounts.l ?? 0.001;
      comp.material_group = 'liquid';
      comp.position = 0;
      comp.reference = false;
      comp.purity = 1;
      return comp;
    }

    beforeEach(() => {
      sinon.restore();
    });

    afterEach(() => {
      sinon.restore();
    });

    it('collapses two same-molecule components into one', async () => {
      const comp1 = makeComp(1, 42);
      const comp2 = makeComp(2, 42);
      const sample = makeSample([comp1, comp2]);

      await sample.mergeComponents(comp1, 'liquid', comp2, 'liquid');

      expect(sample.components.length).toBe(1);
    });

    it('retains the target component (not the source)', async () => {
      const comp1 = makeComp(1, 42);
      const comp2 = makeComp(2, 42);
      const sample = makeSample([comp1, comp2]);

      await sample.mergeComponents(comp1, 'liquid', comp2, 'liquid');

      expect(sample.components[0]).toBe(comp2);
    });

    it('resets target amounts and concentration to 0', async () => {
      const comp1 = makeComp(1, 42, { mol: 0.01, g: 1.8, l: 0.001 });
      const comp2 = makeComp(2, 42, { mol: 0.05, g: 9.0, l: 0.005 });
      comp2.molarity_value = 0.5;
      comp2.concn = 0.5;
      const sample = makeSample([comp1, comp2]);

      await sample.mergeComponents(comp1, 'liquid', comp2, 'liquid');

      expect(sample.components[0].amount_mol).toBe(0);
      expect(sample.components[0].amount_g).toBe(0);
      expect(sample.components[0].amount_l).toBe(0);
      expect(sample.components[0].molarity_value).toBe(0);
      expect(sample.components[0].concn).toBe(0);
    });

    it('recalculates mass and equivalents after resetting amounts', async () => {
      const calcMassSpy = sinon.spy();
      const calcEquivSpy = sinon.spy();

      const comp1 = makeComp(1, 42, { mol: 0.01, g: 1.8, l: 0.001 });
      const comp2 = makeComp(2, 42, { mol: 0.05, g: 9.0, l: 0.005 });
      const sample = makeSample([comp1, comp2]);
      sample.calculateTotalMixtureMass = calcMassSpy;
      sample.updateMixtureComponentEquivalent = calcEquivSpy;

      await sample.mergeComponents(comp1, 'liquid', comp2, 'liquid');

      // Called once by deleteMixtureComponent and once after resetAmounts
      expect(calcMassSpy.callCount).toBe(2);
      expect(calcEquivSpy.callCount).toBe(2);
    });

    it('does not fetch a new molecule when molecules are the same', async () => {
      const fetchStub = sinon.stub(MoleculesFetcher, 'fetchBySmi');
      const comp1 = makeComp(1, 42);
      const comp2 = makeComp(2, 42);
      const sample = makeSample([comp1, comp2]);

      await sample.mergeComponents(comp1, 'liquid', comp2, 'liquid');

      expect(fetchStub.called).toBe(false);
    });
  });

  describe('reaction-linked mixture reference protection', () => {
    const build = () => {
      const sample = new Sample({
        id: 812, sample_type: 'Mixture', amount_value: 3, amount_unit: 'g',
        tag: { taggable_data: { resources: [{ resource_context_type: 'Reaction' }] } },
      });
      sample.initialComponents(['CCO', 'CCC'].map((smiles, index) => new Component({
        id: index + 1, position: index, reference: index === 0, amount_mol: 0.01,
        amount_g: 1.5, relative_molecular_weight: 300, material_group: 'solid', purity: 1,
        molecule: { id: index + 20, cano_smiles: smiles, molecular_weight: 150 },
      })));
      return sample;
    };

    ['delete', 'merge source', 'merge target', 'merge same molecule', 'merge different molecule', 'switch',
      'remove fragment', 'replace fragment', 'replace several fragments'].forEach((operation) => {
      it(`rejects ${operation} without changing the linked reference or quantities`, async () => {
        const sample = build();
        const before = sample.serializeMaterial();
        const fetch = sinon.stub(MoleculesFetcher, 'fetchBySmi');
        try {
          const [reference, other] = sample.components;
          if (operation === 'delete') sample.deleteMixtureComponent(reference);
          else if (operation === 'merge source') await sample.mergeComponents(reference, 'solid', other, 'solid');
          else if (operation === 'merge target') await sample.mergeComponents(other, 'solid', reference, 'solid');
          else if (operation === 'merge same molecule') sample.mergeSameMoleculeComponents(other, reference);
          else if (operation === 'merge different molecule') {
            await sample.mergeDifferentMoleculeComponents(other, reference, 'solid');
          }
          else if (operation === 'switch') expect(sample.setReferenceComponent(1)).toBe(false);
          else {
            const fragments = {
              'remove fragment': ['CCC'], 'replace fragment': ['CCCC', 'CCC'],
              'replace several fragments': ['CCCC', 'CCCCC'],
            }[operation];
            expect(await sample.splitSmilesToMolecule(fragments, 'ketcher')).toBe(false);
          }
          expect(sample.serializeMaterial()).toEqual(before);
          sinon.assert.notCalled(fetch);
        } finally {
          fetch.restore();
        }
      });
    });

    it('keeps the reference protected if it changes while a merge fetch is pending', async () => {
      const sample = build();
      const other = sample.components[1];
      const third = new Component({
        ...other, id: 3, position: 2, molecule: { id: 22, cano_smiles: 'CCCC', molecular_weight: 150 },
      });
      sample.components.push(third);
      let resolveFetch;
      const fetch = sinon.stub(MoleculesFetcher, 'fetchBySmi').returns(new Promise((resolve) => {
        resolveFetch = resolve;
      }));
      try {
        const pendingMerge = sample.mergeComponents(other, 'solid', third, 'solid');
        sample.setReferenceComponent(1, { fromReactionScheme: true, preserveRatios: true });
        const before = sample.serializeMaterial();
        resolveFetch({ id: 99, cano_smiles: 'CCC.CCCC', molecular_weight: 300 });
        await pendingMerge;
        expect(sample.serializeMaterial()).toEqual(before);
        expect(sample.reference_component).toBe(other);
      } finally {
        fetch.restore();
      }
    });

    it('allows the reaction scheme to switch the reference while retaining physical mass', () => {
      const sample = build();
      expect(sample.setReferenceComponent(1, { fromReactionScheme: true, preserveRatios: true })).toBe(true);
      expect(sample.reference_component.id).toBe(2);
      expect(sample.amount_g).toBe(3);
    });

    it('still allows editing and deleting a non-reference fragment in a linked mixture', async () => {
      const sample = build();
      const reference = sample.reference_component;
      const fetch = sinon.stub(MoleculesFetcher, 'fetchBySmi').resolves({
        id: 100, cano_smiles: 'CCCC', molecular_weight: 150,
      });
      try {
        await sample.splitSmilesToMolecule(['CCO', 'CCCC'], 'ketcher');
        expect(sample.components[1].molecule.id).toBe(100);
        expect(sample.reference_component).toBe(reference);
        expect(sample.deleteMixtureComponent(sample.components[1])).toBe(true);
        expect(sample.components).toEqual([reference]);
      } finally {
        fetch.restore();
      }
    });
  });

  describe('Sample.splitSmilesToMolecule() — structure editor reconciliation', () => {
    function makeComponent(id, moleculeId, canoSmiles) {
      const comp = new Component({});
      comp.id = id;
      comp.molecule = { id: moleculeId, cano_smiles: canoSmiles };
      comp.material_group = 'liquid';
      comp.purity = 1;
      return comp;
    }

    function makeMixture(comps) {
      const s = new Sample();
      s.sample_type = 'Mixture';
      s.components = comps;
      return s;
    }

    // Restore in beforeEach too: an earlier failing test can leak a
    // fetchBySmi stub, which would make stubbing here throw.
    beforeEach(() => {
      sinon.restore();
    });

    afterEach(() => {
      sinon.restore();
    });

    it('does not re-add components whose structure is unchanged', async () => {
      const fetchStub = sinon.stub(MoleculesFetcher, 'fetchBySmi');
      const compA = makeComponent(1, 42, 'CCO');
      const compB = makeComponent(2, 43, 'c1ccccc1');
      const sample = makeMixture([compA, compB]);

      await sample.splitSmilesToMolecule(['CCO', 'c1ccccc1'], 'ketcher');

      expect(fetchStub.called).toBe(false);
      expect(sample.components.length).toBe(2);
    });

    it('updates the existing component in place when its structure was edited', async () => {
      const editedMolecule = { id: 99, cano_smiles: 'CCC', molfile: 'edited molfile' };
      const fetchStub = sinon.stub(MoleculesFetcher, 'fetchBySmi').resolves(editedMolecule);
      const compA = makeComponent(1, 42, 'CCO');
      const compB = makeComponent(2, 43, 'c1ccccc1');
      const sample = makeMixture([compA, compB]);

      // 'CCO' was edited to 'CCC' in the structure editor
      await sample.splitSmilesToMolecule(['CCC', 'c1ccccc1'], 'ketcher');

      expect(fetchStub.calledOnce).toBe(true);
      expect(fetchStub.firstCall.args[0]).toBe('CCC');
      // No additional component; the stale one was updated in place
      expect(sample.components.length).toBe(2);
      expect(sample.components[0]).toBe(compA);
      expect(compA.molecule.id).toBe(99);
      expect(compA.molecule_cano_smiles).toBe('CCC');
      expect(compA.molfile).toBe('edited molfile');
    });

    it('adds a new component when a new structure was drawn', async () => {
      const newMolecule = { id: 77, cano_smiles: 'CCC', molfile: 'new molfile' };
      sinon.stub(MoleculesFetcher, 'fetchBySmi').resolves(newMolecule);
      const compA = makeComponent(1, 42, 'CCO');
      const compB = makeComponent(2, 43, 'c1ccccc1');
      const sample = makeMixture([compA, compB]);

      // a third structure was added in the structure editor
      await sample.splitSmilesToMolecule(['CCO', 'c1ccccc1', 'CCC'], 'ketcher');

      expect(sample.components.length).toBe(3);
      expect(sample.components[2].molecule.id).toBe(77);
    });

    it('does not mis-attribute molecules when several fragments are edited at once', async () => {
      // Both components edited, and the editor emits the new fragments in the
      // reverse of the component order. Positional pairing would swap the
      // molecules onto the wrong rows; the guardrail instead adds the edited
      // fragments as fresh components without corrupting either original row.
      const molX2 = { id: 201, cano_smiles: 'X2', molfile: 'x2' };
      const molY2 = { id: 202, cano_smiles: 'Y2', molfile: 'y2' };
      const fetchStub = sinon.stub(MoleculesFetcher, 'fetchBySmi');
      fetchStub.withArgs('Y2').resolves(molY2);
      fetchStub.withArgs('X2').resolves(molX2);
      const compX = makeComponent(1, 42, 'X');
      const compY = makeComponent(2, 43, 'Y');
      const sample = makeMixture([compX, compY]);

      await sample.splitSmilesToMolecule(['Y2', 'X2'], 'ketcher');

      const moleculeIds = sample.components.map((c) => c.molecule.id);
      expect(sample.components.length).toBe(2);
      expect(moleculeIds).toContain(201);
      expect(moleculeIds).toContain(202);
      // The original rows were dropped, not silently re-pointed to a wrong molecule.
      expect(sample.components).not.toContain(compX);
      expect(sample.components).not.toContain(compY);
    });

    it('keeps both same-molecule components when the deduplicated editor structure is saved', async () => {
      // Two components sharing one molecule render as a SINGLE structure in
      // the editor (updateMixtureMolecule dedupes fragments), so a save emits
      // one fragment. Set-based matching must treat both components as
      // covered — count-based matching would delete one of them on every save.
      const fetchStub = sinon.stub(MoleculesFetcher, 'fetchBySmi');
      const compA = makeComponent(1, 43, 'c1ccccc1');
      const compB = makeComponent(2, 43, 'c1ccccc1');
      const sample = makeMixture([compA, compB]);

      await sample.splitSmilesToMolecule(['c1ccccc1'], 'ketcher');

      expect(fetchStub.called).toBe(false);
      expect(sample.components.length).toBe(2);
    });

    it('ignores a duplicate ring drawn in the editor (canvas is deduplicated by design)', async () => {
      // Drawing a second copy of an existing structure does not create a
      // second component — duplicates are added via drag & drop, and the
      // canvas would collapse back to one structure anyway.
      const fetchStub = sinon.stub(MoleculesFetcher, 'fetchBySmi');
      const compA = makeComponent(1, 43, 'c1ccccc1');
      const sample = makeMixture([compA]);

      await sample.splitSmilesToMolecule(['c1ccccc1', 'c1ccccc1'], 'ketcher');

      expect(fetchStub.called).toBe(false);
      expect(sample.components.length).toBe(1);
      expect(sample.components[0]).toBe(compA);
    });

    it('does not corrupt existing components when a middle fetch fails during a multi-edit', async () => {
      // C1=A, C2=B, C3=C all edited to X, Y, Z; the fetch for Y fails. In the
      // ambiguous multi-edit path the resolved fragments are added as new
      // components and — because not every fragment resolved — the originals are
      // left untouched rather than corrupted or partially deleted.
      const molX = { id: 201, cano_smiles: 'X', molfile: 'x' };
      const molZ = { id: 203, cano_smiles: 'Z', molfile: 'z' };
      const fetchStub = sinon.stub(MoleculesFetcher, 'fetchBySmi');
      fetchStub.withArgs('X').resolves(molX);
      fetchStub.withArgs('Y').resolves(null); // resolution failure
      fetchStub.withArgs('Z').resolves(molZ);
      const compA = makeComponent(1, 41, 'A');
      const compB = makeComponent(2, 42, 'B');
      const compC = makeComponent(3, 43, 'C');
      const sample = makeMixture([compA, compB, compC]);

      await sample.splitSmilesToMolecule(['X', 'Y', 'Z'], 'ketcher');

      // No existing component was mutated to the wrong molecule.
      expect(compA.molecule.id).toBe(41);
      expect(compB.molecule.id).toBe(42);
      expect(compC.molecule.id).toBe(43);
      // The resolved fragments were added as new components.
      const moleculeIds = sample.components.map((c) => c.molecule.id);
      expect(moleculeIds).toContain(201);
      expect(moleculeIds).toContain(203);
    });
  });

  describe('Sample.serializeMaterial() — components tri-state', () => {
    function makeMixture() {
      const s = new Sample();
      s.sample_type = 'Mixture';
      return s;
    }

    it('serializes never-loaded components as null (server keeps/copies persisted ones)', () => {
      const sample = makeMixture();

      expect(sample.serializeMaterial().components).toBe(null);
    });

    it('settles the serialized reference flag even when components are not loaded', () => {
      const sample = makeMixture();
      sample.sample_details = { reference_component_changed: true, previous_amount_g: 5 };

      const serialized = sample.serializeMaterial();

      expect(serialized.components).toBe(null);
      expect(serialized.sample_details).toEqual({ reference_component_changed: false, previous_amount_g: 5 });
      expect(sample.sample_details.reference_component_changed).toBe(true);
    });

    it('serializes an explicitly emptied component list as [] (delete-all instruction)', () => {
      const sample = makeMixture();
      sample.components = [];

      expect(sample.serializeMaterial().components).toEqual([]);
    });

    it('serializes hydrated components via serializeComponent', () => {
      const sample = makeMixture();
      const comp = new Component({});
      comp.id = 1;
      comp.molecule = { id: 42, cano_smiles: 'CCO' };
      sample.components = [comp];

      const serialized = sample.serializeMaterial().components;
      expect(serialized.length).toBe(1);
      expect(serialized[0].id).toBe(1);
      expect(serialized[0].component_properties.molecule_id).toBe(42);
    });

    it('passes raw API component objects through unchanged instead of crashing', () => {
      const sample = makeMixture();
      const raw = {
        id: 7,
        name: 'Comp A',
        position: 0,
        component_properties: { molecule_id: 42, amount_mol: 0.1 },
      };
      sample.components = [raw];

      const serialized = sample.serializeMaterial().components;
      expect(serialized.length).toBe(1);
      expect(serialized[0]).toEqual(raw);
    });
  });
});
