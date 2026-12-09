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
      fragments: [{
        smiles: 'C', iupac: 'Methane', inchikey: 'METHANE-KEY',
        type_function: 'node', ratio: null, comment: '',
      }],
      format_id: 'MOFid-v1',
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

  it('hides the surface fields by default and shows them when checked', () => {
    expect(wrapper.find('[name="mofSurfaceCoated"]').prop('checked')).toEqual(false);
    expect(wrapper.find('[name="mofSubstrate"]').exists()).toEqual(false);
    expect(wrapper.find('[name="mofCoating"]').exists()).toEqual(false);
    expect(wrapper.find('FormLabel').someWhere((label) => label.text() === 'dimensions')).toEqual(false);

    wrapper.find('[name="mofSurfaceCoated"]').simulate('change', { target: { checked: true } });
    wrapper.setProps({ mof: onChange.firstCall.args[0] });

    expect(wrapper.find('[name="mofSurfaceCoated"]').prop('checked')).toEqual(true);
    expect(wrapper.find('[name="mofSubstrate"]').exists()).toEqual(true);
    expect(wrapper.find('[name="mofCoating"]').exists()).toEqual(true);
    expect(wrapper.find('FormLabel').someWhere((label) => label.text() === 'dimensions')).toEqual(true);
    expect(onChange.firstCall.args[0].mofid).toEqual(mof.mofid);
  });

  it('retains the surface values when unchecked and restores them when checked again', () => {
    const surface = { substrate: 'Glass', coating: 'Gold', dimensions: '2 x 3 mm' };
    wrapper.setProps({ mof: { ...mof, ...surface, surface_coated: true } });
    wrapper.find('[name="mofSurfaceCoated"]').simulate('change', { target: { checked: false } });
    const unchecked = onChange.firstCall.args[0];
    expect(unchecked).toMatchObject({ ...surface, surface_coated: false, mofid: mof.mofid });
    wrapper.setProps({ mof: unchecked });
    expect(wrapper.find('[name="mofSubstrate"]').exists()).toEqual(false);
    expect(wrapper.find('[name="mofCoating"]').exists()).toEqual(false);

    wrapper.find('[name="mofSurfaceCoated"]').simulate('change', { target: { checked: true } });
    wrapper.setProps({ mof: onChange.secondCall.args[0] });
    expect(wrapper.find('[name="mofSubstrate"]').prop('value').value).toEqual(surface.substrate);
    expect(wrapper.find('[name="mofCoating"]').prop('value').value).toEqual(surface.coating);
    expect(onChange.secondCall.args[0].dimensions).toEqual(surface.dimensions);
  });

  ['substrate', 'coating', 'dimensions'].forEach((field) => {
    it(`shows existing ${field} data when the saved MOF has no checkbox setting`, () => {
      wrapper.setProps({ mof: { ...mof, [field]: 'Existing value' } });
      expect(wrapper.find('[name="mofSurfaceCoated"]').prop('checked')).toEqual(true);
      expect(wrapper.find('[name="mofSubstrate"]').exists()).toEqual(true);
    });
  });

  it('honors an explicitly unchecked setting even when surface values are stored', () => {
    wrapper.setProps({ mof: { ...mof, substrate: 'Glass', surface_coated: false } });
    expect(wrapper.find('[name="mofSurfaceCoated"]').prop('checked')).toEqual(false);
    expect(wrapper.find('[name="mofSubstrate"]').exists()).toEqual(false);
  });

  it('disables the checkbox and surface inputs for a read-only sample', () => {
    wrapper.setProps({ disabled: true, mof: { ...mof, surface_coated: true } });
    expect(wrapper.find('[name="mofSurfaceCoated"]').prop('disabled')).toEqual(true);
    expect(wrapper.find('[name="mofSubstrate"]').prop('isDisabled')).toEqual(true);
    expect(wrapper.find('[name="mofCoating"]').prop('isDisabled')).toEqual(true);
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
    const original = { ...mof, fragments: [...mof.fragments, { smiles: '[Cu]', iupac: 'Copper' }] };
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
