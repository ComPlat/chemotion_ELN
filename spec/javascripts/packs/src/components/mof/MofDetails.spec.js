import React from 'react';
import expect from 'expect';
import sinon from 'sinon';
import { configure, mount, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import MofDetails from 'src/components/mof/MofDetails';
import MoleculesFetcher from 'src/fetchers/MoleculesFetcher';

configure({ adapter: new Adapter() });

describe('MofDetails', () => {
  let mof;
  let onChange;
  let wrapper;

  beforeEach(() => {
    mof = {
      mofid: 'C MOFid-v1.pcu.cat0.mofidwrapper0.1.0;structure',
      fragments: [{ smiles: 'C', ratio: null }],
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

  const resolveRow = (editor) => {
    editor.find('Button').filterWhere((node) => node.text() === 'SMILES').simulate('click');
    return editor.find('FormControl').filterWhere((node) => node.prop('placeholder') === 'SMILES').prop('onBlur')();
  };

  it('merges a completed row lookup into the latest metadata', async () => {
    wrapper.unmount();
    wrapper = mount(<MofDetails mof={mof} onChange={onChange} />);
    let finish;
    sinon.stub(MoleculesFetcher, 'fetchBySmi').returns(new Promise((resolve) => { finish = resolve; }));
    const pending = resolveRow(wrapper);
    wrapper.setProps({ mof: { ...mof, substrate: 'Glass' } });
    finish({ id: 1, iupac_name: 'methane' });
    await pending;
    expect(onChange.firstCall.args[0].substrate).toEqual('Glass');
    expect(onChange.firstCall.args[0].fragments[0].iupac).toEqual('methane');
    expect(onChange.firstCall.args[0].mofid).toEqual(mof.mofid);
  });

  it('ignores a row lookup if the fragment was edited while it was pending', async () => {
    wrapper.unmount();
    wrapper = mount(<MofDetails mof={mof} onChange={onChange} />);
    let finish;
    sinon.stub(MoleculesFetcher, 'fetchBySmi').returns(new Promise((resolve) => { finish = resolve; }));
    const pending = resolveRow(wrapper);
    wrapper.setProps({ mof: { ...mof, fragments: [{ smiles: 'N', ratio: 2 }] } });
    finish({ id: 1, iupac_name: 'methane' });
    await pending;
    sinon.assert.notCalled(onChange);
  });
});
