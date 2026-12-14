/* global describe, it */
import expect from 'expect';

import Material from 'src/apps/mydb/elements/details/reactions/schemeTab/Material';

// gas_phase_data is a jsonb column the sample API writes as sent, so a gas product can carry it without
// turnover_frequency (or without its unit). "Add to description" builds this paragraph on a click.
describe('Material#createParagraph with incomplete records', () => {
  const gasProduct = (gasPhaseData) => ({
    gas_type: 'gas',
    decoupled: false,
    molecule_name_hash: { label: 'Hydrogen' },
    molecule: { iupac_name: 'hydrogen', sum_formular: 'H2' },
    amount_g: 0,
    amount_l: 0,
    amount_mol: 0.002,
    molarity_value: 0,
    equivalent: 0.5,
    gas_phase_data: gasPhaseData,
  });
  const paragraph = (material) => Material.prototype.createParagraph.call(
    { props: { materialGroup: 'products' } },
    material,
  );

  it('describes a gas product whose gas_phase_data has no turnover frequency', () => {
    expect(() => paragraph(gasProduct({ turnover_number: 3 }))).not.toThrow();
    expect(paragraph(gasProduct({ turnover_number: 3 }))).toContain('Hydrogen');
  });

  it('describes a gas product whose turnover frequency has no unit', () => {
    expect(() => paragraph(gasProduct({ turnover_frequency: { value: 2 } }))).not.toThrow();
  });

  it('describes a gas product without gas_phase_data', () => {
    expect(() => paragraph(gasProduct(null))).not.toThrow();
  });

  it('keeps the text for complete gas data', () => {
    const text = paragraph(gasProduct({
      turnover_number: 3, turnover_frequency: { value: 2, unit: 'TON/h' },
    }));
    expect(text).toEqual('Hydrogen (2.00 mmol, TON: 3.00, TOF: 2.00/h, 50%)');
  });
});
