import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import MofDetails from 'src/components/mof/MofDetails';

configure({ adapter: new Adapter() });

describe('MofDetails', () => {
  let mof;
  let onChange;
  let wrapper;

  beforeEach(() => {
    mof = {
      mofid: 'C MOFid-v1.pcu.cat0.mofidwrapper0.1.0;structure',
      mofkey: 'Cu.X.MOFkey-v1.pcu',
      fragments: [{
        smiles: 'C', iupac: 'Methane', inchikey: 'METHANE-KEY',
        type_function: 'node', ratio: null, comment: '',
      }],
      format_id: 'MOFid-v1',
      format_key: 'MOFkey-v1',
      topology: 'pcu',
      cat: 'cat0',
    };
    onChange = sinon.spy();
    wrapper = shallow(<MofDetails mof={mof} onChange={onChange} />);
  });

  afterEach(() => {
    wrapper.unmount();
    sinon.restore();
  });

  it('does not duplicate the identifiers displayed in the sample identifiers section', () => {
    const labels = wrapper.find('FormLabel').map((label) => label.text());
    expect(labels).not.toContain('MOF identifier');
    expect(labels).not.toContain('MOF key');
    expect(labels).not.toContain('CCDC No');
  });

  it('hides the surface fields by default and shows them when enabled by the sample form', () => {
    expect(wrapper.find('[name="mofSubstrate"]').exists()).toEqual(false);
    expect(wrapper.find('[name="mofCoating"]').exists()).toEqual(false);
    expect(wrapper.find('FormLabel').someWhere((label) => label.text() === 'dimensions')).toEqual(false);

    wrapper.setProps({ mof: { ...mof, filename: 'framework.cif', surface_coated: true } });

    expect(wrapper.find('[name="mofSubstrate"]').exists()).toEqual(true);
    expect(wrapper.find('[name="mofCoating"]').exists()).toEqual(true);
    expect(wrapper.find('[name="mofSubstrate"]').prop('isDisabled')).toBe(false);
    expect(wrapper.find('[name="mofCoating"]').prop('isDisabled')).toBe(false);
    expect(wrapper.find('FormLabel').someWhere((label) => label.text() === 'dimensions')).toEqual(true);
    wrapper.find('[name="mofSubstrate"]').simulate('change', { value: 'Glass' });
    expect(onChange.firstCall.args[0]).toMatchObject({ substrate: 'Glass', mofid: mof.mofid });
  });

  it('retains the surface values when unchecked and restores them when checked again', () => {
    const surface = { substrate: 'Glass', coating: 'Gold', dimensions: '2 x 3 mm' };
    wrapper.setProps({ mof: { ...mof, ...surface, surface_coated: true } });
    wrapper.setProps({ mof: { ...mof, ...surface, surface_coated: false } });
    expect(wrapper.find('[name="mofSubstrate"]').exists()).toEqual(false);
    expect(wrapper.find('[name="mofCoating"]').exists()).toEqual(false);

    wrapper.setProps({ mof: { ...mof, ...surface, surface_coated: true } });
    expect(wrapper.find('[name="mofSubstrate"]').prop('value').value).toEqual(surface.substrate);
    expect(wrapper.find('[name="mofCoating"]').prop('value').value).toEqual(surface.coating);
    sinon.assert.notCalled(onChange);
  });

  ['substrate', 'coating', 'dimensions'].forEach((field) => {
    it(`shows existing ${field} data when the saved MOF has no checkbox setting`, () => {
      wrapper.setProps({ mof: { ...mof, [field]: 'Existing value' } });
      expect(wrapper.find('[name="mofSubstrate"]').exists()).toEqual(true);
    });
  });

  it('honors an explicitly unchecked setting even when surface values are stored', () => {
    wrapper.setProps({ mof: { ...mof, substrate: 'Glass', surface_coated: false } });
    expect(wrapper.find('[name="mofSubstrate"]').exists()).toEqual(false);
  });

  it('disables surface inputs for a read-only sample', () => {
    wrapper.setProps({ disabled: true, mof: { ...mof, surface_coated: true } });
    expect(wrapper.find('[name="mofSubstrate"]').prop('isDisabled')).toEqual(true);
    expect(wrapper.find('[name="mofCoating"]').prop('isDisabled')).toEqual(true);
  });

  it('keeps only the format fields permanently read-only using standard form controls', () => {
    [['mofFormatId', 'MOFid-v1'], ['mofFormatKey', 'MOFkey-v1']].forEach(([id, value]) => {
      const field = wrapper.find(`[controlId="${id}"]`).find('FormControl');
      expect(field.prop('value')).toBe(value);
      expect(field.prop('disabled')).toBe(true);
      expect(field.prop('readOnly')).toBe(true);
      expect(field.prop('onChange')).toBeUndefined();
    });
    expect(wrapper.find('[name="mofTopology"]').prop('value')).toEqual({ value: 'pcu', label: 'pcu' });
    expect(wrapper.find('[name="mofCatenation"]').prop('value')).toEqual({ value: 'cat0', label: 'cat0' });
    sinon.assert.notCalled(onChange);
  });

  it('offers all supplied topology codes even before a topology is selected', () => {
    wrapper.setProps({ mof: { ...mof, topology: '' } });
    const options = wrapper.find('[name="mofTopology"]').prop('options');
    expect(options.map((option) => option.value)).toEqual([
      'pcu', 'fcu', 'bcu', 'dia', 'sod', 'rho', 'rtl', 'pts', 'sql', 'hcb', 'kgm', 'fes', 'lon', 'nbo',
      'acs', 'tbo', 'ith', 'srs', 'nbo-a', 'rtl-a', 'pts-a', 'mtn', 'zeo', 'bnn', 'qtz', 'utp', 'cds', 'ths', 'sod-a',
    ]);
    expect(options.every((option) => option.label === option.value)).toBe(true);
    sinon.assert.notCalled(onChange);
  });

  it('updates the descriptive text when selecting a topology without storing the description', () => {
    expect(wrapper.find('#mofTopologyDescription').text())
      .toBe('pcu: Primitive cubic net; commonly represented by 6-connected nodes.');
    wrapper.find('[name="mofTopology"]').simulate('change', { value: 'dia', label: 'dia' });
    const updated = onChange.firstCall.args[0];
    expect(updated).toEqual({
      ...mof, topology: 'dia', mofid: 'C MOFid-v1.dia.cat0;structure', mofkey: 'Cu.X.MOFkey-v1.dia',
    });
    wrapper.setProps({ mof: updated });
    expect(wrapper.find('#mofTopologyDescription').text()).toBe('dia: Diamond-like 4-connected network.');
    expect(wrapper.find('[name="mofTopology"]').prop('aria-describedby')).toBe('mofTopologyDescription');
  });

  it('removes the description when clearing the topology', () => {
    wrapper.find('[name="mofTopology"]').simulate('change', null);
    wrapper.setProps({ mof: onChange.firstCall.args[0] });
    expect(wrapper.find('#mofTopologyDescription').exists()).toBe(false);
    expect(wrapper.find('[name="mofTopology"]').prop('aria-describedby')).toBeUndefined();
  });

  it('displays existing unlisted topology codes without showing a stale description', () => {
    wrapper.setProps({ mof: { ...mof, topology: 'custom-net' } });
    expect(wrapper.find('[name="mofTopology"]').prop('value')).toEqual({ value: 'custom-net', label: 'custom-net' });
    expect(wrapper.find('#mofTopologyDescription').exists()).toBe(false);
    sinon.assert.notCalled(onChange);
  });

  it('shows descriptions for extracted CIF codes and read-only samples without changing the saved MOF', () => {
    wrapper.setProps({ disabled: true, mof: { ...mof, topology: 'tbo', filename: 'framework.cif' } });
    expect(wrapper.find('[name="mofTopology"]').prop('isDisabled')).toBe(true);
    expect(wrapper.find('[name="mofCatenation"]').prop('isDisabled')).toBe(true);
    expect(wrapper.find('#mofTopologyDescription').text())
      .toBe('tbo: Truncated-bipyramidal / cubic-type network (topology label).');
    sinon.assert.notCalled(onChange);
  });

  [
    ['mofTopology', 'topology', 'tbo', 'C MOFid-v1.tbo.cat0'],
    ['mofCatenation', 'cat', 'cat2', 'C MOFid-v1.pcu.cat2'],
  ].forEach(([name, field, value, mofid]) => {
    it(`allows editing ${field} while preserving format fields and fragments`, () => {
      expect(wrapper.find(`[name="${name}"]`).prop('isDisabled')).toBe(false);
      wrapper.find(`[name="${name}"]`).simulate('change', { value });
      expect(onChange.firstCall.args[0]).toEqual({
        ...mof, [field]: value, mofid: `${mofid};structure`,
        mofkey: field === 'topology' ? 'Cu.X.MOFkey-v1.tbo' : mof.mofkey,
      });
      expect(mof[field]).toBe(field === 'topology' ? 'pcu' : 'cat0');
    });

    it(`allows clearing ${field}`, () => {
      wrapper.find(`[name="${name}"]`).simulate('change', null);
      expect(onChange.firstCall.args[0]).toMatchObject({
        [field]: '', format_id: mof.format_id, format_key: mof.format_key, fragments: mof.fragments,
        mofkey: field === 'topology' ? '' : mof.mofkey,
      });
      expect(onChange.firstCall.args[0].mofid).toMatch(/;structure$/);
      wrapper.setProps({ mof: onChange.firstCall.args[0] });
      expect(wrapper.find(`[name="${name}"]`).prop('value')).toBe(null);
    });
  });

  it('allows topology and catenation selection for a CIF result', () => {
    wrapper.setProps({ mof: { ...mof, filename: 'framework.cif' } });
    expect(wrapper.find('[name="mofTopology"]').prop('isDisabled')).toBe(false);
    expect(wrapper.find('[name="mofCatenation"]').prop('isDisabled')).toBe(false);
    expect(wrapper.find('[name="mofTopology"]').prop('value').value).toBe(mof.topology);
    expect(wrapper.find('[name="mofCatenation"]').prop('value').value).toBe(mof.cat);
    sinon.assert.notCalled(onChange);
  });

  it('updates CIF catenation and MOFid while preserving the MOFkey and topology description', () => {
    wrapper.setProps({ mof: { ...mof, filename: 'framework.cif' } });
    expect(wrapper.find('[name="mofCatenation"]').prop('options').map((option) => option.value))
      .toEqual(['cat0', 'cat1', 'cat2', 'cat3']);
    wrapper.find('[name="mofCatenation"]').simulate('change', { value: 'cat2', label: 'cat2' });
    const updated = onChange.firstCall.args[0];
    expect(updated).toEqual({
      ...mof, filename: 'framework.cif', cat: 'cat2', mofid: 'C MOFid-v1.pcu.cat2;structure',
    });
    wrapper.setProps({ mof: updated });
    expect(wrapper.find('[name="mofCatenation"]').prop('value').value).toBe('cat2');
    expect(wrapper.find('#mofTopologyDescription').text())
      .toBe('pcu: Primitive cubic net; commonly represented by 6-connected nodes.');
  });

  it('updates the description and identifiers when correcting a CIF topology', () => {
    wrapper.setProps({ mof: { ...mof, filename: 'framework.cif' } });
    wrapper.find('[name="mofTopology"]').simulate('change', { value: 'fcu', label: 'fcu' });
    const updated = onChange.firstCall.args[0];
    expect(updated).toEqual({
      ...mof, filename: 'framework.cif', topology: 'fcu', mofid: 'C MOFid-v1.fcu.cat0;structure',
      mofkey: 'Cu.X.MOFkey-v1.fcu',
    });
    wrapper.setProps({ mof: updated });
    expect(wrapper.find('#mofTopologyDescription').text())
      .toBe('fcu: Face-centred cubic net; commonly represented by 12-connected nodes.');
  });

  it('disables the topology and catenation dropdowns for a read-only sample', () => {
    wrapper.setProps({ disabled: true });
    ['mofTopology', 'mofCatenation'].forEach((name) => {
      expect(wrapper.find(`[name="${name}"]`).prop('isDisabled')).toBe(true);
    });
  });

  it('shows unknown ratios as empty and preserves zero', () => {
    expect(wrapper.find('[aria-label="Fragment ratio"]').prop('value')).toEqual('');
    wrapper.setProps({ mof: { ...mof, fragments: [{ smiles: 'C', ratio: 0 }] } });
    expect(wrapper.find('[aria-label="Fragment ratio"]').prop('value')).toEqual(0);
  });

  it('stores a cleared ratio as unknown without changing the MOFid', () => {
    wrapper.find('[aria-label="Fragment ratio"]').simulate('change', { target: { value: '' } });
    expect(onChange.firstCall.args[0].fragments[0].ratio).toEqual(null);
    expect(onChange.firstCall.args[0].mofid).toEqual(mof.mofid);
  });

  it('accepts fractional ratios above one', () => {
    wrapper.find('[aria-label="Fragment ratio"]').simulate('change', { target: { value: '6.25' } });
    expect(onChange.firstCall.args[0].fragments[0].ratio).toEqual(6.25);
  });

  const toggleColumn = (label) => wrapper.find('Button')
    .filterWhere((node) => node.text() === label).simulate('click');

  it('has no fragment add/remove controls or actions column', () => {
    expect(wrapper.find('[aria-label="Add fragment"]').exists()).toBe(false);
    expect(wrapper.find('[aria-label="Remove fragment"]').exists()).toBe(false);
    expect(wrapper.find('.mof-fragments-table th[aria-label="Actions"]').exists()).toBe(false);
  });

  it('displays extracted identifiers as plain text with only metadata inputs', () => {
    toggleColumn('SMILES');
    toggleColumn('InChIKey');
    toggleColumn('Comment');
    const cells = wrapper.find('.mof-fragments-table tbody tr').first().find('td');
    [[2, 'C'], [3, 'METHANE-KEY'], [4, 'Methane']].forEach(([index, value]) => {
      expect(cells.at(index).text()).toBe(value);
      expect(cells.at(index).prop('children')).toBe(value);
    });
    const inputs = wrapper.find('.mof-fragments-table').find('FormControl');
    expect(inputs.map((input) => input.prop('aria-label'))).toEqual([
      'Fragment type/function', 'Fragment ratio', 'Fragment comment',
    ]);
    sinon.assert.notCalled(onChange);
  });

  it('edits only fragment metadata while preserving structural values and the other rows', () => {
    const original = {
      ...mof, filename: 'framework.cif', fragments: [...mof.fragments, { smiles: '[Cu]', iupac: 'Copper' }],
    };
    wrapper.setProps({ mof: original });
    toggleColumn('Comment');
    [
      ['Fragment type/function', 'linker'],
      ['Fragment ratio', '6.25'],
      ['Fragment comment', 'Checked against CIF'],
    ].forEach(([label, value]) => {
      wrapper.find(`[aria-label="${label}"]`).first().simulate('change', { target: { value } });
      wrapper.setProps({ mof: onChange.lastCall.args[0] });
    });
    const updated = onChange.lastCall.args[0];
    expect(updated.mofid).toBe(original.mofid);
    expect(updated.mofkey).toBe(original.mofkey);
    expect(updated.fragments).toEqual([
      { ...original.fragments[0], type_function: 'linker', ratio: 6.25, comment: 'Checked against CIF' },
      original.fragments[1],
    ]);
    expect(original.fragments[0].type_function).toBe('node');
  });

  it('prevents all fragment metadata edits for a read-only sample', () => {
    wrapper.setProps({ disabled: true });
    toggleColumn('Comment');
    ['Fragment type/function', 'Fragment ratio', 'Fragment comment'].forEach((label) => {
      const input = wrapper.find(`[aria-label="${label}"]`);
      expect(input.prop('disabled')).toBe(true);
      input.simulate('change', { target: { value: '2' } });
    });
    sinon.assert.notCalled(onChange);
  });

  it('explains that fragments come from the CIF and spans all visible columns when empty', () => {
    wrapper.setProps({ mof: { ...mof, fragments: [] } });
    ['SMILES', 'InChIKey', 'Comment'].forEach(toggleColumn);
    const table = wrapper.find('.mof-fragments-table');
    expect(table.find('tbody td').prop('colSpan')).toBe(table.find('thead th').length);
    expect(table.text()).toContain('Fragments are populated from the CIF.');
    expect(table.text()).not.toContain('Use the + button');
  });
});
