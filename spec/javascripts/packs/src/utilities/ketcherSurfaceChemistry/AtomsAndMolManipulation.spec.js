/* eslint-disable no-undef */
import assert from 'assert';
import { describe, it, beforeEach, afterEach } from 'mocha';
import sinon from 'sinon';
import { addingPolymersToKetcher } from 'src/utilities/ketcherSurfaceChemistry/AtomsAndMolManipulation';
import { molsSetter, templateListSetter } from 'src/utilities/ketcherSurfaceChemistry/stateManager';
import * as InitAndParse from 'src/utilities/ketcherSurfaceChemistry/InitializeAndParseKetcher';
import * as KetcherEditor from 'src/components/structureEditor/KetcherEditor';

const fakeTemplate = { boundingBox: { height: 1, width: 1 }, svg: '<svg/>' };
const rGroupAtom = (location = [0, 0, 0]) => ({ type: 'rg-label', location });

describe('AtomsAndMolManipulation — addingPolymersToKetcher', () => {
  beforeEach(() => {
    sinon.stub(InitAndParse, 'initializeKetcherData').resolves();
    sinon.stub(InitAndParse, 'templateWithBoundingBox').resolves(fakeTemplate);
    sinon.stub(KetcherEditor, 'imageUsedCounterSetter');
    KetcherEditor.imageNodeCounter = 0;
  });

  afterEach(() => {
    sinon.restore();
  });

  it('6 unique global indices → each mol gets its own distinct template (Bug 1 load fix)', async () => {
    molsSetter(['mol0', 'mol1', 'mol2', 'mol3', 'mol4', 'mol5']);
    const data = {
      mol0: { atoms: [rGroupAtom()] },
      mol1: { atoms: [rGroupAtom()] },
      mol2: { atoms: [rGroupAtom()] },
      mol3: { atoms: [rGroupAtom()] },
      mol4: { atoms: [rGroupAtom()] },
      mol5: { atoms: [rGroupAtom()] },
    };
    const polymersList = '0/52/1.50-2.00 1/52/1.50-2.00 2/52/1.50-2.00 3/24/1.00-1.00 4/53/1.50-2.00 5/35/2.00-2.00';
    const { c_images } = await addingPolymersToKetcher(polymersList, data);
    assert.strictEqual(c_images.length, 6, `expected 6 images, got ${c_images.length}`);
    // Each atom alias must encode a different seq counter (0..5)
    const aliases = ['mol0', 'mol1', 'mol2', 'mol3', 'mol4', 'mol5'].map((m) => data[m].atoms[0].alias);
    const seqNums = aliases.map((a) => parseInt(a.split('_')[2], 10));
    assert.strictEqual(new Set(seqNums).size, 6, `duplicate seq counters: ${seqNums}`);
  });

  it('colliding indices (all 0) → falls back to consumption order, all 6 mols get a template', async () => {
    molsSetter(['mol0', 'mol1', 'mol2', 'mol3', 'mol4', 'mol5']);
    const data = {
      mol0: { atoms: [rGroupAtom()] },
      mol1: { atoms: [rGroupAtom()] },
      mol2: { atoms: [rGroupAtom()] },
      mol3: { atoms: [rGroupAtom()] },
      mol4: { atoms: [rGroupAtom()] },
      mol5: { atoms: [rGroupAtom()] },
    };
    const polymersList = '0/52/1.50-2.00 0/52/1.50-2.00 0/52/1.50-2.00 0/24/1.00-1.00 0/53/1.50-2.00 0/35/2.00-2.00';
    const { c_images } = await addingPolymersToKetcher(polymersList, data);
    // Consumption-order fallback visits all 6 atoms
    assert.strictEqual(c_images.length, 6, `expected 6 images via fallback, got ${c_images.length}`);
  });

  it('single R# in single mol → correct template assigned', async () => {
    molsSetter(['mol0']);
    const data = { mol0: { atoms: [rGroupAtom([1, 2, 0])] } };
    const polymersList = '0/95/1.00-1.00';
    const { c_images, molfileData } = await addingPolymersToKetcher(polymersList, data);
    assert.strictEqual(c_images.length, 1);
    assert.ok(molfileData.mol0.atoms[0].alias.startsWith('t_95_'), `unexpected alias: ${molfileData.mol0.atoms[0].alias}`);
  });

  it('legacy format tokens (no slash) → consumption-order path, no crash', async () => {
    molsSetter(['mol0']);
    const data = { mol0: { atoms: [rGroupAtom()] } };
    const polymersList = '0'; // legacy: index only, no template/size
    const result = await addingPolymersToKetcher(polymersList, data);
    assert.ok(result, 'should return without throwing');
  });

  it('R# atom matched by label === "R#" works (aliasPass via label)', async () => {
    molsSetter(['mol0']);
    const data = { mol0: { atoms: [{ label: 'R#', location: [0, 0, 0] }] } };
    const polymersList = '0/52/1.00-1.00';
    const { c_images } = await addingPolymersToKetcher(polymersList, data);
    assert.strictEqual(c_images.length, 1);
  });

  // "Ns/height-width" is the surface (template 96) entry a Ketcher save writes, next to the
  // "N/templateId/size" entries of the other shapes in the same list.
  describe('surface entries ("Ns/size")', () => {
    const placed = () => InitAndParse.templateWithBoundingBox.getCalls()
      .map(({ args }) => `${args[0]}@${args[1][0]}:${args[2]}`);

    // Short entries look up the default size in the shape catalog.
    beforeEach(() => templateListSetter([]));

    it('places the surface next to another shape, as a Ketcher save writes them', async () => {
      molsSetter(['mol0']);
      const data = { mol0: { atoms: [rGroupAtom([18.4, -6.85, 0]), rGroupAtom([20.4, -6.85, 0])] } };
      const { c_images, molfileData } = await addingPolymersToKetcher('0/95/1.00-1.00 1s/1.00-2.00', data);
      assert.strictEqual(c_images.length, 2);
      assert.deepStrictEqual(placed(), ['95@18.4:1.00-1.00', '96@20.4:1.00-2.00']);
      assert.deepStrictEqual(molfileData.mol0.atoms.map((atom) => atom.alias), ['t_95_0', 't_96_1']);
    });

    it('uses the atom index of the surface entry, whatever its place in the list', async () => {
      molsSetter(['mol0']);
      const data = { mol0: { atoms: [rGroupAtom([0, 0, 0]), rGroupAtom([2, 0, 0])] } };
      await addingPolymersToKetcher('1s/1.00-2.00 0/95/1.00-1.00', data);
      assert.deepStrictEqual(placed(), ['95@0:1.00-1.00', '96@2:1.00-2.00']);
    });

    it('places a surface that is the only shape', async () => {
      molsSetter(['mol0']);
      const data = { mol0: { atoms: [rGroupAtom([3, 0, 0])] } };
      await addingPolymersToKetcher('0s/1.00-2.00', data);
      assert.deepStrictEqual(placed(), ['96@3:1.00-2.00']);
    });

    it('keeps reading short legacy lists ("0 1s") in atom order', async () => {
      molsSetter(['mol0']);
      const data = { mol0: { atoms: [rGroupAtom([0, 0, 0]), rGroupAtom([2, 0, 0])] } };
      const { c_images } = await addingPolymersToKetcher('0 1s', data);
      assert.strictEqual(c_images.length, 2);
      assert.deepStrictEqual(placed().map((call) => call.split('@')[0]), ['95', '96']);
    });

    // As on the server: atom indices are only used when every entry has one.
    it('places every shape in order when short entries come with a surface entry ("0 1s 2s/size")', async () => {
      molsSetter(['mol0']);
      const data = { mol0: { atoms: [rGroupAtom([0, 0, 0]), rGroupAtom([2, 0, 0]), rGroupAtom([4, 0, 0])] } };
      const { c_images } = await addingPolymersToKetcher('0 1s 2s/1.50-3.00', data);
      assert.strictEqual(c_images.length, 3);
      assert.deepStrictEqual(placed().map((call) => call.split(':')[0]), ['95@0', '96@2', '96@4']);
      assert.strictEqual(placed()[2], '96@4:1.50-3.00');
    });
  });
});
