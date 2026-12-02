import React from 'react';
import { configure, shallow } from 'enzyme';
import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
import expect from 'expect';
import OlsTreeSelect from 'src/components/OlsComponent';
import UserStore from 'src/stores/alt/stores/UserStore';
import sinon from 'sinon';
configure({ adapter: new Adapter() });

let currentSelectedValue;

const createWrapper = () => shallow(
  React.createElement(
    OlsTreeSelect,
    {
      selectName: '',
      selectedValue: 'startingValue',
      onSelectChange: (value) => { currentSelectedValue = value; },
      selectedDisable: false,
    },
  )
);

describe('OlsComponent', () => {
  const component = createWrapper();
  after(() => component.unmount());

  describe('ontology sources', () => {
    const chmo = { title: 'NMR', value: 'CHMO:0000593 | NMR' };
    const bao = { title: 'bioassay', value: 'BAO:0000001 | bioassay' };
    const rxno = { title: 'reaction', value: 'RXNO:0000001 | reaction' };
    let wrapper;

    beforeEach(() => {
      sinon.stub(UserStore, 'getState').returns({ chmos: [chmo], bao: [bao], rxnos: [rxno] });
      wrapper = createWrapper();
    });

    afterEach(() => {
      wrapper.unmount();
      sinon.restore();
    });

    it('offers both ontologies in the analysis selector', () => {
      wrapper.setProps({ selectName: 'chmo' });
      expect(wrapper.prop('treeData')).toEqual([{ ...chmo, owl_name: 'chmo' }, { ...bao, owl_name: 'bao' }]);
    });

    it('reuses tree data after unrelated store updates and selection changes', () => {
      wrapper.setProps({ selectName: 'chmo' });
      const treeData = wrapper.prop('treeData');

      wrapper.instance().onUserStoreChange({ currentTab: 1 });
      expect(wrapper.prop('treeData')).toBe(treeData);

      wrapper.setProps({ selectedValue: bao.value });
      expect(wrapper.prop('treeData')).toBe(treeData);
    });

    it('keeps the dedicated BAO and reaction selectors', () => {
      wrapper.setProps({ selectName: 'bao' });
      expect(wrapper.prop('treeData')).toEqual([bao]);
      wrapper.setProps({ selectName: 'rxno' });
      expect(wrapper.prop('treeData')).toEqual([rxno]);
    });

    it('updates an already mounted selector when BAO finishes loading', () => {
      wrapper.setProps({ selectName: 'chmo' });
      wrapper.instance().onUserStoreChange({ bao: [] });
      expect(wrapper.prop('treeData')).toEqual([{ ...chmo, owl_name: 'chmo' }]);
      wrapper.instance().onUserStoreChange({ bao: [bao] });
      expect(wrapper.prop('treeData')).toEqual([{ ...chmo, owl_name: 'chmo' }, { ...bao, owl_name: 'bao' }]);
    });

    it('saves the canonical BAO value without its tree UUID', () => {
      wrapper.setProps({ selectName: 'chmo' });
      wrapper.prop('onChange')('BAO:0000001 | bioassay $550e8400-e29b-41d4-a716-446655440000');
      expect(currentSelectedValue).toBe('BAO:0000001 | bioassay');
    });

    it('matches a reopened analysis to a nested UUID-suffixed BAO node', () => {
      const treeValue = `${bao.value} $550e8400-e29b-41d4-a716-446655440000`;
      wrapper.instance().onUserStoreChange({
        bao: [{
          title: 'assay methods', value: 'BAO:0002753 | assay methods', children: [{ ...bao, value: treeValue }],
        }],
      });
      wrapper.setProps({ selectName: 'chmo', selectedValue: bao.value });

      expect(wrapper.prop('value')).toBe(treeValue);
      wrapper.prop('onChange')(wrapper.prop('value'));
      expect(currentSelectedValue).toBe(bao.value);
      expect(wrapper.instance().props.selectedValue).toBe(bao.value);
    });

    it('resolves saved values in the dedicated BAO selector too', () => {
      const treeValue = `${bao.value} $550e8400-e29b-41d4-a716-446655440000`;
      wrapper.instance().onUserStoreChange({ bao: [{ ...bao, value: treeValue }] });
      wrapper.setProps({ selectName: 'bao', selectedValue: bao.value });

      expect(wrapper.prop('value')).toBe(treeValue);
    });

    it('resolves a saved value when BAO finishes loading without changing the saved value', () => {
      const treeValue = `${bao.value} $550e8400-e29b-41d4-a716-446655440000`;
      wrapper.instance().onUserStoreChange({ bao: [] });
      wrapper.setProps({ selectName: 'chmo', selectedValue: bao.value });
      expect(wrapper.prop('value')).toBe(bao.value);

      wrapper.instance().onUserStoreChange({ bao: [{ ...bao, value: treeValue }] });

      expect(wrapper.prop('value')).toBe(treeValue);
      expect(wrapper.instance().props.selectedValue).toBe(bao.value);
    });

    it('keeps clearing and unknown historical values working', () => {
      wrapper.setProps({ selectName: 'chmo', selectedValue: 'BAO:9999999 | removed term' });
      expect(wrapper.prop('value')).toBe('BAO:9999999 | removed term');

      wrapper.prop('onChange')(undefined);
      wrapper.setProps({ selectedValue: currentSelectedValue });

      expect(currentSelectedValue).toBe('');
      expect(wrapper.prop('value')).toBe('');
    });

    it('reports the actual source for an external identifier present in both trees', () => {
      const shared = { title: 'carbohydrate', value: 'CHEBI:16646 | carbohydrate' };
      const onSelectChange = sinon.spy();
      wrapper.instance().onUserStoreChange({
        chmos: [{ ...chmo, children: [shared] }],
        bao: [{ ...bao, children: [{ ...shared }] }],
      });
      wrapper.setProps({ selectName: 'chmo', onSelectChange });
      const nodes = wrapper.prop('treeData');

      wrapper.prop('onChange')(nodes[1].children[0].value);
      sinon.assert.calledWithExactly(onSelectChange, shared.value, 'chmo', 'bao');
      wrapper.prop('onChange')(nodes[0].children[0].value);
      sinon.assert.calledWithExactly(onSelectChange, shared.value, 'chmo', 'chmo');
    });

    it('reopens a shared external term on the saved source tree', () => {
      const shared = { title: 'carbohydrate', value: 'CHEBI:16646 | carbohydrate' };
      wrapper.instance().onUserStoreChange({ chmos: [shared], bao: [{ ...shared }] });
      wrapper.setProps({ selectName: 'chmo', selectedValue: shared.value, selectedOntology: 'bao' });

      expect(wrapper.prop('value')).toBe(wrapper.prop('treeData')[1].value);
      wrapper.setProps({ selectedOntology: 'chmo' });
      expect(wrapper.prop('value')).toBe(wrapper.prop('treeData')[0].value);
    });

    it('reports BAO provenance for an NCIT term and clears it when the selection is cleared', () => {
      const term = { title: 'Quantitative Autoradiography', value: 'NCIT:C18639 | Quantitative Autoradiography' };
      const onSelectChange = sinon.spy();
      wrapper.instance().onUserStoreChange({ bao: [term] });
      wrapper.setProps({ selectName: 'chmo', onSelectChange });

      wrapper.prop('onChange')(term.value);
      sinon.assert.calledWithExactly(onSelectChange, term.value, 'chmo', 'bao');
      wrapper.prop('onChange')(undefined);
      sinon.assert.calledWithExactly(onSelectChange, '', 'chmo', '');
    });

    it('retains the selector argument for reaction selectors', () => {
      const onSelectChange = sinon.spy();
      wrapper.setProps({ selectName: 'rxno', onSelectChange });
      wrapper.prop('onChange')(rxno.value);

      sinon.assert.calledOnceWithExactly(onSelectChange, rxno.value, 'rxno', 'rxno');
    });
  });

  describe('.OnSelectChange()', () => {
    describe('when term is null', () => {
      it(' selected item is ""', () => {
        component.instance().OnSelectChange(null);
        expect(currentSelectedValue).toBe('');
      });
    });
    describe('when term is undefined', () => {
      it(' selected item is ""', () => {
        component.instance().OnSelectChange(undefined);
        expect(currentSelectedValue).toBe('');
      });
    });
    describe('when term is a simple string', () => {
      const value = 'some text';

      it('invalid value was used', () => {
        component.instance().OnSelectChange(value);
        expect(currentSelectedValue).toBe(value);
      });
    });
    describe('when term contains one |', () => {
      const value = 'some | text';

      it('whole text is used', () => {
        component.instance().OnSelectChange(value);
        expect(currentSelectedValue).toBe(value);
      });
    });
    describe('when term contains three |', () => {
      const value = 'some | text | with | pipelines';

      it('whole text is used', () => {
        component.instance().OnSelectChange(value);
        expect(currentSelectedValue).toBe(value);
      });
    });
    describe('when term contains one $', () => {
      const value = 'some $ text';

      it('whole text is used', () => {
        component.instance().OnSelectChange(value);
        expect(currentSelectedValue).toBe(value);
      });
    });
    describe('when term contains three $', () => {
      const value = 'some $ text $ here $ again';

      it('whole text is used', () => {
        component.instance().OnSelectChange(value);
        expect(currentSelectedValue).toBe(value);
      });
    });
    describe('when term contains three $ last one is artifical id', () => {
      const value = 'another $ text $ for $550e8400-e29b-41d4-a716-446655440000';

      it('whole text is used', () => {
        component.instance().OnSelectChange(value);
        expect(currentSelectedValue).toBe('another $ text $ for');
      });
    });
  });
});
