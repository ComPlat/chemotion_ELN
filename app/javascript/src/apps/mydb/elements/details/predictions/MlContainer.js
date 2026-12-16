
import React, { Component } from 'react';
import PropTypes from 'prop-types';
import { Tabs, Tab } from 'react-bootstrap';

import DetailActions from 'src/stores/alt/actions/DetailActions';
import DetailCard from 'src/apps/mydb/elements/details/DetailCard';
import { detailHeaderButton } from 'src/apps/mydb/elements/details/DetailCardButton';

import RetroContainer from 'src/apps/mydb/elements/details/predictions/RetroContainer';
import ForwardContainer from 'src/apps/mydb/elements/details/predictions/ForwardContainer';
import ImpurityContainer from 'src/apps/mydb/elements/details/predictions/ImpurityContainer';

// Outlives the panel, which is rebuilt each time its tab is shown again.
let lastActiveKey = 'forward';

class MlContainer extends Component {
  constructor(props) {
    super(props);
    this.state = {
      activeKey: lastActiveKey,
      fullScreen: false,
    };
    this.selectTab = this.selectTab.bind(this);
    this.onClose = this.onClose.bind(this);
    this.toggleFullScreen = this.toggleFullScreen.bind(this);
  }

  onClose() {
    const { prediction } = this.props;
    DetailActions.close(prediction, true);
  }

  toggleFullScreen() {
    this.setState((prevState) => ({ fullScreen: !prevState.fullScreen }));
  }

  selectTab(key) {
    lastActiveKey = key;
    this.setState({ activeKey: key });
  }

  render() {
    const { activeKey, fullScreen } = this.state;

    const headerToolbar = detailHeaderButton({
      label: fullScreen ? 'Exit full screen' : 'Full screen',
      iconClass: fullScreen ? 'fa fa-compress' : 'fa fa-expand',
      variant: 'info',
      onClick: this.toggleFullScreen,
    });

    return (
      <DetailCard
        titleIcon={<i className="fa fa-lightbulb-o" />}
        title="Machine learning for Chemistry"
        onClose={this.onClose}
        headerToolbar={headerToolbar}
        className={`ml-container${fullScreen ? ' ml-container--fullscreen' : ''}`}
      >
        <Tabs
          activeKey={activeKey}
          onSelect={this.selectTab}
          id="askcos-tabs"
        >
          <Tab eventKey="forward" title="Forward Synthesis">
            <ForwardContainer width={100} height={100} />
          </Tab>
          <Tab eventKey="retro" title="Retro Synthesis">
            <RetroContainer width={100} height={100} />
          </Tab>
          {/* <Tab className="tab-content-wrapper" eventKey="template" title="Reaction Template">
            <TemplateContainer width={100} height={100} />
          </Tab> */}
          <Tab eventKey="impurity" title="Impurity Prediction">
            <ImpurityContainer width={100} height={100} />
          </Tab>
        </Tabs>
      </DetailCard>
    );
  }
}

MlContainer.propTypes = {
  prediction: PropTypes.object.isRequired, // eslint-disable-line react/forbid-prop-types
};

export default MlContainer;
