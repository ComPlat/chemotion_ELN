import React, { useContext, useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { Container } from 'react-bootstrap';
import { observer } from 'mobx-react';
import AppModal from 'src/components/common/AppModal';
import TreeViewItem from 'src/components/common/TreeViewItem';
import UsersFetcher from 'src/fetchers/UsersFetcher';
import { StoreContext } from 'src/stores/mobx/RootStore';
import MyGroups from 'src/components/navigation/MyGroups';
import MyDevices from 'src/components/navigation/MyDevices';
import MyGroupMessages from 'src/components/navigation/MyGroupMessages';
import MyGroupTextTemplates from 'src/components/navigation/MyGroupTextTemplates';

// sidebar entries of the modal; a new section is one more entry here,
// groupAdminOnly: true shows it only to an admin of at least one group
const SECTIONS = [
  {
    key: 'groups',
    title: 'My Groups',
    render: ({
      currentUser, currentGroups, setCurrentGroups, refetchCurrentGroups,
    }) => (
      <MyGroups
        currentUser={currentUser}
        currentGroups={currentGroups}
        setCurrentGroups={setCurrentGroups}
        refetchCurrentGroups={refetchCurrentGroups}
      />
    ),
  },
  { key: 'devices', title: 'My Devices', render: () => <MyDevices /> },
  {
    key: 'messages',
    title: 'Message to Group',
    groupAdminOnly: true,
    render: ({ currentGroups }) => (
      <MyGroupMessages groups={currentGroups.filter((group) => group.is_admin)} />
    ),
  },
  {
    key: 'text_template',
    title: 'Text Templates for Groups',
    groupAdminOnly: true,
    render: ({ currentGroups }) => (
      <MyGroupTextTemplates groups={currentGroups.filter((group) => group.is_admin)} />
    ),
  },
];

const MyGroupsAndDevicesModal = ({ show, onHide }) => {
  const { userStore } = useContext(StoreContext);
  const [currentSetting, setCurrentSetting] = useState(SECTIONS[0].key);
  const [currentGroups, setCurrentGroups] = useState([]);

  const refetchCurrentGroups = () => UsersFetcher.fetchCurrentGroups().then((result) => {
    setCurrentGroups(result?.currentGroups ?? []);
  });

  // reload on every opening, the groups may have changed in the meantime
  useEffect(() => {
    if (show) { refetchCurrentGroups(); }
  }, [show]);

  const isGroupAdmin = currentGroups.some((group) => group.is_admin);
  const sections = SECTIONS.filter((section) => !section.groupAdminOnly || isGroupAdmin);
  const currentSection = sections.find((section) => section.key === currentSetting) ?? sections[0];
  const sectionProps = {
    currentUser: userStore.currentUser, currentGroups, setCurrentGroups, refetchCurrentGroups,
  };

  return (
    <AppModal
      title="My Groups & Devices"
      show={show}
      onHide={onHide}
      closeLabel="Close"
      showFooter
      fullscreen
      bodyClassName="p-0 fullscreen-with-sidebar"
      style={{ paddingBottom: 0 }}
    >
      <div className="d-flex flex-grow-1 align-items-stretch h-100" style={{ minHeight: 0 }}>
        <div className="sidebar">
          <div className="sidebar-content h-100 overflow-hidden">
            <div className="tree-view__container">
              {sections.map((section) => (
                <TreeViewItem
                  key={section.key}
                  title={section.title}
                  selected={section.key === currentSection.key}
                  onClick={() => setCurrentSetting(section.key)}
                />
              ))}
            </div>
          </div>
        </div>
        <div className="flex-grow-1 overflow-auto" style={{ minHeight: 0 }}>
          <Container className="py-3 px-4">
            {currentSection.render(sectionProps)}
          </Container>
        </div>
      </div>
    </AppModal>
  );
};

MyGroupsAndDevicesModal.propTypes = {
  show: PropTypes.bool.isRequired,
  onHide: PropTypes.func.isRequired,
};

export default observer(MyGroupsAndDevicesModal);
