import alt from 'src/stores/alt/alt';
import LoadingActions from 'src/stores/alt/actions/LoadingActions';
import InboxFetcher from 'src/fetchers/InboxFetcher';
import AttachmentFetcher from 'src/fetchers/AttachmentFetcher';
import ContainerFetcher from 'src/fetchers/ContainerFetcher';

class InboxActions {
  constructor() {
    this.containerRequestId = 0;
    this.latestContainerRequests = {};
  }

  deleteContainerLinkUnselected(params) {
    return (dispatch) => {
      ContainerFetcher.deleteContainerLinkUnselected(params)
        .then((result) => {
          dispatch(result);
        }).catch((errorMessage) => {
          console.log(errorMessage);
        });
    };
  }

  toggleInboxModal() {
    return null
  }

  showInboxModal() {
    return null;
  }

  changeInboxFilter(filter) {
    return filter;
  }

  changeInboxSize(size) {
    return size;
  }

  checkedAll(params) {
    return params;
  }

  handleCheckedAll(params) {
    return params;
  }

  checkedIds(params) {
    return params;
  }

  checkedDeviceAll(params) {
    return params;
  }

  checkedDeviceIds(params) {
    return params;
  }

  checkDeviceAttachments(params) {
    return params;
  }

  prevClick() {
    return null;
  }

  nextClick() {
    return null;
  }

  fetchInbox(queryParams = {}) {
    return (dispatch) => {
      InboxFetcher.fetchInbox(false, queryParams)
        .then((result) => {
          dispatch({
            inbox: result.inbox,
            activeDeviceBoxId: queryParams.activeDeviceBoxId,
            currentContainerPage: queryParams.currentContainerPage,
          });
        }).catch((errorMessage) => {
          console.log(errorMessage);
        });
    };
  }

  fetchInboxCount() {
    return (dispatch) => {
      InboxFetcher.fetchInbox(true)
        .then((result) => {
          dispatch(result.inbox);
        }).catch((errorMessage) => {
          console.log(errorMessage);
        });
    };
  }

  fetchInboxContainer(containerId, currentContainerPage) {
    this.containerRequestId += 1;
    const requestId = this.containerRequestId;
    this.latestContainerRequests[containerId] = requestId;
    return (dispatch) => {
      InboxFetcher.fetchInboxByContainer(containerId, currentContainerPage)
        .then((result) => {
          if (requestId !== this.latestContainerRequests[containerId]) {
            LoadingActions.stop();
            return;
          }
          dispatch({
            inbox: result.inbox,
            currentContainerPage,
            containerId,
            isLatestContainerRequest: requestId === this.containerRequestId,
          });
        }).catch((errorMessage) => {
          LoadingActions.stop();
          console.log(errorMessage);
        });
    };
  }

  fetchInboxUnsorted() {
    return (dispatch) => {
      InboxFetcher.fetchInboxUnsorted()
        .then((result) => {
          dispatch(result.inbox);
        }).catch((errorMessage) => {
          console.log(errorMessage);
        });
    };
  }

  removeAttachmentFromList(attachment) {
    return attachment;
  }

  removeUnlinkedAttachmentFromList(attachment) {
    return attachment;
  }

  removeDatasetFromList(dataset) {
    return dataset;
  }

  setInboxPagination(pagination) {
    return pagination;
  }

  setInboxVisible(inboxVisible) {
    return inboxVisible;
  }

  setActiveDeviceBoxId(deviceBoxId) {
    this.latestContainerRequests = {};
    return deviceBoxId;
  }

  deleteAttachment(params, fromUnsorted = false) {
    return (dispatch) => {
      AttachmentFetcher.deleteAttachment(params)
        .then((result) => {
          dispatch({
            result,
            fromUnsorted,
          });
        }).catch((errorMessage) => {
          console.log(errorMessage);
        });
    };
  }

  bulkDeleteAttachments(attachmentIdsToDelete, fromUnsorted = false) {
    return (dispatch) => {
      // Create a copy to avoid mutation issues (checkedIds.length = 0 in UnsortedBox)
      const idsToDelete = Array.isArray(attachmentIdsToDelete) ? [...attachmentIdsToDelete] : attachmentIdsToDelete;
      AttachmentFetcher.bulkDeleteAttachments(idsToDelete)
        .then((result) => {
          dispatch({
            result,
            attachmentIdsToDelete: idsToDelete,
            fromUnsorted,
          });
        }).catch((errorMessage) => {
          console.log(errorMessage);
        });
    };
  }

  deleteContainerLink(params) {
    return (dispatch) => {
      AttachmentFetcher.deleteContainerLink(params)
        .then((result) => {
          dispatch(result);
        }).catch((errorMessage) => {
          console.log(errorMessage);
        });
    };
  }

  deleteContainer(params) {
    return (dispatch) => {
      ContainerFetcher.deleteContainer(params)
        .then((result) => {
          dispatch({
            result,
            id: params.id,
          });
        }).catch((errorMessage) => {
          console.log(errorMessage);
        });
    };
  }

  backToInbox(attachment) {
    return attachment
  }

}

export default alt.createActions(InboxActions);
