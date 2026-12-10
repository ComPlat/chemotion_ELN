import _ from 'lodash';
import alt from 'src/stores/alt/alt';
import InboxActions from 'src/stores/alt/actions/InboxActions';
import ElementActions from 'src/stores/alt/actions/ElementActions';
import DetailActions from 'src/stores/alt/actions/DetailActions';
import ContainerActions from 'src/stores/alt/actions/ContainerActions';
import ElementStore from 'src/stores/alt/stores/ElementStore';
import ArrayUtils from 'src/utilities/ArrayUtils';
import UserStore from 'src/stores/alt/stores/UserStore';

class InboxStore {
  constructor() {
    this.state = {
      inbox: {},
      cache: [],
      deleteEl: null,
      numberOfAttachments: 0,
      checkedIds: [],
      checkedAll: false,
      checkedDeviceIds: [],
      checkedDeviceAll: false,
      inboxModalVisible: false,
      inboxVisible: false,
      currentPage: 1,
      itemsPerPage: 20,
      currentContainerPage: 1,
      currentUnsortedBoxPage: 1,
      currentDeviceBoxPage: 1,
      dataItemsPerPage: 35,
      totalPages: null,
      activeDeviceBoxId: null,
      inboxSize: 'Medium',
    };

    this.bindListeners({
      handleToggleInboxModal: InboxActions.toggleInboxModal,
      handleShowInboxModal: InboxActions.showInboxModal,
      handleFetchInbox: InboxActions.fetchInbox,
      handleFetchInboxCount: InboxActions.fetchInboxCount,
      handleRefreshInboxCounts: InboxActions.refreshInboxCounts,
      handleFetchInboxContainer: InboxActions.fetchInboxContainer,
      handleRemoveAttachmentFromList: InboxActions.removeAttachmentFromList,
      handleRemoveUnlinkedAttachmentFromList: InboxActions.removeUnlinkedAttachmentFromList,
      handleRemoveDatasetFromList: InboxActions.removeDatasetFromList,
      handleDeleteAttachment: InboxActions.deleteAttachment,
      handleBulkDeleteAttachment: InboxActions.bulkDeleteAttachments,
      handleDeleteContainer: InboxActions.deleteContainer,
      handleBackToInbox: InboxActions.backToInbox,
      handleDeleteContainerLink: InboxActions.deleteContainerLink,
      handleCheckedAll: InboxActions.checkedAll,
      handleCheckedIds: InboxActions.checkedIds,
      handleCheckDeviceAttachments: InboxActions.checkDeviceAttachments,
      handleCheckedDeviceIds: InboxActions.checkedDeviceIds,
      handleCheckedDeviceAll: InboxActions.checkedDeviceAll,
      handlePrevClick: InboxActions.prevClick,
      handleNextClick: InboxActions.nextClick,

      handleUpdateCreateElementDict: [
        ElementActions.createSample,
        ElementActions.updateSample,
        ElementActions.createSampleForReaction,
        ElementActions.updateSampleForReaction,
        ElementActions.updateSampleForWellplate,
        ElementActions.createReaction,
        ElementActions.updateReaction,
        ElementActions.createWellplate,
        ElementActions.updateWellplate,
        ElementActions.createScreen,
        ElementActions.updateScreen,
        ElementActions.createResearchPlan,
        ElementActions.updateResearchPlan,
        ElementActions.createGenericEl,
        ElementActions.updateGenericEl,
        ElementActions.createCellLine,
        ElementActions.updateCellLine,
        ElementActions.createDeviceDescription,
        ElementActions.updateDeviceDescription,
        ElementActions.createSequenceBasedMacromoleculeSample,
        ElementActions.updateSequenceBasedMacromoleculeSample,
        ElementActions.createVessel,
        ElementActions.updateVessel,
        ElementActions.createVesselTemplate,
        ElementActions.updateVesselTemplate,
      ],
      handleUpdateContainer: ContainerActions.updateContainerWithFiles,
      handleClose: DetailActions.close,
      handleConfirmDelete: DetailActions.confirmDelete,
      handleDeleteElement: ElementActions.deleteElementsByUIState,
      handleSetPagination: InboxActions.setInboxPagination,
      setInboxVisible: InboxActions.setInboxVisible,
      setActiveDeviceBoxId: InboxActions.setActiveDeviceBoxId,
      handleFetchInboxUnsorted: InboxActions.fetchInboxUnsorted,
      handleChangeInboxFilter: InboxActions.changeInboxFilter,
      handleChangeInboxSize: InboxActions.changeInboxSize,
    });
  }

