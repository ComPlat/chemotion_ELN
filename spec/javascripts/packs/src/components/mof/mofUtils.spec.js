import expect from 'expect';
import sinon from 'sinon';
import Sample from 'src/models/Sample';
import MoleculesFetcher from 'src/fetchers/MoleculesFetcher';
import Attachment from 'src/models/Attachment';
import {
  MOF_CIF_CONTAINER_NAME, MOF_CIF_CONTAINER_TYPE, attachMofCif, buildMofid, detachMofCif, mofResultFromAnalysis,
  patchMofDetails, pendingMofCif, resolveFragmentIdentifiers, savedMofCif,
} from 'src/components/mof/mofUtils';

const response = {
  mofid: '[Cu][Cu].O=C=O MOFid-v1.tbo.cat0.mofidwrapper0.1.0-mofid36873683;P1-Cu-BTC',
  mofkey: 'Cu.X.MOFkey-v1.tbo.mofidwrapper0.1.0-mofid36873683',
  smiles_nodes: '[Cu][Cu]',
  smiles_linkers: 'O=C=O',
  topology: 'tbo',
  cat: '0',
  node_ratios: [3],
  linker_ratios: [4],
};

describe('MOF analysis mapping', () => {
  it('preserves the full converter identifiers, including version and structure name', () => {
    const mof = mofResultFromAnalysis(response);
    expect(mof.mofid).toEqual(response.mofid);
    expect(mof.mofkey).toEqual(response.mofkey);
  });

  it('preserves a returned MOFkey reference token', () => {
    expect(mofResultFromAnalysis({ ...response, mofkey: 'Cu.X.MOFkey-v1.tbo.NO_REF' }).mofkey)
      .toEqual('Cu.X.MOFkey-v1.tbo.NO_REF');
  });

  it('keeps undetermined and absent ratios distinct from a known ratio of one', () => {
    const mof = mofResultFromAnalysis({
      ...response, smiles_nodes: '[Cu].[Zn]', node_ratios: [1], linker_ratios: '',
    });
    expect(mof.fragments.map((frag) => frag.ratio)).toEqual([1, null, null]);
  });

  it('keeps node and linker ratios aligned with their building blocks', () => {
    const mof = mofResultFromAnalysis({ ...response, smiles_nodes: '[Cu].[Zn]', node_ratios: [3, 1] });
    expect(mof.fragments.map(({ smiles, ratio }) => [smiles, ratio]))
      .toEqual([['[Cu]', 3], ['[Zn]', 1], ['O=C=O', 4]]);
  });

  it('keeps null ratio placeholders on the corresponding node and linker rows', () => {
    const mof = mofResultFromAnalysis({
      ...response,
      smiles_nodes: '[Cu].[Zn]', node_ratios: [null, 2],
      smiles_linkers: 'O=C=O.O', linker_ratios: [1, null],
    });
    expect(mof.fragments.map(({ smiles, ratio }) => [smiles, ratio]))
      .toEqual([['[Cu]', null], ['[Zn]', 2], ['O=C=O', 1], ['O', null]]);
  });
});

