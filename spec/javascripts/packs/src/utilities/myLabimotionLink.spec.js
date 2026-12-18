import expect from 'expect';
import { describe, it } from 'mocha';
import sinon from 'sinon';

import { readMyLabimotionLink, clearMyLabimotionLink } from 'src/utilities/myLabimotionLink';

describe('myLabimotionLink', () => {
  describe('readMyLabimotionLink', () => {
    it('reads the page and the template to fine-tune', () => {
      expect(readMyLabimotionLink('?labimotion=designer-elements&fine_tune=u-1'))
        .toEqual({ page: 'designer-elements', fineTune: 'u-1' });
    });

    it('reads a page without a template', () => {
      expect(readMyLabimotionLink('?labimotion=ai-model')).toEqual({ page: 'ai-model', fineTune: null });
    });

    it('reads nothing from an address that names no page', () => {
      expect(readMyLabimotionLink('?fine_tune=u-1')).toBeNull();
      expect(readMyLabimotionLink('')).toBeNull();
    });
  });

  describe('clearMyLabimotionLink', () => {
    const history = () => ({ state: { at: 1 }, replaceState: sinon.spy() });

    it('takes the link out and keeps the rest of the address', () => {
      const hist = history();
      clearMyLabimotionLink(
        { pathname: '/mydb', search: '?x=1&labimotion=designer-elements&fine_tune=u-1', hash: '#top' },
        hist,
      );

      expect(hist.replaceState.calledOnceWith({ at: 1 }, '', '/mydb?x=1#top')).toBe(true);
    });

    it('leaves an address without a link alone', () => {
      const hist = history();
      clearMyLabimotionLink({ pathname: '/mydb', search: '?fine_tune=u-1', hash: '' }, hist);

      expect(hist.replaceState.called).toBe(false);
    });
  });
});