  handleToggleInboxModal() {
    const { inboxModalVisible } = this.state;
    this.setState({ inboxModalVisible: !inboxModalVisible });
    this.emitChange();
  }

  handleShowInboxModal() {
    const { inboxModalVisible } = this.state;
    if (!inboxModalVisible) {
      this.setState({ inboxModalVisible: true, inboxVisible: true });
      this.emitChange();
    }
  }

  handleFetchInbox(payload) {
    const { itemsPerPage, currentContainerPage } = this.state;
    this.state.inbox = payload.inbox;
    this.state.totalPages = Math.ceil(this.state.inbox.count / itemsPerPage);
    this.state.activeDeviceBoxId = payload.activeDeviceBoxId ?? null;

    if (this.state.activeDeviceBoxId > 0) {
      InboxActions.fetchInboxContainer(this.state.activeDeviceBoxId, currentContainerPage);
    }

    this.sync();
    this.countAttachments();
  }

  handleFetchInboxUnsorted(payload) {
    this.handleRefreshInboxCounts(payload);
    this.setState({ currentUnsortedBoxPage: 1 });
  }

  handleRefreshInboxCounts(payload) {
    this.setState((prevState) => ({
      inbox: {
        ...prevState.inbox,
        unlinked_attachments: payload.unlinked_attachments,
        inbox_count: payload.inbox_count,
      },
    }));
    this.sync();
    this.countAttachments();
  }

  handleChangeInboxFilter(filter) {
    const userState = UserStore.getState();
    if (!userState.profile.filters) {
      userState.profile.data.filters = {};
    }
    userState.profile.data.filters[filter.name] = {
      sort: filter.sort,
    };

    const { currentPage, itemsPerPage, activeDeviceBoxId } = this.state;
    InboxActions.fetchInbox({ currentPage, itemsPerPage, activeDeviceBoxId });
  }

  handleChangeInboxSize(inboxSize) {
    this.state.inboxSize = inboxSize;
  }

  handleFetchInboxCount(result) {
    const { inbox, cache } = this.state;
    if (Array.isArray(inbox.unlinked_attachments)) {
      const pendingUnlinked = cache.filter((attachment) => attachment.attachable_id == null).length;
      inbox.inbox_count = result.inbox_count - inbox.unlinked_attachments.length - pendingUnlinked;
    }
    this.state.numberOfAttachments = result.inbox_count - cache.length;
  }

  handleFetchInboxContainer(payload) {
    const { inbox } = this.state;
    const updatedChildren = inbox.children.map((child) => {
      if (child.id === payload.inbox.id) {
        return {
          ...child,
          children_count: payload.inbox.children_count,
          children: payload.inbox.children,
        };
      }
      return child;
    });

    this.setState((prevState) => ({
      inbox: {
        ...prevState.inbox,
        // Container responses include their unlinked attachments in inbox_count.
        inbox_count: payload.inbox.inbox_count - (payload.inbox.unlinked_attachments || []).length,
        children: updatedChildren,
      },
      currentContainerPage: payload.currentContainerPage,
      activeDeviceBoxId: payload.containerId
    }));

    this.sync();
    this.countAttachments();
  }

  handleRemoveAttachmentFromList({ attachment, persisted }) {
    const { inbox } = this.state;

    inbox.children.forEach((deviceBox) => {
      deviceBox.children.forEach((dataset) => {
        const index = dataset.attachments.findIndex((item) => item.id === attachment.id);
        if (index !== -1) {
          dataset.attachments.splice(index, 1);
          if (persisted) {
            inbox.inbox_count -= 1;
          } else {
            this.state.cache.push(attachment);
          }
        }
      });
    });
    this.setState({ inbox });
    this.countAttachments();
  }

