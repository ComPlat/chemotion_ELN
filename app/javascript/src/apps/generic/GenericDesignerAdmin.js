import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom';
import PropTypes from 'prop-types';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { Constants, DesignerPage, canOpenDesigner } from 'chem-generic-ui';
import LoadingModal from 'src/components/common/LoadingModal';
import Notifications from 'src/components/Notifications';
import UsersFetcher from 'src/fetchers/UsersFetcher';
import LoadingActions from 'src/stores/alt/actions/LoadingActions';
import { GenericMenu, Unauthorized } from 'src/apps/generic/GenericUtils';
import { notification } from 'src/apps/generic/Utils';

export const PAGES = {
  GenericElements: { genericType: Constants.GENERIC_TYPES.ELEMENT, family: 'elements' },
  GenericSegments: { genericType: Constants.GENERIC_TYPES.SEGMENT, family: 'segments' },
  GenericDatasets: { genericType: Constants.GENERIC_TYPES.DATASET, family: 'datasets' },
};

const setLoading = (on) => (on ? LoadingActions.start() : LoadingActions.stop());

export const DesignerAdminView = ({ fnId, currentUser }) => {
  const { genericType, family } = PAGES[fnId];
  if (!canOpenDesigner(currentUser, family)) {
    return <Unauthorized userName={currentUser.name} text={fnId} />;
  }

  return (
    <div className="vw-90 my-auto mx-auto">
      <GenericMenu userName={currentUser.name} text={fnId} />
      <div className="mt-3">
        <DesignerPage
          genericType={genericType}
          currentUser={currentUser}
          fnNotify={notification}
          fnLoading={setLoading}
        />
      </div>
      <Notifications />
      <LoadingModal />
    </div>
  );
};

DesignerAdminView.propTypes = {
  fnId: PropTypes.oneOf(Object.keys(PAGES)).isRequired,
  currentUser: PropTypes.shape({ name: PropTypes.string }).isRequired,
};

const GenericDesignerAdmin = ({ fnId }) => {
  const [currentUser, setCurrentUser] = useState(null);

  useEffect(() => {
    UsersFetcher.fetchCurrentUser().then((result) => setCurrentUser(result?.user || {}));
  }, []);

  return currentUser && <DesignerAdminView fnId={fnId} currentUser={currentUser} />;
};

GenericDesignerAdmin.propTypes = {
  fnId: PropTypes.oneOf(Object.keys(PAGES)).isRequired,
};

document.addEventListener('DOMContentLoaded', () => {
  Object.keys(PAGES).forEach((fnId) => {
    const domElement = document.getElementById(`${fnId}Admin`);
    if (domElement) {
      ReactDOM.render(
        <DndProvider backend={HTML5Backend}>
          <GenericDesignerAdmin fnId={fnId} />
        </DndProvider>,
        domElement
      );
    }
  });
});

export default GenericDesignerAdmin;