describe('MOF details edits', () => {
  it('preserves both full identifiers when editing metadata or fragment ratios', () => {
    const mof = mofResultFromAnalysis(response);
    const next = patchMofDetails(mof, {
      substrate: 'Glass',
      fragments: mof.fragments.map((frag) => ({ ...frag, ratio: 6, comment: 'Adjusted' })),
    });
    expect(next.mofid).toEqual(response.mofid);
    expect(next.mofkey).toEqual(response.mofkey);
    expect(next.substrate).toEqual('Glass');
    expect(mof.fragments[0].ratio).toEqual(3);
  });

  [
    ['format_id', 'MOFid-v2', '[Cu][Cu].O=C=O MOFid-v2.tbo.cat0'],
    ['fragments', [{ smiles: 'O' }], 'O MOFid-v1.tbo.cat0'],
    ['topology', '', '[Cu][Cu].O=C=O MOFid-v1.cat0'],
  ].forEach(([field, value, identifier]) => {
    it(`preserves the name and clears MOFkey when setting ${field} to ${JSON.stringify(value)}`, () => {
      const mof = mofResultFromAnalysis(response);
      const next = patchMofDetails(mof, { [field]: value });
      expect(next.mofid).toEqual(`${identifier};P1-Cu-BTC`);
      expect(next.mofid).toEqual(`${buildMofid(next)};P1-Cu-BTC`);
      expect(next.mofkey).toEqual('');
      expect(next.format_key).toEqual('MOFkey-v1');
      expect(mof.mofid).toEqual(response.mofid);
      expect(mof.mofkey).toEqual(response.mofkey);
    });
  });

  [
    ['cat1', '[Cu][Cu].O=C=O MOFid-v1.tbo.cat1;P1-Cu-BTC'],
    ['cat2', '[Cu][Cu].O=C=O MOFid-v1.tbo.cat2;P1-Cu-BTC'],
    ['cat3', '[Cu][Cu].O=C=O MOFid-v1.tbo.cat3;P1-Cu-BTC'],
    ['', '[Cu][Cu].O=C=O MOFid-v1.tbo;P1-Cu-BTC'],
  ].forEach(([cat, mofid]) => {
    it(`updates MOFid but preserves the entire MOFkey when setting catenation to ${JSON.stringify(cat)}`, () => {
      const mof = mofResultFromAnalysis(response);
      const next = patchMofDetails(mof, { cat });
      expect(next.cat).toEqual(cat);
      expect(next.mofid).toEqual(mofid);
      expect(next.mofkey).toEqual(response.mofkey);
      expect(next.topology).toEqual(mof.topology);
      expect(mof.cat).toEqual('cat0');
    });
  });

  it('keeps identifiers consistent through consecutive catenation and topology selections', () => {
    const mof = mofResultFromAnalysis({ ...response, mofkey: 'Cu.X.MOFkey-v1.tbo.NO_REF' });
    const first = patchMofDetails(mof, { cat: 'cat1' });
    const second = patchMofDetails(first, { topology: 'pcu', cat: 'cat2' });
    const third = patchMofDetails(second, { cat: 'cat3' });
    expect(third.mofid).toEqual('[Cu][Cu].O=C=O MOFid-v1.pcu.cat3;P1-Cu-BTC');
    expect(third.mofkey).toEqual('Cu.X.MOFkey-v1.pcu.NO_REF');
    const fourth = patchMofDetails(third, { cat: 'cat0' });
    expect(fourth.mofid).toEqual('[Cu][Cu].O=C=O MOFid-v1.pcu.cat0;P1-Cu-BTC');
    expect(fourth.mofkey).toEqual('Cu.X.MOFkey-v1.pcu.NO_REF');
  });

  it('clears the key when catenation changes together with fragment structure', () => {
    const mof = mofResultFromAnalysis(response);
    expect(patchMofDetails(mof, { cat: 'cat2', fragments: [{ smiles: 'O' }] }).mofkey).toEqual('');
  });

  [
    ['Cu.X.MOFkey-v1.tbo', 'Cu.X.MOFkey-v1.pcu'],
    ['Cu.X.MOFkey-v1.tbo.NO_REF', 'Cu.X.MOFkey-v1.pcu.NO_REF'],
    ['Cu.X.MOFkey-v1.tbo.reference.extra', 'Cu.X.MOFkey-v1.pcu.reference.extra'],
    [response.mofkey, 'Cu.X.MOFkey-v1.pcu.mofidwrapper0.1.0-mofid36873683'],
  ].forEach(([mofkey, expected]) => {
    it(`updates only the topology token in MOFkey ${mofkey}`, () => {
      const mof = { ...mofResultFromAnalysis(response), mofkey };
      const next = patchMofDetails(mof, { topology: 'pcu' });
      expect(next.mofkey).toEqual(expected);
      expect(next.mofid).toEqual('[Cu][Cu].O=C=O MOFid-v1.pcu.cat0;P1-Cu-BTC');
      expect(next.format_key).toEqual(mof.format_key);
      expect(mof.mofkey).toEqual(mofkey);
    });
  });

  it('updates the key through repeated topology selections, including variant codes', () => {
    const mof = mofResultFromAnalysis({ ...response, mofkey: 'Cu.X.MOFkey-v1.tbo.NO_REF' });
    const first = patchMofDetails(mof, { topology: 'pcu' });
    const second = patchMofDetails(first, { topology: 'nbo-a' });
    expect(second.mofkey).toEqual('Cu.X.MOFkey-v1.nbo-a.NO_REF');
    expect(second.mofid).toEqual('[Cu][Cu].O=C=O MOFid-v1.nbo-a.cat0;P1-Cu-BTC');
  });

  [undefined, '', 'not-a-mofkey', 'Cu.X.MOFkey-v1'].forEach((mofkey) => {
    it(`does not invent a key when the existing MOFkey is missing or unsupported: ${mofkey}`, () => {
      const mof = { ...mofResultFromAnalysis(response), mofkey };
      expect(patchMofDetails(mof, { topology: 'pcu' }).mofkey).toEqual('');
    });
  });

  ['pcu.extra', 'pcu extra', 'pcu;extra'].forEach((topology) => {
    it(`does not insert delimiter-containing topology ${topology} into a MOFkey`, () => {
      const mof = mofResultFromAnalysis(response);
      expect(patchMofDetails(mof, { topology }).mofkey).toEqual('');
    });
  });

  it('clears the key when topology changes together with fragment structure', () => {
    const mof = mofResultFromAnalysis(response);
    expect(patchMofDetails(mof, { topology: 'pcu', fragments: [{ smiles: 'O' }] }).mofkey).toEqual('');
  });

  it('retains the identifiers when the same structural values are selected again', () => {
    const mof = mofResultFromAnalysis(response);
    const next = patchMofDetails(mof, {
      topology: mof.topology, cat: mof.cat, fragments: mof.fragments.map((fragment) => ({ ...fragment })),
    });
    expect(next).toEqual(mof);
  });

  it('preserves the entire name suffix including additional semicolons', () => {
    const mof = {
      ...mofResultFromAnalysis(response), mofid: '[Cu][Cu].O=C=O MOFid-v1.tbo.cat0;HKUST1; variant α',
    };
    expect(patchMofDetails(mof, { topology: 'pcu' }).mofid)
      .toEqual('[Cu][Cu].O=C=O MOFid-v1.pcu.cat0;HKUST1; variant α');
  });

  [undefined, '', '[Cu][Cu].O=C=O MOFid-v1.tbo.cat0'].forEach((mofid) => {
    it(`does not invent a name suffix for an identifier without one: ${JSON.stringify(mofid)}`, () => {
      const mof = { ...mofResultFromAnalysis(response), mofid };
      expect(patchMofDetails(mof, { topology: 'pcu' }).mofid).toEqual('[Cu][Cu].O=C=O MOFid-v1.pcu.cat0');
    });
  });
});