  handlePrevClick() {
    this.setState((prevState) => ({
      currentUnsortedBoxPage: prevState.currentUnsortedBoxPage - 1,
      checkedAll: false,
      checkedIds: [],
    }));
  }

  handleNextClick = () => {
    this.setState((prevState) => ({
      currentUnsortedBoxPage: prevState.currentUnsortedBoxPage + 1,
      checkedAll: false,
      checkedIds: [],
    }));
  };

  handleRemoveUnlinkedAttachmentFromList({ attachment, persisted }) {
    const { inbox } = this.state;

    const index = inbox.unlinked_attachments.findIndex((item) => item.id === attachment.id);
    if (index !== -1) {
      inbox.unlinked_attachments.splice(index, 1);
      if (!persisted) {
        this.state.cache.push(attachment);
      }
    }

    this.setState({ inbox });
    this.countAttachments();
  }

  handleRemoveDatasetFromList(dataset) {
    const { inbox, cache } = this.state;

    inbox.children.forEach((deviceBox) => {
      const index = deviceBox.children.findIndex((item) => item.id === dataset.id);
      if (index !== -1) {
        cache.push(...deviceBox.children[index].attachments);
        deviceBox.children[index].attachments = [];
      }
    });

    this.setState({ inbox });
    this.countAttachments();
  }

  handleDeleteAttachment(payload) {
    if (payload?.fromUnsorted) {
      const { inbox } = this.state;

      const updatedAttachments = inbox.unlinked_attachments.filter(
        (attachment) => attachment.id !== payload?.result.id
      );

      this.setState({
        inbox: {
          ...inbox,
          unlinked_attachments: updatedAttachments,
        },
      });
      this.countAttachments();
    } else {
      this.removeDeletedAttachments([payload.result.id]);
      InboxActions.refreshInboxCounts();
    }
  }

  handleBulkDeleteAttachment(payload) {
    const deletedAttachments = payload?.result?.deleted_attachments;
    if (!Array.isArray(deletedAttachments)) return;

    const deletedIds = deletedAttachments.map((attachment) => attachment.id);
    if (payload?.fromUnsorted) {
      const { inbox } = this.state;

      const updatedAttachments = inbox.unlinked_attachments.filter(
        (attachment) => !deletedIds.includes(attachment.id)
      );

      this.setState({
        inbox: {
          ...inbox,
          unlinked_attachments: updatedAttachments,
        },
      });
      this.countAttachments();
    } else {
      this.removeDeletedAttachments(deletedIds);
      InboxActions.refreshInboxCounts();
    }
  }

  handleDeleteContainerLink(result) {
    const { currentPage, itemsPerPage } = this.state;
    InboxActions.fetchInbox({ currentPage, itemsPerPage });
  }

  handleDeleteContainer(result) {
    const { inbox, activeDeviceBoxId } = this.state;

    const parentIndex = inbox.children.findIndex((inboxItem) => inboxItem.id === result.id);

    if (parentIndex >= 0) {
      const newInbox = { ...this.state.inbox };
      newInbox.children.splice(parentIndex, 1);
      this.setState({ inbox: newInbox });
    } else {
      const updatedChildren = inbox.children.map((parent) => {
        if (parent.children && parent.children.length > 0) {
          const newParent = { ...parent };
          newParent.children = parent.children.filter((child) => child.id !== result.id);
          if (Number.isFinite(parent.children_count)) {
            newParent.children_count -= parent.children.length - newParent.children.length;
          }
          return newParent;
        }
        return parent;
      });

      const updatedInbox = { ...inbox, children: updatedChildren };
      this.setState({ inbox: updatedInbox });
    }

    if (activeDeviceBoxId === result.id) {
      this.setState({ activeDeviceBoxId: null });
    }
    if (parentIndex >= 0) {
      const { currentPage, itemsPerPage, activeDeviceBoxId: selectedDeviceBoxId } = this.state;
      InboxActions.fetchInbox({ currentPage, itemsPerPage, activeDeviceBoxId: selectedDeviceBoxId });
    } else {
      InboxActions.refreshInboxCounts();
    }
  }

