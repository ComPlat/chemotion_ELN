import React, { useContext, useEffect, useState } from 'react';
import 'whatwg-fetch';
import propType from 'prop-types';
import {
  Dropdown,
  Button,
  Table,
} from 'react-bootstrap';
import { observer } from 'mobx-react';
import AppModal from 'src/components/common/AppModal';
import { aviatorNavigationToApp } from 'src/utilities/routesUtils';

import UsersFetcher from 'src/fetchers/UsersFetcher';
import MessagesFetcher from 'src/fetchers/MessagesFetcher';
import { StoreContext } from 'src/stores/mobx/RootStore';
import alt from 'src/stores/alt/alt';
import { UserLabelModal } from 'src/components/UserLabels';
import MyGroupsAndDevicesModal from 'src/components/navigation/MyGroupsAndDevicesModal';
import AccountProfile from 'src/components/userSettings/AccountProfile';

const UserAuth = ({ userMenuDropdownToggleVariant }) => {
  const [showModal, setShowModal] = useState(false);
  const [showLabelModal, setShowLabelModal] = useState(false);
  const [showSubscription, setShowSubscription] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [currentSubscriptions, setCurrentSubscriptions] = useState([]);

  const { userStore, notifications, reset } = useContext(StoreContext);

  const showSettingsFunction = () => setShowSettings(true);

  useEffect(() => {
    if (!userStore.currentUser) { userStore.fetchCurrentUser(); }
    window.addEventListener('chemotion:open-settings', showSettingsFunction);

    const onUnmount = () => {
      window.removeEventListener('chemotion:open-settings', showSettingsFunction);
    };
    return onUnmount;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // show modal Subscription
  // const handleSubscriptionShow = () => {
  //   MessagesFetcher.fetchChannelWithUser().then((result) => {
  //     setShowSubscription(true);
  //     setCurrentSubscriptions(result.channels)
  //   });
  // };

  const subscribe = (node) => {
    MessagesFetcher.subscribeChannel({
      channel_id: node.id,
      subscribe: node.user_id == null,
    }).then((result) => {
      if (result.error) {
        // alert(result.error);
        notifications.add({
          message: result.error,
          level: 'error',
        });
      } else {
        const indexOfSubscriptionToUpdate = currentSubscriptions.findIndex(
          (subscription) => subscription.id === result.channel_id
        );

        currentSubscriptions[indexOfSubscriptionToUpdate].user_id =
          node.user_id != null
          ? null
          : result.user_id;

        setCurrentSubscriptions(currentSubscriptions);
      }
    });
  };

  const logoutUser = () => {
    UsersFetcher.logoutUser()
      .then(() => {
        reset();
        alt.recycle('ElementStore');
        aviatorNavigationToApp('/home');
      });
  };

  const handleSettingsHide = () => {
    userStore.fetchCurrentUser();
    setShowSettings(false);
  };

  const renderSettings = () => {
    if (!showSettings) return;

    return (
      <div style={{
        zIndex: 15,
        background: 'white',
        position: 'fixed',
        left: 0,
        width: '100vw',
        top: 0,
        bottom: 0,
        margin: 0,
        height: 'auto',
        overflow: 'auto',
      }}
      >
        <AccountProfile currentUser={userStore.currentUser} closeSettings={handleSettingsHide} />
      </div>
    );
  };

  // render modal
  const renderSubscribeModal = () => {
    const tbody = currentSubscriptions.map((g) => (
      <tr key={`row_${g.id}`} className="fw-bold">
        <td width="10%" style={{ border: 'none' }}>
          <Button
            size="sm"
            variant={g.user_id == null ? 'success' : 'light'}
            onClick={() => subscribe(g)}
          >
            {g.user_id == null ? 'Subscribe' : 'Unsubscribe'}
          </Button>
        </td>
        <td width="90%" style={{ border: 'none' }}>
          <div>{g.subject}</div>
        </td>
      </tr>
    ));

    return (
      <AppModal
        title="My Subscription"
        show={showSubscription}
        onHide={() => setShowSubscription(false)}
        closeLabel="Close"
        showFooter
      >
        <Table>
          <tbody>{tbody}</tbody>
        </Table>
      </AppModal>
    );
  };

  if (!userStore.currentUser) return <i className="fa fa-spinner" />;

  return (
    <>
      <Dropdown>
        <Dropdown.Toggle variant={userMenuDropdownToggleVariant}>
          <i className="fa fa-user me-1" />
          {userStore.currentUser.name}
        </Dropdown.Toggle>
        <Dropdown.Menu>
          <Dropdown.Item
            eventKey="1"
            onClick={showSettingsFunction}
          >
            Settings
          </Dropdown.Item>
          <Dropdown.Item onClick={() => setShowModal(true)}>My Groups & Devices</Dropdown.Item>
          <Dropdown.Item onClick={() => setShowLabelModal(true)}>My Labels</Dropdown.Item>
          {/* <Dropdown.Item onClick={handleSubscriptionShow}>My Subscriptions</Dropdown.Item>
                Disable for now as there is no subsciption channel yet (Paggy) */}
          <Dropdown.Item eventKey="7" onClick={() => { aviatorNavigationToApp('/command_n_control'); }}>
            My Devices
          </Dropdown.Item>
          {userStore.currentUser.molecule_editor && (
            <Dropdown.Item eventKey="6" onClick={() => { aviatorNavigationToApp('/molecule_moderator'); }}>
              Molecule Moderator
            </Dropdown.Item>
          )}
          <Dropdown.Item eventKey="12" onClick={() => { aviatorNavigationToApp('/converter_admin'); }}>
            Converter Profile
          </Dropdown.Item>
          <Dropdown.Item eventKey="8" onClick={() => { aviatorNavigationToApp('/generic_elements_admin'); }}>
            Generic Designer
          </Dropdown.Item>

          <Dropdown.Item onClick={() => { logoutUser(); }}>
            <i className="fa fa-sign-out me-1" />
            Log out
          </Dropdown.Item>
        </Dropdown.Menu>
      </Dropdown>

      <MyGroupsAndDevicesModal show={showModal} onHide={() => setShowModal(false)} />
      {renderSettings()}
      <UserLabelModal
        showLabelModal={showLabelModal}
        onHide={() => setShowLabelModal(false)}
      />
      {showSubscription && renderSubscribeModal()}
    </>
  );
};

UserAuth.propTypes = {
  userMenuDropdownToggleVariant: propType.string,
};

UserAuth.defaultProps = {
  userMenuDropdownToggleVariant: 'topbar',
};

export default observer(UserAuth);
