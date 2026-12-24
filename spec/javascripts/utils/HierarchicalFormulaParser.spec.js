import { describe, it } from 'mocha';
import assert from 'assert';

import { getMaterialTypeSync } from '../../../app/javascript/src/utilities/hierarchicalFormulaParser';

const shapesJson = {
  basic: [{
    label: 'Active Phase',
    subTabs: [{
      label: 'Single-compound active phase',
      shapes: [{ template_id: 1 }],
    }, {
      label: 'Multi-compound active phase',
      shapes: [{ template_id: 9 }],
    }],
  }, {
    label: 'Support',
    subTabs: [{
      label: 'Single phase support',
      shapes: [{ template_id: 70 }],
    }],
  }, {
    label: 'Promoter',
    subTabs: [{
      label: 'Promoter',
      shapes: [{ template_id: 61 }],
    }],
  }, {
    label: 'Body',
    subTabs: [{
      label: 'Porous body',
      shapes: [{ template_id: 93 }],
    }],
  }],
};

describe('getMaterialTypeSync', () => {
  it('returns the short type and sub-tab label', () => {
    assert.deepStrictEqual(
      getMaterialTypeSync(1, shapesJson),
      { type: 'Active Phase', subType: 'Single-compound active phase' },
    );
    assert.deepStrictEqual(
      getMaterialTypeSync(9, shapesJson),
      { type: 'Active Phase', subType: 'Multi-compound active phase' },
    );
    assert.deepStrictEqual(
      getMaterialTypeSync(70, shapesJson),
      { type: 'Support', subType: 'Single phase support' },
    );
  });

  it('returns Unknown for missing IDs', () => {
    assert.deepStrictEqual(getMaterialTypeSync(9999, shapesJson), {
      type: 'Unknown',
      subType: 'Unknown',
    });
  });
});

describe('getMaterialTypeSync with the shipped surfaceChemistryShapes.json', () => {
  // eslint-disable-next-line global-require
  const realShapes = require('../../../public/json/surfaceChemistryShapes.json');
  const roleOf = (templateId) => {
    const { type, subType } = getMaterialTypeSync(templateId, realShapes);
    return [type, subType.trim()];
  };

  it('knows the active phase sub-types in both icon sets', () => {
    assert.deepStrictEqual(roleOf(1), ['Active Phase', 'Single-compound active phase']);
    assert.deepStrictEqual(roleOf(9), ['Active Phase', 'Multi-compound active phase']);
    assert.deepStrictEqual(roleOf(16), ['Active Phase', 'Multi-compound active phase']);
  });

  it('treats both spellings of the promoter tab as Promoter', () => {
    assert.deepStrictEqual(roleOf(61), ['Promoter', 'Promotors']);
    assert.deepStrictEqual(roleOf(23), ['Promoter', 'Promoter']);
  });

  it('knows supports and bodies', () => {
    assert.deepStrictEqual(roleOf(70), ['Support', 'Single phase support']);
    assert.deepStrictEqual(roleOf(86), ['Support', 'Surface modified support']);
    assert.deepStrictEqual(roleOf(93), ['Body', 'Porous body']);
  });
});
