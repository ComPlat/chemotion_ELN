import expect from 'expect';
import sinon from 'sinon';
import { describe, it, afterEach } from 'mocha';
import GenericDSsFetcher from 'src/fetchers/GenericDSsFetcher';
import {
  matchDatasetTemplate, datasetKlassFor, isDatasetMisTyped
} from 'src/utilities/DatasetTemplateMatch';

describe('DatasetTemplateMatch', () => {
  afterEach(() => sinon.restore());

  describe('matchDatasetTemplate', () => {
    it('resolves to the template the server matched', async () => {
      sinon.stub(GenericDSsFetcher, 'findTemplate')
        .resolves({ error: '', data: { id: 24, ols_term_id: 'CHMO:0000591' }, match_type: 'inferred' });

      expect(await matchDatasetTemplate('CHMO:1000001')).toEqual({ id: 24, olsTermId: 'CHMO:0000591' });
    });

    it('resolves to no template when the server has none for the term', async () => {
      sinon.stub(GenericDSsFetcher, 'findTemplate').resolves({ error: '', data: {}, info: 'No matching template' });

      expect(await matchDatasetTemplate('CHMO:1000002')).toEqual({ id: null });
    });

    it('asks the server once per term', async () => {
      const find = sinon.stub(GenericDSsFetcher, 'findTemplate').resolves({ data: { id: 1, ols_term_id: 'X' } });

      await matchDatasetTemplate('CHMO:1000003');
      await matchDatasetTemplate('CHMO:1000003');

      expect(find.callCount).toBe(1);
    });

    it('resolves to null on a failed request or server error, and asks again next time', async () => {
      const find = sinon.stub(GenericDSsFetcher, 'findTemplate');
      find.onFirstCall().resolves(undefined);
      find.onSecondCall().resolves({ error: 'Internal Server Error' });

      expect(await matchDatasetTemplate('CHMO:1000004')).toBeNull();
      expect(await matchDatasetTemplate('CHMO:1000004')).toBeNull();
      expect(find.callCount).toBe(2);
    });

    it('resolves to null on a reply that is not an object or a rejected request, and asks again', async () => {
      const find = sinon.stub(GenericDSsFetcher, 'findTemplate');
      find.onFirstCall().resolves('Bad Gateway');
      find.onSecondCall().rejects(new Error('network'));

      expect(await matchDatasetTemplate('CHMO:1000005')).toBeNull();
      expect(await matchDatasetTemplate('CHMO:1000005')).toBeNull();
      expect(find.callCount).toBe(2);
    });

    it('does not ask for a blank term', async () => {
      const find = sinon.stub(GenericDSsFetcher, 'findTemplate');

      expect(await matchDatasetTemplate('')).toEqual({ id: null });
      expect(find.called).toBe(false);
    });
  });

  describe('datasetKlassFor', () => {
    const nmr = { id: 24, ols_term_id: 'CHMO:0000591' };
    const ir = { id: 3, ols_term_id: 'CHMO:0000630' };
    const klasses = [ir, nmr];

    it('takes the matched template', () => {
      expect(datasetKlassFor(klasses, 'CHMO:0000593', { id: 24, olsTermId: 'CHMO:0000591' })).toBe(nmr);
    });

    it('takes no template when none matches', () => {
      expect(datasetKlassFor(klasses, 'CHMO:0000630', { id: null })).toEqual({});
    });

    it("takes the exact term's template while the match is unknown", () => {
      expect(datasetKlassFor(klasses, 'CHMO:0000630', undefined)).toBe(ir);
      expect(datasetKlassFor(klasses, 'CHMO:0000630', null)).toBe(ir);
      expect(datasetKlassFor(klasses, 'CHMO:0000593', null)).toEqual({});
    });

    it("takes the exact term's template when the matched one is not among the active ones", () => {
      expect(datasetKlassFor(klasses, 'CHMO:0000630', { id: 99, olsTermId: 'CHMO:0000591' })).toBe(ir);
    });
  });

  describe('isDatasetMisTyped', () => {
    const onNmr = { klass_ols: 'CHMO:0000591' };
    const toNmr = { id: 24, olsTermId: 'CHMO:0000591' };

    it('is false on the template the kind is matched to', () => {
      expect(isDatasetMisTyped(onNmr, 'CHMO:0000593', toNmr)).toBe(false);
    });

    it("is false on the term's own template, even when the kind is matched elsewhere", () => {
      expect(isDatasetMisTyped({ klass_ols: 'CHMO:0000593' }, 'CHMO:0000593', toNmr)).toBe(false);
    });

    it('is true on a template that is neither', () => {
      expect(isDatasetMisTyped({ klass_ols: 'CHMO:0000630' }, 'CHMO:0000593', toNmr)).toBe(true);
      expect(isDatasetMisTyped(onNmr, 'CHMO:0000630', { id: null })).toBe(true);
    });

    it('waits for the match, and compares terms only without one', () => {
      expect(isDatasetMisTyped(onNmr, 'CHMO:0000593', undefined)).toBe(false);
      expect(isDatasetMisTyped(onNmr, 'CHMO:0000593', null)).toBe(true);
    });

    it('is false without a dataset', () => {
      expect(isDatasetMisTyped(null, 'CHMO:0000593', toNmr)).toBe(false);
    });
  });
});
