import ReactionFactory from 'factories/ReactionFactory';
import expect from 'expect';
import SampleFactory from 'factories/SampleFactory';
import Reaction, { convertTonPerTime } from 'src/models/Reaction';
import REACTION_CONCENTRATION_MODES, { isReactionConcentrationMode }
  from 'src/models/ReactionConcentrationModes';
import SequenceBasedMacromoleculeSample from 'src/models/SequenceBasedMacromoleculeSample';

function randFloat(min, max, precision) {
  return Number.parseFloat((Math.random() * (max - min) + min).toFixed(precision));
}

function randFromArray(array) {
  return array[Math.floor(Math.random() * array.length)];
}

function randMaterialGroup() {
  return randFromArray(Reaction.materialGroups);
}

describe('Reaction', () => {
  let reaction;
  let material, materials;
  beforeEach(async() => {
    reaction = await ReactionFactory.build('ReactionFactory.water+water=>water+water');
    material = await SampleFactory.build('reactionConcentrations.water_100g');
    materials = await SampleFactory.buildMany('Ethanol_5ml', 5);
  });
  describe('.calculateVolumeRatio', () => {
    it('returns nd if denominator is 0', () => {
      const result = reaction.calculateVolumeRatio(1, 0);
      expect(result).toBe('n.d.');
    });
    it('returns 0.0% if numerator is 0', () => {
      const result = reaction.calculateVolumeRatio(0, 1);
      expect(result).toBe('0.0%');
    });
    it('calculates the ratio correctly', () => {
      const result = reaction.calculateVolumeRatio(1, 2);
      expect(result).toBe('50.0%');
    });
  });

  describe('.findMaterialById', () => {
    it('returns the correct material', () => {
      const materialGroup = randMaterialGroup();
      reaction[materialGroup] = [...materials, material];
      const result = reaction.findMaterialById(material.id);
      expect(result).toEqual({ type: materialGroup, material });
    });
  });

  describe('.totalVolumeForMaterialGroup', () => {
    it('calculates the total volume for a material group correctly', () => {
      const materialGroup = randMaterialGroup();
      const amount1 = randFloat(1, 100, 5);
      const amount2 = randFloat(1, 100, 5);
      materials[1].real_amount_value = amount1;
      materials[2].real_amount_value = amount2;
      reaction[materialGroup] = [materials[1], materials[2]];
      const result = reaction.totalVolumeForMaterialGroup(materialGroup);
      expect(result).toBe(amount1 + amount2);
    });
  });

  describe('.volumeRatioByMaterialId', () => {
    it('calculate purification solvent and solvent ratios correctly', () => {
      materials[2].real_amount_value = 10;
      materials[4].real_amount_value = 995;
      reaction.solvents = [materials[3], materials[4]];
      reaction.purification_solvents = [materials[0], materials[1], materials[2]];

      expect(reaction.volumeRatioByMaterialId(materials[1].id)).toBe('25.0%');
      expect(reaction.volumeRatioByMaterialId(materials[3].id)).toBe('0.5%');
    });

    it('should return "n.d." if the material cannot be found', () => {
      const result = reaction.volumeRatioByMaterialId(0);
      expect(result).toBe('n.d.');
    });
  });

  describe('Reaction.updateMaxAmountOfProducts()', () => {
    context('when no referenceStartingMaterial is available', () => {
      it('no change of product maxAmounts', () => {
        reaction.starting_materials[0].reference = false;
        reaction.starting_materials[1].reference = false;

        reaction.updateMaxAmountOfProducts();

        expect(reaction.products[0].maxAmount).toBe(undefined);
        expect(reaction.products[1].maxAmount).toBe(undefined);
      });
    });

    context('when first starting material is reference', () => {
      it('correct max amounts calculated (40,80)', () => {
        reaction.starting_materials[0].reference = true;
        reaction.starting_materials[1].reference = false;

        reaction.updateMaxAmountOfProducts();

        expect(reaction.products[0].maxAmount).toBeCloseTo(40, 5);
        expect(reaction.products[1].maxAmount).toBeCloseTo(80, 5);
      });
    });
    context('when second starting material is reference', () => {
      it('correct max amounts calculated (200,400)', () => {
        reaction.starting_materials[0].reference = false;
        reaction.starting_materials[1].reference = true;

        reaction.updateMaxAmountOfProducts();

        expect(reaction.products[0].maxAmount).toBeCloseTo(200, 5);
        expect(reaction.products[1].maxAmount).toBeCloseTo(400, 5);
      });
    });
    
    context('when no product present', () => {
      it('no changes happened', () => {
        reaction.starting_materials[0].reference = true;
        reaction.starting_materials[1].reference = false;
        const { products } = reaction;
        reaction.products = [];
        reaction.updateMaxAmountOfProducts();

        reaction.products = products;
      });
    });
  });
  describe('Reaction.buildCopy()', () => {
    it('should copy starting materials with _real_amount_value set to null', () => {
      const copy = reaction.buildCopy({ collection_id: 'newCollectionId' });
      expect(copy.starting_materials[0]._real_amount_value).toBe(null);
      expect(copy.starting_materials[1]._real_amount_value).toBe(null);
    });

    it('should handle empty starting_materials', () => {
      reaction.starting_materials = [];
      const copy = reaction.buildCopy({ collection_id: 'newCollectionId' });
      expect(copy.starting_materials).toEqual([]);
    });

    it('clears product amounts when keepAmounts=false (default)', () => {
      reaction.products[0]._real_amount_value = 1.5;
      reaction.products[0]._target_amount_value = 2.0;
      reaction.products[0].equivalent = 0.8;
      const copy = reaction.buildCopy({ collection_id: 'col1' });
      expect(copy.products[0]._real_amount_value).toBe(null);
      expect(copy.products[0]._target_amount_value).toBe(null);
      expect(copy.products[0].equivalent).toBe(null);
    });

    it('re-keys the variations to the copied materials, by position, also for the same molecule', () => {
      // Two starting materials of the same molecule whose id order differs from their position order.
      reaction.starting_materials[0].id = 100;
      reaction.starting_materials[1].id = 50;
      reaction.variations = [{
        id: 1,
        uuid: 'row-1',
        startingMaterials: { 100: { mass: 1 }, 50: { mass: 2 } },
        reactants: {},
        products: {},
        solvents: { 'sbmm:7': { mass: 3 } },
      }];

      const copy = reaction.buildCopy({ collection_id: 'col1' });
      const [first, second] = copy.starting_materials;

      expect(copy.variations[0].startingMaterials).toEqual({ [first.id]: { mass: 1 }, [second.id]: { mass: 2 } });
      expect(copy.variations[0].solvents).toEqual({ 'sbmm:7': { mass: 3 } });
      expect(reaction.variations[0].startingMaterials).toEqual({ 100: { mass: 1 }, 50: { mass: 2 } });
    });

    it('re-keys SBMM reactant variations to the copy\'s own split', () => {
      reaction.reactant_sbmm_samples = [new SequenceBasedMacromoleculeSample({
        id: 106, is_new: false, parent_id: 900, short_label: 'SBMM-1', sequence_based_macromolecule: {},
      })];
      reaction.variations = [{
        id: 1, uuid: 'row-1', startingMaterials: {}, reactants: { 'sbmm:106': { mass: 4 } }, products: {}, solvents: {},
      }];

      const copy = reaction.buildCopy({ collection_id: 'col1' });
      const [copiedSbmm] = copy.reactant_sbmm_samples;

      expect(copiedSbmm.id).not.toBe(106);
      expect(copy.variations[0].reactants).toEqual({ [`sbmm:${copiedSbmm.id}`]: { mass: 4 } });
      expect(reaction.variations[0].reactants).toEqual({ 'sbmm:106': { mass: 4 } });
    });

    it('preserves product amounts when keepAmounts=true', () => {
      reaction.products[0]._real_amount_value = 1.5;
      reaction.products[0]._target_amount_value = 2.0;
      reaction.products[0].equivalent = 0.8;
      const copy = reaction.buildCopy({ collection_id: 'col1' }, true);
      expect(copy.products[0]._real_amount_value).toBe(1.5);
      expect(copy.products[0]._target_amount_value).toBe(2.0);
      expect(copy.products[0].equivalent).toBe(0.8);
    });

    it('copies every material group into new samples', () => {
      const persisted = (sample, id) => Object.assign(sample, { id, is_new: false });
      reaction.starting_materials.forEach((sample, i) => persisted(sample, 110 + i));
      reaction.products.forEach((sample, i) => persisted(sample, 120 + i));
      reaction.reactants = [persisted(materials[0], 102)];
      reaction.solvents = [persisted(materials[1], 103)];
      reaction.purification_solvents = [persisted(materials[2], 104)];
      reaction.reactant_sbmm_samples = [new SequenceBasedMacromoleculeSample({
        id: 106, is_new: false, parent_id: 900, short_label: 'SBMM-1', sequence_based_macromolecule: {},
      })];
      const originals = [
        ...reaction.starting_materials, ...reaction.reactants, ...reaction.solvents,
        ...reaction.purification_solvents, ...reaction.products, ...reaction.reactant_sbmm_samples,
      ];
      const copy = reaction.buildCopy({ collection_id: 'col1' });
      const { materials: serialized } = copy.serialize();
      Object.entries(serialized).forEach(([group, list]) => {
        list.forEach((m) => {
          expect({ group, is_new: m.is_new }).toEqual({ group, is_new: true });
          expect(originals.map((o) => o.id)).not.toContain(m.id);
        });
      });
      expect(copy.purification_solvents.length).toBe(1);
      expect(copy.purification_solvents[0]).not.toBe(reaction.purification_solvents[0]);
      expect(serialized.reactant_sbmm_samples.length).toBe(1);
      expect(serialized.reactant_sbmm_samples[0].parent_id).toBe(900);
      // the backend takes the macromolecule and split metadata from the source split, not the stock
      expect(serialized.reactant_sbmm_samples[0].copied_from_id).toBe(106);
    });

    it('clears purification solvent real amounts when keepAmounts=false (default)', () => {
      materials[0]._real_amount_value = 4.2;
      reaction.purification_solvents = [materials[0]];
      const copy = reaction.buildCopy({ collection_id: 'col1' });
      expect(copy.purification_solvents[0]._real_amount_value).toBe(null);
    });

    describe('with variations', () => {
      const original = () => ({
        id: 'row',
        idx: 3,
        group: [2, 1],
        analyses: [11],
        notes: 'first run',
        data: { id: 'row-reaction', _starting_materials: [null, { _equivalent: 0.3 }] },
        legacy_data: { startingMaterials: {} },
      });

      it('copies their values, number, group and note', () => {
        reaction.variations = [original()];
        const [copied] = reaction.buildCopy({ collection_id: 'col1' }).variations;

        expect(copied).toMatchObject({ idx: 3, group: [2, 1], notes: 'first run' });
        expect(copied.data._starting_materials).toEqual([null, { _equivalent: 0.3 }]);
      });

      it('gives them identities of their own', () => {
        reaction.variations = [original()];
        const [copied] = reaction.buildCopy({ collection_id: 'col1' }).variations;

        expect(copied.id).not.toBe('row');
        expect(copied.data.id).not.toBe('row-reaction');
      });

      it('leaves the links to the original analyses and the legacy body behind', () => {
        reaction.variations = [original()];
        const [copied] = reaction.buildCopy({ collection_id: 'col1' }).variations;

        expect(copied.analyses).toEqual([]);
        expect(copied).not.toHaveProperty('legacy_data');
      });

      it('does not share them with the original', () => {
        reaction.variations = [original()];
        const copy = reaction.buildCopy({ collection_id: 'col1' });

        copy.variations[0].data._starting_materials[1]._equivalent = 0.9;
        copy.variations.push({ id: 'new' });

        expect(reaction.variations).toHaveLength(1);
        expect(reaction.variations[0].data._starting_materials[1]._equivalent).toBe(0.3);
      });
    });
  });

  describe('Reaction.CONCENTRATION_MODES', () => {
    it('exposes the shared frozen concentration modes object', () => {
      expect(Reaction.CONCENTRATION_MODES).toBe(REACTION_CONCENTRATION_MODES);
      expect(Object.isFrozen(Reaction.CONCENTRATION_MODES)).toBe(true);
      expect(isReactionConcentrationMode(REACTION_CONCENTRATION_MODES.COMBINED)).toBe(true);
      expect(isReactionConcentrationMode('invalid')).toBe(false);
    });
  });

  describe('convertTonPerTime', () => {
    it('converts a turnover frequency as the rate it is', () => {
      expect(convertTonPerTime(2, 'TON/m', 'TON/h')).toBe(120);
      expect(convertTonPerTime(120, 'TON/h', 'TON/m')).toBe(2);
      expect(convertTonPerTime(1, 'TON/s', 'TON/h')).toBe(3600);
      expect(convertTonPerTime(5, 'TON/h', 'TON/h')).toBe(5);
    });

    it('leaves a value in an unknown unit as it is', () => {
      expect(convertTonPerTime(5, 'TON/d', 'TON/h')).toBe(5);
    });
  });

  describe('Reaction.buildEmpty()', () => {
    it('should initialize volume as null', () => {
      const emptyReaction = Reaction.buildEmpty(1);
      expect(emptyReaction.volume).toBe(null);
    });

    it('should initialize concentration_mode as solvents_only', () => {
      const emptyReaction = Reaction.buildEmpty(1);
      expect(emptyReaction.concentration_mode).toBe(Reaction.CONCENTRATION_MODES.SOLVENTS_ONLY);
    });

    it('should initialize lock_reaction_volume as false', () => {
      const emptyReaction = Reaction.buildEmpty(1);
      expect(emptyReaction.lock_reaction_volume).toBe(false);
    });
  });

  describe('Reaction.serialize()', () => {
    it('should include volume in serialized output', () => {
      reaction.volume = 0.5;
      const serialized = reaction.serialize();
      expect(serialized.volume).toBe(0.5);
    });

    it('should include concentration_mode in serialized output', () => {
      reaction.concentration_mode = Reaction.CONCENTRATION_MODES.COMBINED;
      const serialized = reaction.serialize();
      expect(serialized.concentration_mode).toBe(Reaction.CONCENTRATION_MODES.COMBINED);
    });

    it('should not include use_reaction_volume in serialized output', () => {
      reaction.concentration_mode = Reaction.CONCENTRATION_MODES.REACTION_VOLUME;
      const serialized = reaction.serialize();
      expect(Object.prototype.hasOwnProperty.call(serialized, 'use_reaction_volume')).toBe(false);
    });

    it('should include lock_reaction_volume in serialized output', () => {
      reaction.lock_reaction_volume = true;
      const serialized = reaction.serialize();
      expect(serialized.lock_reaction_volume).toBe(true);
    });
  });

  describe('Reaction environment normalization', () => {
    it('tolerates malformed imported condition shapes without spreading them into fields', () => {
      [null, 'hot', 22, [], { value: { nested: '22' }, unit: ['°C'] }].forEach((temperature) => {
        const r = new Reaction({ id: 1, environment: { temperature, humidity: null } });

        expect(r.environment.temperature).toEqual({ value: '', unit: '°C' });
        expect(r.environment.humidity).toEqual({ value: '', unit: '%' });
        expect(r.isEdited).toBe(false);
      });
    });

    it('keeps numeric legacy readings as strings and normalizes pressure unit labels', () => {
      const r = new Reaction({
        id: 1,
        environment: { air_pressure: { value: 1013.25, unit: 'hPa', extra: 'ignored' }, extra: 'ignored' },
      });

      expect(r.environment.air_pressure).toEqual({ value: '1013.25', unit: 'hpa' });
      expect(Object.keys(r.environment)).toEqual(['temperature', 'humidity', 'air_pressure']);
      expect(r.isEdited).toBe(false);
    });

    [
      ['temperature', '°C', '°C'],
      ['temperature', ' °F ', '°F'],
      ['temperature', 'K', 'K'],
      ['humidity', ' % ', '%'],
      ['air_pressure', 'hPa', 'hpa'],
      ['air_pressure', ' Pa ', 'pa'],
      ['air_pressure', 'kPa', 'kpa'],
      ['air_pressure', 'MPa', 'mpa'],
      ['air_pressure', 'Torr', 'torr'],
      ['air_pressure', '', 'mbar'],
      ['air_pressure', null, 'mbar'],
      ['air_pressure', ['hpa'], 'mbar'],
    ].forEach(([field, unit, expectedUnit]) => {
      it(`normalizes stored ${field} unit ${JSON.stringify(unit)} to ${expectedUnit} before saving`, () => {
        const loaded = new Reaction({
          ...reaction,
          environment: { [field]: { value: '21,5', unit } },
        });

        expect(loaded.environment[field]).toEqual({ value: '21,5', unit: expectedUnit });
        expect(loaded.isEdited).toBe(false);
        expect(loaded.serialize().environment[field]).toEqual({ value: '21,5', unit: expectedUnit });
        expect(loaded.isEdited).toBe(false);
      });
    });

    [
      ['temperature', 'C'],
      ['temperature', 'F'],
      ['temperature', 'degF'],
      ['temperature', '°c'],
      ['temperature', ' °f '],
      ['temperature', 'k'],
      ['humidity', 'percent'],
      ['air_pressure', 'psi'],
      ['air_pressure', 'mPa'],
      ['air_pressure', 'KPa'],
      ['air_pressure', ' psi '],
      ['air_pressure', 'unknown'],
    ].forEach(([field, unit]) => {
      it(`preserves unsupported ${field} unit ${JSON.stringify(unit)} when renaming and copying a reaction`, () => {
        const reading = { value: '14.7', unit };
        const loaded = new Reaction({ ...reaction, environment: { [field]: reading } });

        expect(loaded.environment[field]).toEqual(reading);
        expect(loaded.isEdited).toBe(false);
        loaded.name = 'Renamed reaction';
        expect(loaded.isEdited).toBe(true);
        const serialized = loaded.serialize();
        expect(serialized.environment[field]).toEqual(reading);
        expect(new Reaction(serialized).environment[field]).toEqual(reading);
        const copy = Reaction.copyFromReactionAndCollectionId(loaded, 1);
        expect(copy.environment[field]).toEqual(reading);
      });
    });

    it('keeps a loaded reaction unedited when reading jsonb-ordered environmental conditions', () => {
      const r = new Reaction({
        id: 1,
        environment: {
          humidity: { unit: '%', value: '45' },
          temperature: { unit: '°C', value: '22' },
          air_pressure: { unit: 'mbar', value: '1013' },
        },
      });
      const checksum = r.checksum();
      const env = r.environment;

      expect(r.environment).toBe(env);
      expect(r.checksum()).toBe(checksum);
      expect(r.isEdited).toBe(false);

      env.temperature.value = '23';
      expect(r.isEdited).toBe(true);
    });

    it('gives new reactions independent environmental conditions', () => {
      const first = Reaction.buildEmpty(1);
      const second = Reaction.buildEmpty(1);
      first.environment.temperature.value = '25';

      expect(second.environment.temperature.value).toBe('');
    });

    it('keeps cloned environmental conditions independent of the saved reaction', () => {
      const source = new Reaction({ id: 1, environment: { temperature: { value: '22' } } });
      const copy = source.clone();
      expect(copy.environment).toEqual(source.environment);
      expect(copy.isEdited).toBe(false);

      copy.environment.temperature.value = '23';

      expect(source.environment.temperature.value).toBe('22');
      expect(source.isEdited).toBe(false);
      expect(copy.isEdited).toBe(true);
    });

    it('keeps copied environmental conditions independent of the source reaction', () => {
      reaction.environment = { air_pressure: { value: '760', unit: 'torr' } };
      reaction.updateChecksum();
      const copy = reaction.buildCopy({ collection_id: 'newCollectionId' });
      expect(copy.environment).toEqual(reaction.environment);

      copy.environment.air_pressure.value = '750';

      expect(reaction.environment.air_pressure.value).toBe('760');
      expect(reaction.isEdited).toBe(false);
    });

    it('preserves environmental conditions when copying a reaction', () => {
      const environment = {
        temperature: { value: '22', unit: '°F' },
        humidity: { value: '45', unit: '%' },
        air_pressure: { value: '760', unit: 'torr' },
      };
      reaction.environment = environment;
      const copy = Reaction.copyFromReactionAndCollectionId(reaction, 'newCollectionId');

      expect(copy.environment).toEqual(environment);
      expect(copy.isEnvironmentSet()).toBe(true);

      copy.environment.temperature.value = '25';
      expect(reaction.environment.temperature).toEqual({ value: '22', unit: '°F' });
    });

    it('normalizes environment from a model snapshot without modifying the input', () => {
      const environment = { air_pressure: { unit: 'torr', value: '760' } };
      const r = new Reaction({ id: 1, _environment: environment });

      expect(r.environment.temperature).toEqual({ value: '', unit: '°C' });
      expect(r.environment.air_pressure).toEqual({ value: '760', unit: 'torr' });
      expect(environment).toEqual({ air_pressure: { unit: 'torr', value: '760' } });
      expect(r.isEdited).toBe(false);
    });

    it('keeps a saved reaction unedited after serializing and reassigning the same conditions', () => {
      reaction.environment = {
        humidity: { unit: '%', value: '0' },
        temperature: { unit: '°F', value: '-4.5' },
        air_pressure: { unit: 'torr', value: '760' },
      };
      reaction.updateChecksum();
      const environment = reaction.environment;
      const serialized = reaction.serialize();

      expect(reaction.environment).toBe(environment);
      expect(reaction.isEdited).toBe(false);

      reaction.environment = serialized.environment;
      expect(reaction.isEdited).toBe(false);

      const restored = new Reaction(serialized);
      expect(restored.environment).toEqual(environment);
      expect(restored.isEdited).toBe(false);
    });

    it('serializes and restores the selected air pressure unit with its measurement', () => {
      reaction.environment = { air_pressure: { value: '760', unit: 'torr' } };
      const restored = new Reaction(reaction.serialize());
      expect(restored.environment.air_pressure).toEqual({ value: '760', unit: 'torr' });
      expect(restored.isEnvironmentSet()).toBe(true);
    });

    it('excludes incomplete drafts and nonnumeric text from the indicator', () => {
      ['-', '.', '-.', '', 'NaN', 'Infinity'].forEach((value) => {
        reaction.environment = { temperature: { value, unit: '°F' } };
        expect(reaction.isEnvironmentSet()).toBe(false);
        expect(reaction.environment.temperature.value).toBe(value);
      });
    });

    ['temperature', 'humidity', 'air_pressure'].forEach((field) => {
      ['20-22', '21,5', 'room temperature', 'NaN', 'Infinity', '-', '.', '-.'].forEach((value) => {
        it(`preserves stored ${field} value ${JSON.stringify(value)} when renaming a reaction`, () => {
          const loaded = new Reaction({
            ...reaction,
            environment: {
              ...reaction.environment,
              [field]: { ...reaction.environment[field], value },
            },
          });
          const environment = loaded.environment;
          expect(loaded.isEdited).toBe(false);

          loaded.name = 'Renamed reaction';
          const serialized = loaded.serialize();

          expect(serialized.name).toBe('Renamed reaction');
          expect(serialized.environment).toEqual(environment);
          expect(serialized.environment[field].value).toBe(value);
          expect(loaded.environment).toBe(environment);
          const restored = new Reaction(serialized);
          expect(restored.environment).toEqual(environment);
          expect(restored.isEdited).toBe(false);
        });
      });
    });

    it('keeps valid measurements including zero, negatives and trailing decimal points', () => {
      ['0', '-25.5', '.5', '1.'].forEach((value) => {
        reaction.environment = { temperature: { value, unit: '°C' } };
        expect(reaction.isEnvironmentSet()).toBe(true);
        expect(reaction.serialize().environment.temperature.value).toBe(value);
      });
    });

    // The panel dereferences environment.temperature.value / .humidity.value / .air_pressure.value
    // without guarding the nested objects, so assignment must normalize to the full three-key
    // shape regardless of what was persisted (missing, empty {}, or partial hash from a raw API write).
    it('fills the full default shape when environment is missing', () => {
      const r = new Reaction({ id: 1 });
      expect(r.environment).toEqual({
        temperature: { value: '', unit: '°C' },
        humidity: { value: '', unit: '%' },
        air_pressure: { value: '', unit: 'mbar' },
      });
    });

    it('backfills every sub-object when a bare {} was persisted', () => {
      const r = new Reaction({ id: 1, environment: {} });
      expect(r.environment).toEqual({
        temperature: { value: '', unit: '°C' },
        humidity: { value: '', unit: '%' },
        air_pressure: { value: '', unit: 'mbar' },
      });
    });

    it('normalizes a null assignment before establishing the checksum', () => {
      const r = new Reaction({ id: 1, environment: null });
      expect(r.environment.temperature).toEqual({ value: '', unit: '°C' });
      expect(r.isEdited).toBe(false);
    });

    it('keeps persisted values while backfilling the missing conditions', () => {
      const r = new Reaction({ id: 1, environment: { temperature: { value: '25', unit: 'K' } } });
      const env = r.environment;
      expect(env.temperature).toEqual({ value: '25', unit: 'K' });
      expect(env.humidity).toEqual({ value: '', unit: '%' });
      expect(env.air_pressure).toEqual({ value: '', unit: 'mbar' });
    });

    it('backfills a missing unit within a partially-filled condition', () => {
      const r = new Reaction({ id: 1, environment: { temperature: { value: '25' } } });
      expect(r.environment.temperature).toEqual({ value: '25', unit: '°C' });
    });
  });

  describe('Reaction.calculateCombinedReactionVolume()', () => {
    it('calculates combined volume from solvents and materials', async() => {
      const solvent = await SampleFactory.build('reactionConcentrations.water_100g');
      const startingMaterial = await SampleFactory.build('reactionConcentrations.water_100g');
      const reactant = await SampleFactory.build('reactionConcentrations.water_100g');
      
      // Set amount_l by setting amount_value and amount_unit to 'l'
      // amount_l getter returns amount_value when amount_unit === 'l'
      solvent.amount_value = 0.1;
      solvent.amount_unit = 'l';
      startingMaterial.amount_value = 0.05;
      startingMaterial.amount_unit = 'l';
      reactant.amount_value = 0.03;
      reactant.amount_unit = 'l';
      
      reaction.solvents = [solvent];
      reaction.starting_materials = [startingMaterial];
      reaction.reactants = [reactant];
      reaction.products = [];

      const result = reaction.calculateCombinedReactionVolume();
      expect(result).toBeCloseTo(0.18, 5);
    });

    it('returns null when no volumes are present', () => {
      reaction.solvents = [];
      reaction.starting_materials = [];
      reaction.reactants = [];
      reaction.products = [];

      const result = reaction.calculateCombinedReactionVolume();
      expect(result).toBe(null);
    });

    it('includes SBMM reactant volume in combined volume', async() => {
      const solvent = await SampleFactory.build('reactionConcentrations.water_100g');
      const startingMaterial = await SampleFactory.build('reactionConcentrations.water_100g');
      const reactant = await SampleFactory.build('reactionConcentrations.water_100g');

      solvent.amount_value = 0.1;
      solvent.amount_unit = 'l';
      startingMaterial.amount_value = 0.05;
      startingMaterial.amount_unit = 'l';
      reactant.amount_value = 0.03;
      reactant.amount_unit = 'l';

      const sbmmReactant = new SequenceBasedMacromoleculeSample({
        volume_as_used_value: 0.02,
        volume_as_used_unit: 'L',
        amount_as_used_mass_value: 0,
        amount_as_used_mass_unit: 'g',
        amount_as_used_mol_value: 0,
        amount_as_used_mol_unit: 'mol',
        concentration_value: 0,
        concentration_unit: 'g/L',
        sequence_based_macromolecule: {},
      });

      reaction.solvents = [solvent];
      reaction.starting_materials = [startingMaterial];
      reaction.reactants = [reactant];
      reaction.reactant_sbmm_samples = [sbmmReactant];
      reaction.products = [];

      const result = reaction.calculateCombinedReactionVolume();
      expect(result).toBeCloseTo(0.2, 5);
    });

    it('excludes feedstock volume in a gas-scheme reaction', async () => {
      const solvent = await SampleFactory.build('reactionConcentrations.water_100g');
      const feedstock = await SampleFactory.build('reactionConcentrations.water_100g');
      const reactant = await SampleFactory.build('reactionConcentrations.water_100g');

      solvent.amount_value = 0.1;
      solvent.amount_unit = 'l';
      feedstock.amount_value = 0.05;
      feedstock.amount_unit = 'l';
      feedstock.gas_type = 'feedstock';
      reactant.amount_value = 0.03;
      reactant.amount_unit = 'l';

      reaction.gaseous = true;
      reaction.solvents = [solvent];
      reaction.starting_materials = [];
      reaction.reactants = [feedstock, reactant];
      reaction.products = [];

      const result = reaction.calculateCombinedReactionVolume();
      // 0.1 (solvent) + 0.03 (reactant); feedstock's 0.05 must be excluded.
      expect(result).toBeCloseTo(0.13, 5);
    });

    it('includes feedstock volume when the reaction is not gaseous', async () => {
      const solvent = await SampleFactory.build('reactionConcentrations.water_100g');
      const feedstock = await SampleFactory.build('reactionConcentrations.water_100g');

      solvent.amount_value = 0.1;
      solvent.amount_unit = 'l';
      feedstock.amount_value = 0.05;
      feedstock.amount_unit = 'l';
      feedstock.gas_type = 'feedstock';

      reaction.gaseous = false;
      reaction.solvents = [solvent];
      reaction.starting_materials = [];
      reaction.reactants = [feedstock];
      reaction.products = [];

      const result = reaction.calculateCombinedReactionVolume();
      expect(result).toBeCloseTo(0.15, 5);
    });

    it('includes catalyst volume in a gas-scheme reaction only when purity is non-zero', async () => {
      const solvent = await SampleFactory.build('reactionConcentrations.water_100g');
      const catalyst = await SampleFactory.build('reactionConcentrations.water_100g');

      solvent.amount_value = 0.1;
      solvent.amount_unit = 'l';
      catalyst.amount_value = 0.05;
      catalyst.amount_unit = 'l';
      catalyst.gas_type = 'catalyst';
      catalyst.purity = 0.5;

      reaction.gaseous = true;
      reaction.solvents = [solvent];
      reaction.starting_materials = [];
      reaction.reactants = [catalyst];
      reaction.products = [];

      const result = reaction.calculateCombinedReactionVolume();
      expect(result).toBeCloseTo(0.15, 5);
    });

    it('excludes catalyst volume in a gas-scheme reaction when purity is zero', async () => {
      const solvent = await SampleFactory.build('reactionConcentrations.water_100g');
      const catalyst = await SampleFactory.build('reactionConcentrations.water_100g');

      solvent.amount_value = 0.1;
      solvent.amount_unit = 'l';
      catalyst.amount_value = 0.05;
      catalyst.amount_unit = 'l';
      catalyst.gas_type = 'catalyst';
      catalyst.purity = 0;

      reaction.gaseous = true;
      reaction.solvents = [solvent];
      reaction.starting_materials = [];
      reaction.reactants = [catalyst];
      reaction.products = [];

      const result = reaction.calculateCombinedReactionVolume();
      // Catalyst's 0.05 L is excluded because purity is 0.
      expect(result).toBeCloseTo(0.1, 5);
    });
  });

  describe('Reaction.reactionVolumeForConcentration()', () => {
    it('uses explicit reaction volume in reaction_volume mode when valid', () => {
      reaction.concentration_mode = Reaction.CONCENTRATION_MODES.REACTION_VOLUME;
      reaction.volume = 0.5;
      reaction.calculateCombinedReactionVolume = () => 0.2;

      const result = reaction.reactionVolumeForConcentration();

      expect(result).toBe(0.5);
    });

    it('uses combined volume in combined mode', () => {
      reaction.concentration_mode = Reaction.CONCENTRATION_MODES.COMBINED;
      reaction.volume = 0.5;
      reaction.calculateCombinedReactionVolume = () => 0.2;

      const result = reaction.reactionVolumeForConcentration();

      expect(result).toBe(0.2);
    });

    it('uses solvent volume in solvents_only mode', () => {
      reaction.concentration_mode = Reaction.CONCENTRATION_MODES.SOLVENTS_ONLY;
      reaction.volume = 0.5;
      reaction.calculateCombinedReactionVolume = () => 0.2;
      Object.defineProperty(reaction, 'solventVolume', { get: () => 0.05, configurable: true });

      const result = reaction.reactionVolumeForConcentration();

      expect(result).toBe(0.05);
    });

    it('falls back to solvent volume in reaction_volume mode when the volume is invalid', () => {
      reaction.concentration_mode = Reaction.CONCENTRATION_MODES.REACTION_VOLUME;
      reaction.volume = 0;
      reaction.calculateCombinedReactionVolume = () => 0.2;
      Object.defineProperty(reaction, 'solventVolume', { get: () => 0.05, configurable: true });

      const result = reaction.reactionVolumeForConcentration();

      expect(result).toBe(0.05);
    });

    it('defaults to solvent volume when concentration_mode is missing', () => {
      reaction.concentration_mode = undefined;
      reaction.calculateCombinedReactionVolume = () => 0.2;
      Object.defineProperty(reaction, 'solventVolume', { get: () => 0.05, configurable: true });

      const result = reaction.reactionVolumeForConcentration();

      expect(result).toBe(0.05);
    });
  });

  describe('Reaction.hasValidReactionVolume', () => {
    it('returns true for a positive numeric volume', () => {
      reaction.volume = 0.5;
      expect(reaction.hasValidReactionVolume).toBe(true);
    });

    it('returns false when volume is null, empty, zero, or negative', () => {
      reaction.volume = null;
      expect(reaction.hasValidReactionVolume).toBe(false);
      reaction.volume = '';
      expect(reaction.hasValidReactionVolume).toBe(false);
      reaction.volume = 0;
      expect(reaction.hasValidReactionVolume).toBe(false);
      reaction.volume = -1;
      expect(reaction.hasValidReactionVolume).toBe(false);
    });
  });

  describe('Reaction.canUpdateConcentration()', () => {
    it('always allows updates when equivalents are unlocked', () => {
      reaction.volume = null;
      expect(reaction.canUpdateConcentration(false)).toBe(true);
    });

    it('requires reaction_volume mode and a valid volume when equivalents are locked', () => {
      reaction.concentration_mode = Reaction.CONCENTRATION_MODES.REACTION_VOLUME;
      reaction.volume = 0.5;
      expect(reaction.canUpdateConcentration(true)).toBe(true);
      reaction.concentration_mode = Reaction.CONCENTRATION_MODES.COMBINED;
      expect(reaction.canUpdateConcentration(true)).toBe(false);
      reaction.concentration_mode = Reaction.CONCENTRATION_MODES.REACTION_VOLUME;
      reaction.volume = 0;
      expect(reaction.canUpdateConcentration(true)).toBe(false);
    });
  });

  describe('Reaction.storageGroupFor()', () => {
    it('returns reactant_sbmm_samples for SBMM materials in the reactants group', () => {
      const sbmmMaterial = { type: 'sequence_based_macromolecule_sample' };
      expect(Reaction.storageGroupFor(sbmmMaterial, 'reactants'))
        .toBe('reactant_sbmm_samples');
    });

    it('returns the original group for non-SBMM materials', () => {
      const sample = { type: 'sample' };
      expect(Reaction.storageGroupFor(sample, 'reactants')).toBe('reactants');
      expect(Reaction.storageGroupFor(sample, 'starting_materials'))
        .toBe('starting_materials');
    });

    it('returns the original group for SBMM materials outside reactants', () => {
      const sbmmMaterial = { type: 'sequence_based_macromolecule_sample' };
      expect(Reaction.storageGroupFor(sbmmMaterial, 'starting_materials'))
        .toBe('starting_materials');
    });
  });

  describe('Reaction.resetPreservedConcentrationExcept()', () => {
    it('clears preserveConcentration on all materials except the edited one', () => {
      reaction.starting_materials = [
        { id: 'edited', preserveConcentration: true },
        { id: 'a', preserveConcentration: true },
      ];
      reaction.reactants = [{ id: 'b', preserveConcentration: true }];
      reaction.products = [{ id: 'c', preserveConcentration: true }];

      // The array setters wrap plain objects into Sample instances, so we
      // need to work with the instances owned by the reaction.
      const edited = reaction.starting_materials[0];
      const [, other1] = reaction.starting_materials;
      const [other2] = reaction.reactants;
      const [product] = reaction.products;

      reaction.resetPreservedConcentrationExcept(edited);

      expect(edited.preserveConcentration).toBe(true);
      expect(other1.preserveConcentration).toBe(false);
      expect(other2.preserveConcentration).toBe(false);
      expect(product.preserveConcentration).toBe(false);
    });

    it('is a no-op when arrays are missing', () => {
      reaction._starting_materials = null;
      reaction._reactants = null;
      reaction._products = null;
      expect(() => reaction.resetPreservedConcentrationExcept({ id: 1 }))
        .not.toThrow();
    });
  });

  describe('Reaction.updateReferenceAmountForLockedEquivalents()', () => {
    const buildSample = (overrides = {}) => {
      const sample = {
        setAmount: (amount) => {
          sample.lastAmount = amount;
          sample.amount_value = amount.value;
          sample.amount_unit = amount.unit;
        },
      };
      return Object.assign(sample, overrides);
    };

    // Register the driver in the reaction so the reactant-membership guard
    // (which prevents products/solvents from rebasing the reference) passes.
    // A driver rebases the reference unless it is a product or solvent, so a
    // reactant-side driver just needs to be absent from those groups. Assign
    // the backing fields directly: the public setters coerce plain objects
    // into Sample instances, discarding our lightweight test doubles.
    const asReactant = (updatedSample) => {
      reaction._products = [];
      reaction._solvents = [];
      reaction._purification_solvents = [];
      return updatedSample;
    };

    it('rebases the reference amount when equivalents are locked', () => {
      const referenceSample = buildSample({ reference: true });
      const updatedSample = asReactant(buildSample({
        id: 'driver-1',
        reference: false,
        equivalent: 2,
        amount_mol: 0.5,
      }));

      reaction.updateReferenceAmountForLockedEquivalents(
        referenceSample,
        updatedSample,
        true
      );

      expect(referenceSample.lastAmount).toEqual({ value: 0.25, unit: 'mol' });
    });

    it('does nothing when equivalents are unlocked', () => {
      const referenceSample = buildSample({ reference: true });
      const updatedSample = asReactant(buildSample({
        id: 'driver-1',
        reference: false,
        equivalent: 2,
        amount_mol: 0.5,
      }));

      reaction.updateReferenceAmountForLockedEquivalents(
        referenceSample,
        updatedSample,
        false
      );

      expect(referenceSample.lastAmount).toBe(undefined);
    });

    it('does nothing when the candidate is not the reference sample', () => {
      const referenceSample = buildSample({ reference: false });
      const updatedSample = asReactant(buildSample({
        id: 'driver-1',
        reference: false,
        equivalent: 2,
        amount_mol: 0.5,
      }));

      reaction.updateReferenceAmountForLockedEquivalents(
        referenceSample,
        updatedSample,
        true
      );

      expect(referenceSample.lastAmount).toBe(undefined);
    });

    it('does nothing when the updated sample is itself the reference', () => {
      const referenceSample = buildSample({ reference: true });
      const updatedSample = asReactant(buildSample({
        id: 'driver-1',
        reference: true,
        equivalent: 2,
        amount_mol: 0.5,
      }));

      reaction.updateReferenceAmountForLockedEquivalents(
        referenceSample,
        updatedSample,
        true
      );

      expect(referenceSample.lastAmount).toBe(undefined);
    });

    it('does not rebase when the driver is a product', () => {
      const referenceSample = buildSample({ reference: true });
      // Under locked equivalents a product's mass field stays editable, so a
      // product can flow in as updatedSample. It must never rebase the
      // reference (its `equivalent` is a yield, not a stoichiometric ratio).
      const product = buildSample({
        id: 'product-1',
        reference: false,
        equivalent: 0.8,
        amount_mol: 0.4,
      });
      reaction._starting_materials = [];
      reaction._reactants = [];
      reaction._products = [product];

      reaction.updateReferenceAmountForLockedEquivalents(
        referenceSample,
        product,
        true
      );

      expect(referenceSample.lastAmount).toBe(undefined);
    });

    it('rebases when the driver is an SBMM reactant', () => {
      const referenceSample = buildSample({ reference: true });
      // SBMM reactants live in their own group but are stoichiometric
      // reactants, so an amount edit on one must still rebase the reference.
      const sbmmReactant = buildSample({
        id: 'sbmm-1',
        reference: false,
        equivalent: 2,
        amount_mol: 0.5,
      });
      reaction._products = [];
      reaction._solvents = [];
      reaction._purification_solvents = [];
      reaction._reactant_sbmm_samples = [sbmmReactant];

      reaction.updateReferenceAmountForLockedEquivalents(
        referenceSample,
        sbmmReactant,
        true
      );

      expect(referenceSample.lastAmount).toEqual({ value: 0.25, unit: 'mol' });
    });

    it('rebases an SBMM driver even when it shares an id with a reactant', () => {
      // Regular and SBMM reactants can share an id. Because the guard tests
      // membership by object identity (not id), that overlap is irrelevant and
      // a legitimate SBMM driver still rebases the reference.
      const referenceSample = buildSample({ reference: true });
      const sbmmReactant = buildSample({
        id: 'shared-id',
        reference: false,
        equivalent: 2,
        amount_mol: 0.5,
      });
      reaction._products = [];
      reaction._solvents = [];
      reaction._purification_solvents = [];
      reaction._reactants = [buildSample({ id: 'shared-id', reference: false, equivalent: 3, amount_mol: 9 })];
      reaction._reactant_sbmm_samples = [sbmmReactant];

      reaction.updateReferenceAmountForLockedEquivalents(
        referenceSample,
        sbmmReactant,
        true
      );

      expect(referenceSample.lastAmount).toEqual({ value: 0.25, unit: 'mol' });
    });

    it('rebases an SBMM driver even when it shares an id with a product', () => {
      // SBMM samples share the id space with regular samples, so an SBMM
      // reactant driver can collide with a product's id. The guard must key on
      // object identity, not id — otherwise the product match misclassifies the
      // SBMM driver as non-reactant and wrongly skips the rebase.
      const referenceSample = buildSample({ reference: true });
      const sbmmReactant = buildSample({
        id: 'shared-id',
        reference: false,
        equivalent: 2,
        amount_mol: 0.5,
      });
      reaction._products = [buildSample({ id: 'shared-id', reference: false, equivalent: 0.8, amount_mol: 0.4 })];
      reaction._solvents = [];
      reaction._purification_solvents = [];
      reaction._reactants = [];
      reaction._reactant_sbmm_samples = [sbmmReactant];

      reaction.updateReferenceAmountForLockedEquivalents(
        referenceSample,
        sbmmReactant,
        true
      );

      expect(referenceSample.lastAmount).toEqual({ value: 0.25, unit: 'mol' });
    });

    it('does nothing when equivalent or amount_mol is invalid', () => {
      const referenceSample = buildSample({ reference: true });

      reaction.updateReferenceAmountForLockedEquivalents(
        referenceSample,
        asReactant(buildSample({ id: 'driver-1', equivalent: 0, amount_mol: 0.5 })),
        true
      );
      reaction.updateReferenceAmountForLockedEquivalents(
        referenceSample,
        asReactant(buildSample({ id: 'driver-2', equivalent: 2, amount_mol: Number.NaN })),
        true
      );

      expect(referenceSample.lastAmount).toBe(undefined);
    });
  });

  describe('Reaction.resetPreservedConcentrationExcept()', () => {
    it('clears preserveConcentration on every group, including SBMM reactants', () => {
      const sm = { id: 'sm', preserveConcentration: true };
      const sbmm = { id: 'sbmm', preserveConcentration: true };
      const product = { id: 'p', preserveConcentration: true };
      reaction._starting_materials = [sm];
      reaction._reactants = [];
      reaction._reactant_sbmm_samples = [sbmm];
      reaction._products = [product];

      reaction.resetPreservedConcentrationExcept();

      expect(sm.preserveConcentration).toBe(false);
      expect(sbmm.preserveConcentration).toBe(false);
      expect(product.preserveConcentration).toBe(false);
    });

    it('spares the edited sample', () => {
      const edited = { id: 'edited', preserveConcentration: true };
      const other = { id: 'other', preserveConcentration: true };
      reaction._starting_materials = [edited, other];
      reaction._reactants = [];
      reaction._reactant_sbmm_samples = [];
      reaction._products = [];

      reaction.resetPreservedConcentrationExcept(edited);

      expect(edited.preserveConcentration).toBe(true);
      expect(other.preserveConcentration).toBe(false);
    });
  });

  describe('Reaction.deriveVolumeFromSampleConcentration()', () => {
    it('releases stale preservation, switches to reaction_volume mode, and recalculates concentrations', () => {
      const sample = { amount_mol: 0.5 };
      const calls = [];
      reaction.resetPreservedConcentrationExcept = (editedSample) => {
        expect(editedSample).toBe(sample);
        calls.push('reset');
      };
      reaction.updateAllConcentrations = () => { calls.push('update'); };

      const result = reaction.deriveVolumeFromSampleConcentration(sample, 2);

      expect(result).toEqual({
        volume: 0.25,
        concentrationMode: Reaction.CONCENTRATION_MODES.REACTION_VOLUME,
      });
      expect(reaction.volume).toBe(0.25);
      expect(reaction.concentration_mode).toBe(Reaction.CONCENTRATION_MODES.REACTION_VOLUME);
      expect(calls).toEqual(['reset', 'update']);
    });

    it('returns null when the concentration is not positive', () => {
      reaction.updateAllConcentrations = () => {
        throw new Error('should not recalc');
      };
      const sample = { amount_mol: 0.5 };

      expect(reaction.deriveVolumeFromSampleConcentration(sample, 0)).toBe(null);
      expect(reaction.deriveVolumeFromSampleConcentration(sample, Number.NaN))
        .toBe(null);
    });

    it('returns null when amount_mol is missing or zero', () => {
      reaction.updateAllConcentrations = () => {
        throw new Error('should not recalc');
      };

      expect(reaction.deriveVolumeFromSampleConcentration({ amount_mol: 0 }, 2))
        .toBe(null);
      expect(reaction.deriveVolumeFromSampleConcentration({}, 2)).toBe(null);
      expect(reaction.deriveVolumeFromSampleConcentration(null, 2)).toBe(null);
    });
  });

  describe('Reaction.updateAllConcentrations()', () => {
    it('calls updateConcentrationFromSolvent for all materials', async() => {
      const material1 = await SampleFactory.build('reactionConcentrations.water_100g');
      const material2 = await SampleFactory.build('reactionConcentrations.water_100g');
      let material1Called = false;
      let material2Called = false;
      material1.updateConcentrationFromSolvent = (r) => {
        material1Called = true;
        expect(r).toBe(reaction);
      };
      material2.updateConcentrationFromSolvent = (r) => {
        material2Called = true;
        expect(r).toBe(reaction);
      };

      reaction.starting_materials = [material1];
      reaction.reactants = [material2];
      reaction.volume = 0.5;

      reaction.updateAllConcentrations();

      expect(material1Called).toBe(true);
      expect(material2Called).toBe(true);
    });

    it('updates concentration for SBMM reactants', () => {
      const sbmmReactant = new SequenceBasedMacromoleculeSample({
        volume_as_used_value: 0.02,
        volume_as_used_unit: 'L',
        amount_as_used_mass_value: 0,
        amount_as_used_mass_unit: 'g',
        amount_as_used_mol_value: 0.02,
        amount_as_used_mol_unit: 'mol',
        concentration_value: 0,
        concentration_unit: 'g/L',
        concentration_rt_unit: 'mol/L',
        sequence_based_macromolecule: {},
      });

      reaction.starting_materials = [];
      reaction.reactants = [];
      reaction.products = [];
      reaction.reactant_sbmm_samples = [sbmmReactant];
      reaction.concentration_mode = Reaction.CONCENTRATION_MODES.REACTION_VOLUME;
      reaction.volume = 0.5;

      reaction.updateAllConcentrations();

      expect(reaction.reactant_sbmm_samples[0].concentration_rt_value).toBeCloseTo(0.04, 8);

      Object.defineProperty(reaction, 'solventVolume', {
        get: () => 0.1,
        configurable: true,
      });
      reaction.concentration_mode = Reaction.CONCENTRATION_MODES.SOLVENTS_ONLY;
      reaction.updateAllConcentrations();

      expect(reaction.reactant_sbmm_samples[0].concentration_rt_value).toBeCloseTo(0.2, 8);
    });
  });

  describe('Reaction.temperature_display_with_unit', () => {
    it('appends the unit to a single numeric value', () => {
      reaction.temperature = { valueUnit: '°C', userText: '25', data: [] };
      expect(reaction.temperature_display_with_unit).toBe('25 °C');
    });

    it('appends the unit when a single datum produces a numeric display value', () => {
      reaction.temperature = {
        valueUnit: '°C', userText: '', data: [{ value: 25 }]
      };

      expect(reaction.temperature_display).toBe(25);
      expect(reaction.temperature_display_with_unit).toBe('25 °C');
    });

    it('appends the unit to a generated range', () => {
      reaction.temperature = {
        valueUnit: '°C',
        userText: '',
        data: [{ value: 21 }, { value: 25 }],
      };
      expect(reaction.temperature_display_with_unit).toBe('21 ~ 25 °C');
    });

    [
      '-',
      '2|5',
    ].forEach((value) => {
      it(`does not append a unit to malformed chart data "${value}"`, () => {
        reaction.temperature = {
          valueUnit: '°C', userText: '', data: [{ value }, { value: '25' }]
        };

        expect(reaction.temperature_display_with_unit).not.toContain('°C');
      });
    });

    [
      ['20-25', '20-25 °C'],
      ['21~25', '21~25 °C'],
      ['21 – 25', '21 – 25 °C'],
      ['-78 to 25', '-78 to 25 °C'],
      ['25,5', '25,5 °C'],
    ].forEach(([userText, expected]) => {
      it(`appends the unit to common numeric format "${userText}"`, () => {
        reaction.temperature = { valueUnit: '°C', userText, data: [] };
        expect(reaction.temperature_display_with_unit).toBe(expected);
      });
    });

    it('appends the unit to a negative range', () => {
      reaction.temperature = { valueUnit: '°C', userText: '-10 ~ 5', data: [] };
      expect(reaction.temperature_display_with_unit).toBe('-10 ~ 5 °C');
    });

    ['reflux', '0x1A', '0b1010'].forEach((userText) => {
      it(`leaves non-decimal text untouched: "${userText}"`, () => {
        reaction.temperature = { valueUnit: '°C', userText, data: [] };
        expect(reaction.temperature_display_with_unit).toBe(userText);
      });
    });

    it('leaves an empty temperature empty', () => {
      reaction.temperature = { valueUnit: '°C', userText: '', data: [] };
      expect(reaction.temperature_display_with_unit).toBe('');
    });

    it('keeps the unit on values with three or more decimals', () => {
      reaction.temperature = { valueUnit: '°C', userText: '25.5678', data: [] };
      expect(reaction.temperature_display_with_unit).toBe('25.5678 °C');
    });

    it('keeps the unit on a user-typed range with high-precision endpoints', () => {
      reaction.temperature = { valueUnit: '°C', userText: '21.333 ~ 25', data: [] };
      expect(reaction.temperature_display_with_unit).toBe('21.333 ~ 25 °C');
    });
  });

  describe('Reaction.convertTemperature', () => {
    it('converts both endpoints and the unit of a user-entered range', () => {
      reaction.temperature = {
        valueUnit: '°C',
        userText: '21 ~ 25',
        data: [{ value: 21 }, { value: 25 }],
      };

      reaction.convertTemperature('°F');

      expect(reaction.temperature_display_with_unit).toBe('69.80 ~ 77.00 °F');
      expect(reaction.temperature.data).toEqual([{ value: '69.80' }, { value: '77.00' }]);
    });

    [
      ['20-25', '68.00 ~ 77.00 °F'],
      ['21~25', '69.80 ~ 77.00 °F'],
      ['21 – 25', '69.80 ~ 77.00 °F'],
      ['-78 to 25', '-108.40 ~ 77.00 °F'],
      ['25,5', '77.90 °F'],
    ].forEach(([userText, expected]) => {
      it(`converts common numeric format "${userText}"`, () => {
        reaction.temperature = { valueUnit: '°C', userText, data: [] };

        reaction.convertTemperature('°F');

        expect(reaction.temperature_display_with_unit).toBe(expected);
      });
    });

    ['0x1A', '0b1010'].forEach((userText) => {
      it(`does not convert non-decimal numeric literal "${userText}"`, () => {
        reaction.temperature = { valueUnit: '°C', userText, data: [] };

        reaction.convertTemperature('°F');

        expect(reaction.temperature).toEqual({
          valueUnit: '°F', userText, data: []
        });
        expect(reaction.temperature_display_with_unit).toBe(userText);
      });
    });
  });

  describe('Reaction.schemeSvgRequest', () => {
    it('builds the complete SVG request for an interaction reaction', () => {
      const startingMaterial = reaction.starting_materials[0];
      const reactant = reaction.starting_materials[1];
      const product = reaction.products[0];

      startingMaterial.sample_svg_file = 'starting.svg';
      reactant.sample_svg_file = 'reactant.svg';
      product.sample_svg_file = 'product.svg';
      product.equivalent = 0.75;
      material.sample_svg_file = 'solvent.svg';
      material.external_label = 'Water';

      reaction.starting_materials = [startingMaterial];
      reaction.reactants = [reactant];
      reaction.reactant_sbmm_samples = [];
      reaction.products = [product];
      reaction.solvents = [material];
      reaction.temperature = { valueUnit: '°C', userText: '-10 ~ 5', data: [] };
      reaction.duration = '2 Hour(s)';
      reaction.conditions = 'under nitrogen';
      reaction.reaction_type = 'interaction';

      expect(reaction.schemeSvgRequest()).toEqual({
        materialsSvgPaths: {
          starting_materials: ['/images/samples/starting.svg'],
          reactants: ['/images/samples/reactant.svg'],
          products: [['/images/samples/product.svg', 0.75]],
        },
        temperature: '-10 ~ 5 °C',
        solvents: ['Water'],
        duration: '2 Hour(s)',
        conditions: 'under nitrogen',
        productsOnly: true,
        showYield: false,
      });
    });
  });

  /*
  Variations store their material changes by position in each group, so changing the reaction's own
  material lists has to move those entries along with the materials they belong to.
  */
  describe('material changes in a reaction with variations', () => {
    let first;
    let second;

    const variationData = () => reaction.variations[0].data;

    beforeEach(() => {
      [first, second] = reaction.starting_materials;
      reaction.variations = [{
        id: 'row', idx: 1, group: [1, 0], analyses: [], notes: '',
        data: {
          id: 'row-reaction',
          _starting_materials: [{ _equivalent: 0.1 }, { _equivalent: 0.2 }],
        },
      }];
    });

    it('drops the entry of a deleted material and moves the others up', () => {
      reaction.deleteMaterial(first, 'starting_materials');

      expect(variationData()._starting_materials).toEqual([{ _equivalent: 0.2 }]);
    });

    it('leaves the slot of an added material empty and moves the others down', () => {
      reaction.addMaterialAt(material, null, first, 'starting_materials');

      expect(variationData()._starting_materials).toEqual([null, { _equivalent: 0.1 }, { _equivalent: 0.2 }]);
    });

    it('covers a material appended at the end', () => {
      reaction.addMaterial(material, 'starting_materials');

      expect(variationData()._starting_materials).toEqual([{ _equivalent: 0.1 }, { _equivalent: 0.2 }, null]);
    });

    it('moves the entries along when materials are reordered', () => {
      reaction.moveMaterial(second, 'starting_materials', first, 'starting_materials');

      expect(reaction.starting_materials.map((m) => m.id)).toEqual([second.id, first.id]);
      expect(variationData()._starting_materials).toEqual([{ _equivalent: 0.2 }, { _equivalent: 0.1 }]);
    });

    it('takes the entry along when a material moves to another group', () => {
      reaction.moveMaterial(second, 'starting_materials', null, 'reactants');

      expect(variationData()._starting_materials).toEqual([{ _equivalent: 0.1 }]);
      expect(variationData()._reactants).toEqual([{ _equivalent: 0.2 }]);
    });

    it('keeps materials only the variation has behind the reaction\'s own', () => {
      const extra = { id: 'variation-only', _equivalent: 3 };
      variationData()._starting_materials.push(extra);

      reaction.addMaterial(material, 'starting_materials');

      expect(variationData()._starting_materials).toEqual([
        { _equivalent: 0.1 }, { _equivalent: 0.2 }, null, extra,
      ]);
    });

    it('leaves a group to the parent once none of its entries are left', () => {
      variationData()._starting_materials = [null, { _equivalent: 0.2 }];

      reaction.deleteMaterial(second, 'starting_materials');

      expect(variationData()).not.toHaveProperty('_starting_materials');
    });

    // Materials only a variation has are listed in the reaction's scheme tab too, but are not the
    // reaction's: the list used to come out as [A, A, B] for [A, B] when one of them was deleted.
    it('leaves the materials alone when asked to delete, move or swap one it does not have', () => {
      const foreign = { ...material, id: 'variation-only' };
      const idsBefore = reaction.starting_materials.map((m) => m.id);

      reaction.deleteMaterial(foreign, 'starting_materials');
      reaction.swapMaterial(foreign, first, 'starting_materials');
      reaction.moveMaterial(foreign, 'starting_materials', null, 'reactants');

      expect(reaction.starting_materials.map((m) => m.id)).toEqual(idsBefore);
      expect(reaction.reactants).toEqual([]);
      expect(variationData()._starting_materials).toEqual([{ _equivalent: 0.1 }, { _equivalent: 0.2 }]);
    });

    it('does nothing to a reaction without variations', () => {
      reaction.variations = [];

      reaction.deleteMaterial(first, 'starting_materials');

      expect(reaction.starting_materials.map((m) => m.id)).toEqual([second.id]);
      expect(reaction.variations).toEqual([]);
    });
  });
});