describe('MOF fragment identifiers', () => {
  afterEach(() => sinon.restore());

  it('does not store the molfile of a resolved building block', async () => {
    sinon.stub(MoleculesFetcher, 'fetchBySmi').resolves({
      id: 7, iupac_name: 'copper', inchikey: 'KEY', molfile: 'large molfile', molecule_svg_file: 'cu.svg',
    });
    const patch = await resolveFragmentIdentifiers('[Cu][Cu]');
    expect(patch).toMatchObject({ molecule_id: 7, inchikey: 'KEY', svg_file: 'cu.svg' });
    expect(patch.molfile).toEqual(undefined);
  });
});

describe('MOF CIF attachment', () => {
  const cif = (name) => ({ name, size: 10 });
  const cifContainers = (sample) => sample.container.children
    .filter((child) => child.container_type === MOF_CIF_CONTAINER_TYPE);
  const files = (sample) => cifContainers(sample)[0].attachments;
  const save = (attachment, id) => { attachment.is_new = false; attachment.id = id; };
  const state = (sample) => files(sample).map((att) => [att.filename, att.is_new, att.is_deleted]);

  it('keeps the uploaded CIF in one container beside the analyses, not in them', () => {
    const sample = Sample.buildEmpty(1);
    attachMofCif(sample, cif('first.cif'));

    expect(cifContainers(sample).length).toEqual(1);
    expect(cifContainers(sample)[0].name).toEqual(MOF_CIF_CONTAINER_NAME);
    expect(files(sample).map((att) => att.filename)).toEqual(['first.cif']);
    expect(sample.analysesContainers()[0].children.length).toEqual(0);
  });

  it('replaces an unsaved CIF when a new one is uploaded', () => {
    const sample = Sample.buildEmpty(1);
    attachMofCif(sample, cif('first.cif'));
    attachMofCif(sample, cif('second.cif'));

    expect(cifContainers(sample).length).toEqual(1);
    expect(files(sample).map((att) => att.filename)).toEqual(['second.cif']);
  });

  it('flags the saved CIF for deletion when a new one is uploaded', () => {
    const sample = Sample.buildEmpty(1);
    attachMofCif(sample, cif('first.cif'));
    save(files(sample)[0], 7);
    attachMofCif(sample, cif('second.cif'));

    expect(state(sample)).toEqual([['first.cif', false, true], ['second.cif', true, false]]);
  });

  it('drops an unsaved CIF and its new, empty container on Clear', () => {
    const sample = Sample.buildEmpty(1);
    attachMofCif(sample, cif('first.cif'));
    detachMofCif(sample);

    expect(cifContainers(sample).length).toEqual(0);
  });

  it('keeps a saved CIF on Clear', () => {
    const sample = Sample.buildEmpty(1);
    attachMofCif(sample, cif('first.cif'));
    cifContainers(sample)[0].is_new = false;
    save(files(sample)[0], 7);
    detachMofCif(sample);

    expect(state(sample)).toEqual([['first.cif', false, false]]);
  });

  it('marks a saved CIF for deletion when explicitly removed', () => {
    const sample = Sample.buildEmpty(1);
    attachMofCif(sample, cif('first.cif'));
    save(files(sample)[0], 7);
    detachMofCif(sample, true);

    expect(state(sample)).toEqual([['first.cif', false, true]]);
    expect(savedMofCif(sample, 'first.cif')).toEqual(undefined);
  });

  it('provides the pending file when reopening an unsaved sample', () => {
    const sample = Sample.buildEmpty(1);
    const file = cif('pending.cif');
    attachMofCif(sample, file);

    expect(pendingMofCif(sample, file.name).file).toEqual(file);
    expect(pendingMofCif(sample, 'other.cif')).toEqual(undefined);
    detachMofCif(sample, true);
    expect(pendingMofCif(sample, file.name)).toEqual(undefined);
  });

  it('restores the saved CIF when a re-upload is cleared', () => {
    const sample = Sample.buildEmpty(1);
    attachMofCif(sample, cif('first.cif'));
    cifContainers(sample)[0].is_new = false;
    save(files(sample)[0], 7);
    attachMofCif(sample, cif('second.cif'));
    detachMofCif(sample);

    expect(state(sample)).toEqual([['first.cif', false, false]]);
    expect(savedMofCif(sample, 'first.cif').id).toEqual(7);
  });

  it('picks the saved CIF with the highest id among older piled-up copies', () => {
    const sample = Sample.buildEmpty(1);
    attachMofCif(sample, cif('a.cif'));
    save(files(sample)[0], 8);
    files(sample).push(Attachment.fromFile(cif('a.cif')));
    save(files(sample)[1], 7);

    expect(savedMofCif(sample, 'a.cif').id).toEqual(8);
    expect(savedMofCif(sample, 'c.cif')).toEqual(undefined);
  });

  it('hides the saved CIF while a re-uploaded one is waiting to be saved', () => {
    const sample = Sample.buildEmpty(1);
    attachMofCif(sample, cif('a.cif'));
    save(files(sample)[0], 7);
    attachMofCif(sample, cif('a.cif'));

    expect(savedMofCif(sample, 'a.cif')).toEqual(undefined);
  });

  it('handles a CIF container loaded without attachments', () => {
    const sample = Sample.buildEmpty(1);
    attachMofCif(sample, cif('a.cif'));
    delete cifContainers(sample)[0].attachments;

    expect(savedMofCif(sample, 'a.cif')).toEqual(undefined);
    attachMofCif(sample, cif('b.cif'));
    expect(files(sample).map((att) => att.filename)).toEqual(['b.cif']);
  });

  it('does not offer an unsaved CIF for download', () => {
    const sample = Sample.buildEmpty(1);
    attachMofCif(sample, cif('a.cif'));

    expect(savedMofCif(sample, 'a.cif')).toEqual(undefined);
  });
});