  removeDeletedAttachments(attachmentIds) {
    if (attachmentIds.length === 0) return;

    const { inbox } = this.state;
    const deletedIds = new Set(attachmentIds);
    let removedCount = 0;
    (inbox.children || []).forEach((deviceBox) => {
      (deviceBox.children || []).forEach((dataset) => {
        dataset.attachments = (dataset.attachments || []).filter((attachment) => {
          if (!deletedIds.has(attachment.id)) return true;
          removedCount += 1;
          return false;
        });
      });
    });
    inbox.inbox_count -= removedCount;
    this.setState({ inbox });
    this.countAttachments();
  }

  handleBackToInbox(attachment) {
    var attachments = this.state.cache.filter(function (item) {
      if (item.id == attachment.id) {
        return item
      }
    })

    if (attachments.length == 1) {
      var index = this.state.cache.indexOf(attachments[0])
      this.state.cache.splice(index, 1)
      const { currentPage, itemsPerPage } = this.state;
      InboxActions.fetchInbox({ currentPage, itemsPerPage });
    } else {
      InboxActions.deleteContainerLink(attachment)
    }
  }

  getAttachments(containers, all_attachments) {
    if (containers) {
      containers.forEach(container => {
        all_attachments.push.apply(all_attachments, container.attachments)
        this.getAttachments(container.children, all_attachments)
      })
    }
    return all_attachments
  }

  updateCache(attachments) {
    this.state.cache = _.differenceBy(this.state.cache, attachments, 'id')
  }

  handleUpdateCreateElementDict(payload) {
    const saved = payload?.element ?? payload?.newSample ?? payload?.sample ?? payload;
    // Template responses contain the template first, followed by its saved vessel instances.
    const [element, ...instances] = Array.isArray(saved) ? saved : [saved];
    instances.forEach((instance) => {
      this.updateCache(this.getAttachments(instance.container?.children, []));
    });
    (element?.products || []).forEach((product) => {
      this.updateCache(this.getAttachments(product.container?.children, []));
    });
    this.handleUpdateContainer(element?.container);
  }

  handleUpdateContainer(container) {
    if (!Array.isArray(container?.children)) return;

    this.updateCache(this.getAttachments(container.children, []));
    const { currentPage, itemsPerPage, activeDeviceBoxId } = this.state;
    InboxActions.fetchInbox({ currentPage, itemsPerPage, activeDeviceBoxId });
  }

  handleUpdateCreateElement(element) {
    if (element && element.isEdited && element.container) {
      this.handleUpdateContainer(element.container);
    }
  }

  handleClose({ deleteEl, force }) {
    this.state.deleteEl = deleteEl
  }

  handleConfirmDelete(confirm) {
    if (confirm) {
      this.handleUpdateCreateElement(this.state.deleteEl)
    }
    this.state.deleteEl = null
  }

  handleDeleteElement(result) {
    // if (!result || !result.selecteds) { return null; }
    this.waitFor(ElementStore.dispatchToken);
    const { selecteds } = ElementStore.getState();
    selecteds.forEach(element => this.handleUpdateCreateElement(element));
  }

  handleSetPagination(pagination) {
    const { currentPage } = pagination;
    this.state.currentPage = currentPage;
  }

  setInboxVisible(params) {
    const { inboxVisible } = params;
    this.state.inboxVisible = inboxVisible;
  }

  setActiveDeviceBoxId(deviceBoxId) {
    this.state.activeDeviceBoxId = deviceBoxId;
  }

