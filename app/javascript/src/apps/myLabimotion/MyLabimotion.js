import React from 'react';
import PropTypes from 'prop-types';
import { MyLabIMotion } from 'chem-generic-ui';

import UserCounter from 'src/apps/userCounter/UserCounter';
import { notification } from 'src/apps/generic/Utils';
import LoadingActions from 'src/stores/alt/actions/LoadingActions';
import UserStore from 'src/stores/alt/stores/UserStore';
import { aiFeatures } from 'src/utilities/labimotionAi';

const EXTRA_PAGES = [
  {
    group: 'Elements',
    key: 'element-counter',
    title: 'Element Counter',
    icon: <i className="fa fa-hashtag" />,
    description: 'Set where the running number in each element short label starts.',
    render: () => <UserCounter />,
  },
];

const setLoading = (on) => (on ? LoadingActions.start() : LoadingActions.stop());

const MyLabimotion = ({
  closeSettings, initialPage, fineTune, userMenu,
}) => (
  <MyLabIMotion
    onClose={closeSettings}
    currentUser={UserStore.getState().currentUser}
    aiFeatures={aiFeatures()}
    fnNotify={notification}
    fnLoading={setLoading}
    extraPages={EXTRA_PAGES}
    homeLabel="MyDB"
    homeTitle="Back to MyDB"
    headerEnd={userMenu}
    initialPage={initialPage}
    fineTune={fineTune}
  />
);

MyLabimotion.propTypes = {
  closeSettings: PropTypes.func.isRequired,
  initialPage: PropTypes.string,
  fineTune: PropTypes.string,
  userMenu: PropTypes.node,
};

MyLabimotion.defaultProps = {
  initialPage: null,
  fineTune: null,
  userMenu: null,
};

export default MyLabimotion;
