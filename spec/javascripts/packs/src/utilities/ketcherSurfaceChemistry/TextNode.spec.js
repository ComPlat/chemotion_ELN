import expect from 'expect';
import { addTextNodes, findLabelForAlias, removeLabelsOfDeletedBeads } from 'src/utilities/ketcherSurfaceChemistry/TextNode';
import { textNodeStruct } from 'src/utilities/ketcherSurfaceChemistry/stateManager';

const label = (key, text) => ({
  type: 'text',
  data: { content: JSON.stringify({ blocks: [{ key, text }] }) },
});

describe('removeLabelsOfDeletedBeads', () => {
  const labels = [label('k0', 'Pd'), label('k1', 'Pt'), label('free', 'note')];

  it('drops the label of a deleted bead and keeps the others', () => {
    // Bead t_2_0 (k0) was deleted; t_2_1 (k1) was re-indexed to t_2_0.
    const kept = removeLabelsOfDeletedBeads(labels, new Set(['k0', 'k1']), { t_2_0: 'k1' });
    expect(kept.map((l) => JSON.parse(l.data.content).blocks[0].text)).toEqual(['Pt', 'note']);
  });

  it('keeps every label when no linked label was removed', () => {
    expect(removeLabelsOfDeletedBeads(labels, new Set(['k0']), { t_2_0: 'k0' })).toBe(labels);
  });
});

describe('addTextNodes', () => {
  // Three beads of one template with a plain carbon after each, as Ketcher used to insert.
  const ketData = {
    root: { nodes: [{ $ref: 'mol0' }] },
    mol0: {
      atoms: [
        { alias: 't_19_0' }, { label: 'C' }, { alias: 't_19_1' }, { label: 'C' }, { alias: 't_19_2' },
      ],
    },
  };
  const line = (pos, key, alias, text) => `${pos}#${key}#${alias}#${JSON.stringify({ blocks: [{ key, text }] })}`;

  beforeEach(() => {
    Object.keys(textNodeStruct).forEach((alias) => delete textNodeStruct[alias]);
  });

  it('links labels saved with global atom positions to the bead named in the line', async () => {
    // Before this format, the position was the global atom index (0, 2, 4), not the bead index.
    await addTextNodes([line(0, 'k0', 't_19_0', 'Pd'), line(2, 'k1', 't_19_1', 'Pt'), line(4, 'k2', 't_19_2', 'Rh')], {}, ketData);
    expect({ ...textNodeStruct }).toEqual({ t_19_0: 'k0', t_19_1: 'k1', t_19_2: 'k2' });
  });

  it('links labels saved with bead positions to the same beads', async () => {
    await addTextNodes([line(0, 'k0', 't_19_0', 'Pd'), line(1, 'k1', 't_19_1', 'Pt'), line(2, 'k2', 't_19_2', 'Rh')], {}, ketData);
    expect({ ...textNodeStruct }).toEqual({ t_19_0: 'k0', t_19_1: 'k1', t_19_2: 'k2' });
  });

  it('falls back to the position when the named bead is not on the canvas', async () => {
    await addTextNodes([line(1, 'k1', 't_19_7', 'Pt')], {}, ketData);
    expect({ ...textNodeStruct }).toEqual({ t_19_1: 'k1' });
  });

  it('links two labels that lost their beads to two different beads of the template', async () => {
    await addTextNodes([line(9, 'k7', 't_19_7', 'Pd'), line(10, 'k8', 't_19_8', 'Pt')], {}, ketData);
    expect({ ...textNodeStruct }).toEqual({ t_19_0: 'k7', t_19_1: 'k8' });
  });

  it('does not move a bead\'s label to a second line naming the same bead', async () => {
    await addTextNodes([line(0, 'k0', 't_19_0', 'Pd'), line(9, 'k9', 't_19_0', 'Pt')], {}, ketData);
    expect(textNodeStruct.t_19_0).toEqual('k0');
    expect(Object.values(textNodeStruct)).toContain('k9');
  });
});

describe('addTextNodes with KET 2.0 lines', () => {
  const ketData = {
    root: { nodes: [{ $ref: 'mol0' }] },
    mol0: { atoms: [{ alias: 't_19_0' }, { alias: 't_19_1' }] },
  };
  const ket2Line = (pos, alias, text) => `${pos}#${alias}#${JSON.stringify({ paragraphs: [{ parts: [{ text }] }] })}`;

  beforeEach(() => {
    Object.keys(textNodeStruct).forEach((alias) => delete textNodeStruct[alias]);
  });

  it('links each label to its bead and keeps its text', async () => {
    const nodes = await addTextNodes([ket2Line(0, 't_19_0', 'Pd'), ket2Line(1, 't_19_1', 'Pt #2')], {}, ketData);

    expect(Object.keys(textNodeStruct).sort()).toEqual(['t_19_0', 't_19_1']);
    const texts = nodes.map((node) => JSON.parse(node.data.content).blocks[0]);
    expect(texts.map((block) => block.text)).toEqual(['Pd', 'Pt #2']);
    expect(texts.map((block) => block.key)).toEqual([textNodeStruct.t_19_0, textNodeStruct.t_19_1]);
  });
});

describe('findLabelForAlias', () => {
  const labels = [label('k0', 'Pd'), label('k1', 'Pt')];

  it('returns the label linked to the bead', () => {
    const { content, textKey } = findLabelForAlias('t_2_1', { t_2_0: 'k0', t_2_1: 'k1' }, labels);
    expect(textKey).toEqual('k1');
    expect(JSON.parse(content).blocks[0].text).toEqual('Pt');
  });

  it('returns no label for a bead without one', () => {
    expect(findLabelForAlias('t_2_5', { t_2_0: 'k0' }, labels)).toEqual({ content: null, textKey: null });
  });
});