  sync() {
    const { inbox, cache } = this.state;

    (inbox.children || []).forEach((deviceBox) => {
      (deviceBox.children || []).forEach((dataset) => {
        dataset.attachments = _.differenceBy(dataset.attachments, cache, 'id');
      });
    });
    inbox.unlinked_attachments = _.differenceBy(inbox.unlinked_attachments, cache, 'id');

    this.setState({ inbox });
  }

  countAttachments() {
    const { inbox, cache } = this.state;
    // The server's linked count still includes files assigned in an unsaved analysis,
    // including files from inbox pages that are no longer loaded. Unsorted files
    // have already been removed from unlinked_attachments by sync/removal.
    const pendingLinkedCount = cache.filter((attachment) => attachment.attachable_id != null).length;
    this.state.numberOfAttachments = inbox.inbox_count - pendingLinkedCount + inbox.unlinked_attachments.length;
  }

  handleCheckedAll(params) {
    const { checkedAll } = this.state;
    this.setState(({ checkedAll: params.type }));
    return checkedAll;
  }

  handleCheckedIds(params) {
    const {
      inbox, checkedIds, currentUnsortedBoxPage, dataItemsPerPage,
    } = this.state;
    const unlinkedAttachments = inbox.unlinked_attachments;
    const startIndex = (currentUnsortedBoxPage - 1) * dataItemsPerPage;
    const endIndex = startIndex + dataItemsPerPage;
    const currentAttachments = unlinkedAttachments.slice(startIndex, endIndex);

    if (params.type && params.range === 'child') {
      ArrayUtils.pushUniq(checkedIds, params.ids);
    } else if (params.type === false && params.range === 'child') {
      ArrayUtils.removeFromListByValue(checkedIds || [], params.ids);
    } else if (params.range === 'all' && params.type === true) {
      currentAttachments.forEach((attachment) => ArrayUtils.pushUniq(checkedIds, attachment.id));

      this.handleCheckedAll(params);
    } else if (params.range === 'all' && params.type === false) {
      currentAttachments.forEach((attachment) => ArrayUtils.removeFromListByValue(checkedIds || [], attachment.id));
      this.handleCheckedAll(params);
    }

    // If unsortedBox, remove devicebox attachments from checkedIds
    if (this.state.activeDeviceBoxId === -1) {
      for (let i = checkedIds.length - 1; i >= 0; i--) {
        const checkedId = checkedIds[i];
        const hasCorrespondingAttachment = currentAttachments.some((attachment) => attachment.id === checkedId);
        if (!hasCorrespondingAttachment) {
          checkedIds.splice(i, 1);
        }
      }
    }
  }

  handleCheckedDeviceAll(params) {
    const { checkedDeviceAll, inbox, activeDeviceBoxId } = this.state;

    if (params.range === 'all') {
      if (params.type) {
        const currentDeviceBox = inbox.children.find((deviceBox) => deviceBox.id === activeDeviceBoxId);
        if (currentDeviceBox) {
          const allDatasetIdsFlat = currentDeviceBox.children.map((dataset) => dataset.id);
          const allAttachments = currentDeviceBox.children.reduce((acc, dataset) => {
            acc.push(...dataset.attachments);
            return acc;
          }, []);
          const allAttachmentsFlat = _.flatten(allAttachments).map((attachment) => attachment.id);

          this.setState({
            checkedDeviceIds: allDatasetIdsFlat,
            checkedIds: allAttachmentsFlat,
          });
        }
      } else {
        this.setState({
          checkedDeviceIds: [],
          checkedIds: [],
        });
      }
    }

    this.setState({ checkedDeviceAll: !checkedDeviceAll });
  }

  handleCheckedDeviceIds(params) {
    this.setState({
      checkedDeviceIds: params.checkedDeviceIds,
      checkedIds: params.checkedIds
    });
  }

  handleCheckDeviceAttachments(params) {
    const { checkedIds } = this.state;

    const newCheckedIds = (params.isSelected)
      ? checkedIds.filter((checkedId) => checkedId !== params.ids)
      : [...checkedIds, params.ids];

    this.setState({ checkedIds: newCheckedIds });
  }
}

export default alt.createStore(InboxStore, 'InboxStore');
