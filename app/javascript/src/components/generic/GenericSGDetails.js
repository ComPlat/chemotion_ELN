/* eslint-disable no-restricted-globals */
/* eslint-disable react/forbid-prop-types */
import React, { Component } from 'react';
import PropTypes from 'prop-types';
import { GenUIProvider, GenInterface, GenToolbar } from 'chem-generic-ui';
import ElementActions from 'src/stores/alt/actions/ElementActions';
import { genericEditMode } from 'src/components/generic/genericEditMode';

class GenericSGDetails extends Component {
  constructor(props) {
    super(props);
    this.state = {
      expandAll: undefined,
    };
    this.handleReload = this.handleReload.bind(this);
    this.handleExport = this.handleExport.bind(this);
    this.handleRetrieveRevision = this.handleRetrieveRevision.bind(this);
    this.handleExpandAll = this.handleExpandAll.bind(this);
  }

  handleReload(segment) {
    const { onChange } = this.props;
    onChange(segment);
  }

  handleExport() {
    const { segment } = this.props;
    ElementActions.exportElement(segment, 'Segment', 'docx');
  }

  handleExpandAll(expanded) {
    this.setState({ expandAll: expanded });
  }

  handleRetrieveRevision(revision, cb) {
    const { segment, onChange, fnRestored } = this.props;
    const previous = segment.properties;
    segment.properties = revision;
    segment.properties = revision.properties;
    segment.metadata = revision.metadata;
    segment.changed = true;
    cb();
    onChange(fnRestored ? fnRestored(segment, previous) : segment);
  }

  elementalPropertiesItem(segment) {
    const {
      onChange, fnNavi, isSearch, layerLinks, readOnly,
    } = this.props;
    const { expandAll } = this.state;
    const layersLayout = (
      <GenInterface
        generic={segment}
        fnChange={onChange}
        extLayers={[]}
        genId={segment.id}
        isPreview={false}
        isSearch={isSearch}
        isActiveWF
        fnNavi={fnNavi}
        expandAll={expandAll}
        layerLinks={layerLinks}
        editMode={genericEditMode(readOnly)}
      />
    );
    return <div style={{ margin: '5px' }}>{layersLayout}</div>;
  }

  render() {
    const {
      uiCtrl, segment, klass, defaultShowOverview, layerLinks, readOnly,
    } = this.props;
    if (!uiCtrl || Object.keys(segment).length === 0) return null;
    return (
      <div>
        <GenUIProvider defaultShowOverview={defaultShowOverview}>
          <GenToolbar
            generic={segment}
            genericType="Segment"
            klass={klass}
            fnExport={this.handleExport}
            fnReload={this.handleReload}
            fnRetrieve={readOnly ? undefined : this.handleRetrieveRevision}
            onExpandAll={this.handleExpandAll}
            layerLinks={layerLinks}
            editMode={genericEditMode(readOnly)}
          />
          {this.elementalPropertiesItem(segment)}
        </GenUIProvider>
      </div>
    );
  }
}

GenericSGDetails.propTypes = {
  uiCtrl: PropTypes.bool.isRequired,
  segment: PropTypes.object,
  klass: PropTypes.object,
  onChange: PropTypes.func.isRequired,
  fnNavi: PropTypes.func,
  isSearch: PropTypes.bool,
  defaultShowOverview: PropTypes.bool,
  layerLinks: PropTypes.object,
  fnRestored: PropTypes.func,
  readOnly: PropTypes.bool,
};
GenericSGDetails.defaultProps = {
  segment: {},
  klass: {},
  fnNavi: () => {},
  isSearch: false,
  defaultShowOverview: true,
  layerLinks: null,
  fnRestored: null,
  readOnly: false,
};

export default GenericSGDetails;
