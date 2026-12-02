import React, { Component } from 'react';
import TreeSelect from 'antd/lib/tree-select';
import PropTypes from 'prop-types';
import UserStore from 'src/stores/alt/stores/UserStore';
import {
  combineOntologyTrees, removeOntologyTreeId, resolveOntologyTreeValue,
} from 'src/utilities/OntologyHelpers';

const filterTreeNode = (input, child) => String(child.props.search && child.props.search.toLowerCase())
  .indexOf(input && input.toLowerCase()) !== -1;
export default class OlsTreeSelect extends Component {
  constructor(props) {
    super(props);
    this.state = UserStore.getState();
    this.onUserStoreChange = this.onUserStoreChange.bind(this);
    this.OnSelectChange = this.OnSelectChange.bind(this);
  }

  componentDidMount() {
    UserStore.listen(this.onUserStoreChange);
  }

  componentWillUnmount() {
    UserStore.unlisten(this.onUserStoreChange);
  }

  onUserStoreChange(state) {
    this.setState(state);
  }

  OnSelectChange(e, treeData = []) {
    const cleanedOlsEntry = this.removeArtificalId(e || '');
    const findOntology = (nodes) => {
      for (const node of nodes) {
        if (node.value === e) return node.owl_name;
        const ontology = node.children && findOntology(node.children);
        if (ontology) return ontology;
      }
      return undefined;
    };
    const ontology = cleanedOlsEntry
      ? findOntology(treeData) || (this.props.selectName !== 'chmo' ? this.props.selectName : undefined)
      : '';
    this.props.onSelectChange(
      cleanedOlsEntry,
      this.props.selectName,
      ontology
    );
  }

  removeArtificalId(value) {
    return removeOntologyTreeId(value);
  }

  render() {
    const { rxnos, chmos, bao } = this.state;
    let treeData = [];
    const height = this.props.selectName === 'rxno' ? '35px' : null;
    switch (this.props.selectName) {
      case 'rxno':
        treeData = rxnos;
        break;
      case 'chmo':
        treeData = combineOntologyTrees(chmos, bao);
        break;
      case 'bao':
        treeData = bao;
        break;
      default:
        break;
    }

    return (
      <TreeSelect
        treeDefaultExpandedKeys={[this.props.selectName]}
        name={this.props.selectName}
        showSearch
        className='w-100'
        style={{ height }}
        value={resolveOntologyTreeValue(treeData, this.props.selectedValue, this.props.selectedOntology)}
        treeData={treeData}
        placeholder="Select..."
        allowClear
        onChange={(e) => this.OnSelectChange(e, treeData)}
        disabled={this.props.selectedDisable}
        filterTreeNode={filterTreeNode}
      />
    );
  }
}

OlsTreeSelect.propTypes = {
  selectName: PropTypes.string.isRequired,
  selectedValue: PropTypes.string.isRequired,
  selectedOntology: PropTypes.string,
  onSelectChange: PropTypes.func.isRequired,
  selectedDisable: PropTypes.bool.isRequired,
};

export const chmoConversions = {
  nmr_1h: {
    label: '1H nuclear magnetic resonance spectroscopy (1H NMR)',
    termId: 'CHMO:0000593',
    value: 'CHMO:0000593 | 1H nuclear magnetic resonance spectroscopy (1H NMR)',
  },
  nmr_13c: {
    label: '13C nuclear magnetic resonance spectroscopy (13C NMR)',
    termId: 'CHMO:0000595',
    value: 'CHMO:0000595 | 13C nuclear magnetic resonance spectroscopy (13C NMR)',
  },
  mass: {
    label: 'mass spectrometry (MS)',
    termId: 'CHMO:0000470',
    value: 'CHMO:0000470 | mass spectrometry (MS)',
  },
  ea: {
    label: 'elemental analysis (EA)',
    termId: 'CHMO:0001075',
    value: 'CHMO:0001075 | elemental analysis (EA)',
  },
  gcms: {
    label: 'gas chromatography-mass spectrometry (GCMS)',
    termId: 'CHMO:0000497',
    value: 'CHMO:0000497 | gas chromatography-mass spectrometry (GCMS)',
  },
  hplc: {
    label: 'high-performance liquid chromatography (HPLC)',
    termId: 'CHMO:0001009',
    value: 'CHMO:0001009 | high-performance liquid chromatography (HPLC)',
  },
  ir: {
    label: 'infrared absorption spectroscopy (IR)',
    termId: 'CHMO:0000630',
    value: 'CHMO:0000630 | infrared absorption spectroscopy (IR)',
  },
  tlc: {
    label: 'thin-layer chromatography (TLC)',
    termId: 'CHMO:0001007',
    value: 'CHMO:0001007 | thin-layer chromatography (TLC)',
  },
  crystal_structure: {
    label: 'X-ray diffraction (XRD)',
    termId: 'CHMO:0000156',
    value: 'CHMO:0000156 | X-ray diffraction (XRD)',
  },
  others: {
    label: 'process',
    termId: 'BFO:0000015',
    value: 'BFO:0000015 | process',
  }
};
