/* global describe, beforeEach, afterEach, it */
import expect from 'expect';
import sinon from 'sinon';
import Sample from 'src/models/Sample';
import Component from 'src/models/Component';
import ComponentStore from 'src/stores/alt/stores/ComponentStore';
import SampleDetailsComponents from 'src/apps/mydb/elements/details/samples/propertiesTab/SampleDetailsComponents';
import SampleForm from 'src/apps/mydb/elements/details/samples/propertiesTab/SampleForm';

describe('SampleDetailsComponents ratio and purity changes', () => {
  let sample;
  let reference;
  let component;
  let instance;
  let onChange;

  beforeEach(() => {
    sinon.stub(ComponentStore, 'getState').returns({ lockedComponents: [] });
    sample = new Sample({
      sample_type: 'Mixture',
      sample_details: { total_mixture_volume_l: 0 },
      solvent: [],
      density: 0,
    });
    reference = new Component({
      parent_id: sample.id,
      material_group: 'solid',
      reference: true,
      purity: 1,
      molecule: { molecular_weight: 114.18876 },
      amount_mol: 0.001,
      amount_g: 0.11418876,
      equivalent: 1,
    });
    component = new Component({
      parent_id: sample.id,
      material_group: 'solid',
      reference: false,
      purity: 1,
      molecule: { molecular_weight: 114.18876 },
      amount_mol: 0,
      amount_g: 0,
      equivalent: 0,
    });
    sample.components = [reference, component];
    sample.calculateTotalMixtureMass();
    onChange = sinon.spy();
    instance = new SampleDetailsComponents({ sample, onChange });
  });

  afterEach(() => {
    sinon.restore();
  });

  it('updates the stored and displayed total to 342.56628 mg for a 1:2 solid mixture', () => {
    instance.onChangeComponent({
      type: 'ratioChanged', sampleID: component.id, newRatio: 2, materialGroup: 'solid',
    });

    expect(reference.amount_mol).toBe(0.001);
    expect(component.amount_mol).toBe(0.002);
    expect(component.amount_g).toBeCloseTo(0.22837752, 8);
    expect(sample.total_mixture_mass_g).toBeCloseTo(0.34256628, 8);
    expect(sample.amount_g).toBeCloseTo(0.34256628, 8);
    expect(component.component_properties.relative_molecular_weight).toBeCloseTo(171.28314, 5);
    expect(onChange.calledOnceWithExactly(sample)).toBe(true);

    const form = new SampleForm({ sample });
    const massInput = form.totalMixtureMass().props.children;
    expect(massInput.props.value * 1000).toBeCloseTo(342.56628, 5);
  });

  it('keeps 10 mL and calculates concentration through consecutive solid ratio edits without solvent', () => {
    sample.setTotalMixtureVolume(0.01);
    const form = new SampleForm({ sample });

    [1, 2].forEach((ratio) => {
      instance.onChangeComponent({
        type: 'ratioChanged', sampleID: component.id, newRatio: ratio, materialGroup: 'solid',
      });

      const expectedMass = 10 + 0.11418876 * (1 + ratio);
      expect(sample.amount_l).toBeCloseTo(0.01, 8);
      expect(form.totalMixtureVolume(sample).props.value).toBeCloseTo(0.01, 8);
      expect(sample.total_mixture_volume_l).toBeCloseTo(0.01, 8);
      expect(sample.total_mixture_mass_g).toBeCloseTo(expectedMass, 8);
      expect(sample.amount_g).toBeCloseTo(expectedMass, 8);
      expect(sample.density).toBeCloseTo(expectedMass / 10, 8);
      expect(reference.amount_mol).toBe(0.001);
      expect(component.amount_mol).toBeCloseTo(0.001 * ratio, 8);
      expect(component.concn).toBeCloseTo(0.1 * ratio, 8);
    });
  });

  [0, 0.01].forEach((totalVolume) => {
    it(`refreshes totals after an unlocked solid purity change with ${totalVolume} L total volume`, () => {
      instance.onChangeComponent({
        type: 'ratioChanged', sampleID: component.id, newRatio: 1, materialGroup: 'solid',
      });
      sample.setTotalMixtureVolume(totalVolume);
      onChange.resetHistory();

      instance.onChangeComponent({
        type: 'purityChanged', sampleID: component.id, amount: { value: 0.5 }, materialGroup: 'solid',
      });

      const expectedMass = totalVolume * 1000 + 0.34256628;
      expect(component.purity).toBe(0.5);
      expect(component.amount_g).toBeCloseTo(0.22837752, 8);
      expect(component.amount_mol).toBe(0.001);
      expect(component.equivalent).toBe(1);
      expect(reference.amount_g).toBeCloseTo(0.11418876, 8);
      expect(reference.amount_mol).toBe(0.001);
      expect(sample.total_mixture_mass_g).toBeCloseTo(expectedMass, 8);
      expect(sample.amount_g).toBeCloseTo(expectedMass, 8);
      expect(sample.amount_l).toBeCloseTo(totalVolume, 8);
      expect(sample.density).toBeCloseTo(totalVolume > 0 ? expectedMass / (totalVolume * 1000) : 0, 8);
      expect(reference.component_properties.relative_molecular_weight).toBeCloseTo(expectedMass / 0.001, 5);
      expect(component.component_properties.relative_molecular_weight).toBeCloseTo(expectedMass / 0.001, 5);
      const form = new SampleForm({ sample });
      expect(form.totalMixtureMass().props.children.props.value).toBeCloseTo(expectedMass, 8);
      expect(form.totalMixtureVolume(sample).props.value).toBeCloseTo(totalVolume, 8);
      sinon.assert.calledOnceWithExactly(onChange, sample);
    });
  });

  [false, true].forEach((editReference) => {
    it(`preserves locked solid masses when editing ${editReference ? 'reference' : 'non-reference'} purity`, () => {
      instance.onChangeComponent({
        type: 'ratioChanged', sampleID: component.id, newRatio: 1, materialGroup: 'solid',
      });
      ComponentStore.getState.returns({
        lockedComponents: [], lockAmountColumnSolidsBySample: { [sample.id]: true },
      });
      const target = editReference ? reference : component;
      const other = editReference ? component : reference;

      instance.onChangeComponent({
        type: 'purityChanged', sampleID: target.id, amount: { value: 0.5 }, materialGroup: 'solid',
      });

      expect(target.amount_g).toBeCloseTo(0.11418876, 8);
      expect(other.amount_g).toBeCloseTo(0.11418876, 8);
      expect(target.amount_mol).toBeCloseTo(0.0005, 8);
      expect(other.amount_mol).toBeCloseTo(0.001, 8);
      expect(reference.equivalent).toBe(1);
      expect(component.equivalent).toBeCloseTo(editReference ? 2 : 0.5, 8);
      expect(sample.total_mixture_mass_g).toBeCloseTo(0.22837752, 8);
      expect(target.component_properties.relative_molecular_weight).toBeCloseTo(456.75504, 5);
      expect(other.component_properties.relative_molecular_weight).toBeCloseTo(228.37752, 5);
    });
  });

  it('includes the updated liquid mass and solvent mass once when total volume is zero', () => {
    component.material_group = 'liquid';
    component.molecule = { molecular_weight: 100 };
    component.density = 0.8;
    sample.solvent = [{ amount_l: 0.002, density: 1.2 }];
    sample.calculateTotalMixtureMass();

    instance.onChangeComponent({
      type: 'ratioChanged', sampleID: component.id, newRatio: 2, materialGroup: 'liquid',
    });

    expect(component.amount_mol).toBe(0.002);
    expect(component.amount_l).toBeCloseTo(0.00025, 8); // 0.2 g / 0.8 g/mL = 0.25 mL
    expect(sample.total_mixture_mass_g).toBeCloseTo(0.11418876 + 0.2 + 2.4, 8);
    expect(sample.solvent[0].amount_l).toBe(0.002);
  });

  it('preserves locked concentration and uses the updated total volume for mass and density', () => {
    ComponentStore.getState.returns({ lockedComponents: [component.id] });
    component.concn = 0.1;
    sample.solvent = [{ amount_l: 0.01 }];
    sample.sample_details.total_mixture_volume_l = 0.01;
    sample.calculateTotalMixtureMass();

    instance.onChangeComponent({
      type: 'ratioChanged', sampleID: component.id, newRatio: 2, materialGroup: 'solid',
    });

    expect(component.concn).toBe(0.1);
    expect(component.amount_mol).toBeCloseTo(0.002, 8);
    expect(reference.amount_mol).toBe(0.001);
    expect(sample.total_mixture_volume_l).toBeCloseTo(0.02, 8);
    // 20 mL at the default 1 g/mL, plus both solid masses; do not also add solvent mass.
    expect(sample.total_mixture_mass_g).toBeCloseTo(20.34256628, 8);
    expect(sample.amount_g).toBeCloseTo(20.34256628, 8);
    expect(sample.amount_l).toBeCloseTo(0.02, 8);
    expect(sample.density).toBeCloseTo(20.34256628 / 20, 8);
  });
});
