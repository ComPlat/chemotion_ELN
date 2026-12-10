/* global describe, it */
import expect from 'expect';
import { prismQcs } from 'src/apps/mydb/elements/details/samples/qcTab/utils/qcs';
import { evaluateMs } from 'src/apps/mydb/elements/details/samples/qcTab/utils/ms';
import { formatQV } from 'src/apps/mydb/elements/details/samples/qcTab/components/helper/nmr';

// ContainerEntity leaves content out of an analysis without stored content, the API stores a root container as sent
// (it can lack the analyses container), and a sample without molecule has no exact molecular weight.
describe('QC tab with incomplete records', () => {
  const infer = { result: { files: [] } };

  it('collects no analyses of a sample whose root container has no analyses container', () => {
    expect(() => prismQcs({ container: { children: [] } }, infer)).not.toThrow();
    expect(() => prismQcs({ container: null }, infer)).not.toThrow();
  });

  it('collects an analysis without content', () => {
    const sample = {
      container: { children: [{ children: [{ extended_metadata: { kind: 'MS (MS)' }, children: [] }] }] },
    };
    expect(() => prismQcs(sample, infer)).not.toThrow();
  });

  it('checks the mass of a sample without exact molecular weight', () => {
    expect(() => evaluateMs({ ops: [{ insert: 'm/z 100' }] }, { molecule_exact_molecular_weight: null }))
      .not.toThrow();
  });

  it('formats empty or missing ops', () => {
    expect(formatQV([])).toEqual([]);
    expect(formatQV(undefined)).toEqual([]);
  });
});
