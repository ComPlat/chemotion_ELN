/* eslint-disable react/destructuring-assignment, react/sort-comp */
import React, { Component } from 'react';
import PropTypes from 'prop-types';
import { OverlayTrigger, Tooltip, Button } from 'react-bootstrap';
import AppModal from 'src/components/common/AppModal';
import AttachmentFetcher from 'src/fetchers/AttachmentFetcher';
import { stopEvent } from 'src/utilities/DomHelper';
import {
  fetchImageSrcByAttachmentId,
  getContainerImageData,
  isPreviewableAttachment,
} from 'src/utilities/imageHelper';

const DEFAULT_NO_ATTACHMENT = '/images/wild_card/no_attachment.svg';
const DEFAULT_UNAVAILABLE = '/images/wild_card/not_available.svg';

// Valid, displayable image src. (The upstream `[object Object]` leak from
// fetchImageSrcByAttachmentId's error path should be fixed there, not masked here.)
const isValidImageSrc = (src) => typeof src === 'string' && src.length > 0;

// Font-awesome icon for an attachment that has no rendered thumbnail, by extension.
export const fileIconClass = (filename) => {
  const ext = (filename || '').split('.').pop().toLowerCase();
  if (ext === 'pdf') return 'fa-file-pdf-o';
  if (['doc', 'docx', 'odt'].includes(ext)) return 'fa-file-word-o';
  if (['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return 'fa-file-excel-o';
  if (['zip', 'gz', 'tar', '7z', 'rar'].includes(ext)) return 'fa-file-archive-o';
  return 'fa-file-o';
};

export default class ImageModal extends Component {
  // Resolve effective inputs from `container` (analysis mode) or `attachment` (single image).
  // Usable before `this` is set up (called from the constructor).
  static derive(props) {
    if (props.container) {
      const {
        previewAttachment, candidates, candidateIds, preferredId,
      } = getContainerImageData(props.container);
      return {
        attachment: previewAttachment, candidates, candidateIds, preferredId,
      };
    }
    // single-image mode (e.g. element table/list thumbnails): no carousel, no preferred
    return {
      attachment: props.attachment, candidates: [], candidateIds: [], preferredId: null,
    };
  }

  constructor(props) {
    super(props);
    this.mounted = false;
    const { preferredId } = ImageModal.derive(props);
    this.state = {
      showModal: false,
      isPdf: false,
      isLoading: false,
      thumbnail: '', // grey-area preview src (= preferred, else default)
      thumbnails: [], // carousel: [{ id, filename, thumbnail }]
      preferredId, // persisted preferred id (shared across viewers)
      selectedId: null, // currently previewed-large id (transient, not persisted)
      modalPreviewSrc: '', // full-res src shown large in the modal main area
    };

    this.handleModalShow = this.handleModalShow.bind(this);
    this.handleModalClose = this.handleModalClose.bind(this);
    this.handleImageError = this.handleImageError.bind(this);
    this.fetchPreviewThumbnail = this.fetchPreviewThumbnail.bind(this);
  }

  componentDidMount() {
    this.mounted = true;
    this.fetchPreviewThumbnail();
  }

  componentDidUpdate(prevProps) {
    const prev = ImageModal.derive(prevProps);
    const curr = ImageModal.derive(this.props);

    const attachmentChanged = prev.attachment?.id !== curr.attachment?.id;
    const preferredChanged = prev.preferredId !== curr.preferredId;
    const idsChanged = prev.candidateIds.length !== curr.candidateIds.length
      || !prev.candidateIds.every((id, i) => id === curr.candidateIds[i]);

    if (preferredChanged) this.setState({ preferredId: curr.preferredId });
    if (attachmentChanged || preferredChanged || idsChanged
      || prevProps.useOriginalImage !== this.props.useOriginalImage) this.fetchPreviewThumbnail();
  }

  componentWillUnmount() {
    this.mounted = false;
  }

  handleImageError() {
    this.setState({ modalPreviewSrc: DEFAULT_UNAVAILABLE });
  }

  handleModalClose(e) {
    stopEvent(e);
    // Pure no-op on cancel: nothing is mutated or persisted by previewing.
    this.setState({ showModal: false });
  }

  // A single attachment the server marked as not previewable (e.g. a thumbnailed office or
  // video file) keeps its thumbnail and hover preview, but GET image/:id can't serve it, so
  // the click is left to the parent instead of opening an empty modal.
  isClickable() {
    if (this.props.disableClick) return false;
    return Boolean(this.props.container) || isPreviewableAttachment(this.props.attachment);
  }

  handleModalShow(e) {
    if (!this.isClickable()) return;
    stopEvent(e);
    const { attachment, candidateIds, preferredId } = ImageModal.derive(this.props);

    // Not-yet-uploaded attachments have a client-side uuid, not a server id: there's
    // nothing to fetch yet, so show the local blob preview instead.
    if (attachment?.is_new || attachment?.is_pending) {
      const isImage = attachment?.file?.type?.startsWith('image/');
      this.setState({
        showModal: true,
        selectedId: null,
        preferredId,
        modalPreviewSrc: isImage ? attachment?.preview : DEFAULT_UNAVAILABLE,
      });
      return;
    }

    // Fall back to the first candidate so a PDF-only analysis (no thumbnailed default) still
    // opens on a selectable attachment.
    // The default attachment is picked by thumb, which office/video/3D files also have, so
    // don't open on it if the server has marked it as not previewable.
    const selectedId = preferredId
      || (attachment?.id && isPreviewableAttachment(attachment) ? Number(attachment.id) : null)
      || candidateIds[0]
      || null;
    this.setState({
      showModal: true, selectedId, preferredId, modalPreviewSrc: '',
    });
    this.fetchCarouselThumbnails();
    if (selectedId) this.fetchLargeImage(selectedId);
  }

  // grey-area preview (preferred, else default attachment)
  async fetchPreviewThumbnail() {
    const { attachment, candidates, preferredId } = ImageModal.derive(this.props);
    try {
      // Properties can show the original image instead of the square, padded thumbnail.
      if (this.props.useOriginalImage && !this.props.container && attachment?.id
        && !attachment.is_new && !attachment.is_pending && isPreviewableAttachment(attachment)) {
        this.setState({ thumbnail: `/api/v1/attachments/image/${encodeURIComponent(attachment.id)}` });
        return;
      }
      // A preferred file without a thumbnail (e.g. a PDF whose thumbnail wasn't generated) has
      // nothing to show here, so the header falls back to the default attachment; the
      // preference still decides what the modal opens on.
      const preferred = candidates.find((c) => c.id === preferredId);
      if (preferred?.thumb) {
        const src = await fetchImageSrcByAttachmentId(preferredId);
        if (!this.mounted) return;
        this.setState({ thumbnail: src });
        return;
      }
      if (attachment?.thumb) {
        const src = await fetchImageSrcByAttachmentId(attachment.id);
        if (!this.mounted) return;
        this.setState({ thumbnail: src });
      } else if (attachment?.is_new || attachment?.is_pending) {
        const isImage = attachment?.file?.type?.startsWith('image/');
        this.setState({ thumbnail: isImage ? attachment?.preview : DEFAULT_UNAVAILABLE });
      } else {
        this.setState({ thumbnail: DEFAULT_NO_ATTACHMENT });
      }
    } catch (err) {
      if (!this.mounted) return;
      // eslint-disable-next-line no-console
      console.error('Failed to fetch preview thumbnail', err);
      this.setState({ thumbnail: DEFAULT_UNAVAILABLE });
    }
  }

  // carousel of all selectable thumbnails
  fetchCarouselThumbnails() {
    const { candidates, candidateIds } = ImageModal.derive(this.props);
    if (!candidateIds.length) {
      this.setState({ thumbnails: [] });
      return;
    }
    const nameById = new Map(candidates.map((c) => [c.id, c.filename]));
    AttachmentFetcher.fetchThumbnails(candidateIds)
      .then((result) => {
        if (!this.mounted) return;
        const thumbnails = (result.thumbnails || []).map(({ id, thumbnail }) => ({
          id,
          filename: nameById.get(id) || '',
          // null when the attachment has no rendered thumbnail (e.g. PDF without a
          // generated preview) — the carousel then shows a typed file-icon placeholder.
          thumbnail: (typeof thumbnail === 'string' && thumbnail.length > 0)
            ? `data:image/png;base64,${thumbnail}`
            : null,
        }));
        this.setState({ thumbnails });
      })
      .catch((err) => {
        if (!this.mounted) return;
        // eslint-disable-next-line no-console
        console.error('Failed to fetch thumbnails', err);
        this.setState({ thumbnails: [] });
      });
  }

  // full-resolution large display of the selected image; the spinner covers the load.
  fetchLargeImage(id) {
    this.setState({ isLoading: true, isPdf: false });
    AttachmentFetcher.fetchImageAttachment({ id })
      .then((result) => {
        if (!this.mounted) return;
        if (!result?.data) throw new Error('No image data');
        this.setState({
          modalPreviewSrc: result.data,
          isPdf: result.type === 'application/pdf',
          isLoading: false,
        });
      })
      .catch((err) => {
        if (!this.mounted) return;
        // eslint-disable-next-line no-console
        console.error('Failed to fetch full image', err);
        this.setState({ isLoading: false, modalPreviewSrc: DEFAULT_UNAVAILABLE });
      });
  }

  // click a thumbnail = preview large only; never persists
  handleSelectThumbnail = (thumb) => {
    if (thumb.id === this.state.selectedId) return; // already showing this image
    this.setState({ selectedId: thumb.id });
    this.fetchLargeImage(thumb.id);
  };

  handleThumbKeyDown = (e, thumb) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      this.handleSelectThumbnail(thumb);
    }
  };

  // explicit, separate action = persist preferred (shared across viewers)
  handleSetPreferred = () => {
    const { selectedId, preferredId } = this.state;
    if (!selectedId || selectedId === preferredId) return;
    this.setState({ preferredId: selectedId });
    this.props.onPreferredThumbnailChange(selectedId); // parent writes metadata + persists
    this.fetchPreviewThumbnail(); // refresh grey-area preview to the new preferred
  };

  // drop the preferred image: the header goes back to the default (see getAttachmentFromContainer)
  handleUseDefault = () => {
    if (!this.state.preferredId) return;
    this.setState({ preferredId: null });
    this.props.onPreferredThumbnailChange(null); // parent writes metadata + persists
    this.fetchPreviewThumbnail();
  };

  showPopObject() {
    const { thumbnail } = this.state;
    const { attachment } = ImageModal.derive(this.props);
    return (
      <Tooltip id="popObject" className="large-preview-modal">
        <img
          src={isValidImageSrc(thumbnail) ? thumbnail : DEFAULT_UNAVAILABLE}
          alt={attachment?.filename}
        />
      </Tooltip>
    );
  }

  // vertical rail: flex: 0 0 auto (fixed width, doesn't grow into the preview column).
  // The "set as preferred" action lives here, over the thumbnail list it acts on; the
  // list itself scrolls internally so the rail scales to analyses with many attachments.
  renderCarousel() {
    const { thumbnails, selectedId, preferredId } = this.state;
    if (!thumbnails.length) return null;
    const canSetPreferred = selectedId && selectedId !== preferredId;
    return (
      <div className="d-flex flex-column" style={{ flex: '0 0 auto' }}>
        <div className="d-flex flex-column align-items-center gap-1 mb-2" style={{ flex: '0 0 auto' }}>
          <Button
            variant="primary"
            size="sm"
            disabled={!canSetPreferred}
            onClick={this.handleSetPreferred}
          >
            <i className="fa fa-star me-1" />
            {preferredId && selectedId === preferredId ? 'Preferred image' : 'Set as preferred'}
          </Button>
          {preferredId && (
            <Button
              variant="link"
              size="sm"
              className="p-0"
              title="Clear the preferred image: show a combined spectra image, else the latest updated file"
              onClick={this.handleUseDefault}
            >
              Use default
            </Button>
          )}
        </div>
        <div
          className="d-flex flex-column flex-nowrap align-items-center gap-2 p-2"
          style={{ flex: '1 1 auto', overflowY: 'auto' }}
        >
          {thumbnails.map((thumb) => {
            const isPreferred = thumb.id === preferredId;
            const isSelected = thumb.id === selectedId;
            const cls = isSelected ? 'border-2 border-primary' : 'border border-secondary';
            return (
              <div
                key={thumb.id}
                className={`d-flex flex-column align-items-center p-1 rounded bg-white ${cls}`}
                style={{
                  cursor: 'pointer', width: 80, flex: '0 0 auto', height: 96,
                }}
                role="button"
                tabIndex={0}
                title={`${thumb.filename || `attachment ${thumb.id}`}${isPreferred ? ' (current preferred)' : ''}`}
                onClick={() => this.handleSelectThumbnail(thumb)}
                onKeyDown={(e) => this.handleThumbKeyDown(e, thumb)}
              >
                {isValidImageSrc(thumb.thumbnail) ? (
                  <img
                    src={thumb.thumbnail}
                    alt={thumb.filename || `attachment ${thumb.id}`}
                    style={{ width: 56, height: 56, objectFit: 'cover' }}
                  />
                ) : (
                  // no rendered thumbnail (e.g. PDF without a generated preview)
                  <div
                    className="d-flex align-items-center justify-content-center text-body-tertiary"
                    style={{ width: 56, height: 56 }}
                  >
                    <i className={`fa ${fileIconClass(thumb.filename)} fa-2x`} aria-hidden="true" />
                  </div>
                )}
                <span
                  className="text-truncate w-100 text-center"
                  style={{ fontSize: '0.6rem', lineHeight: 1.1 }}
                >
                  {isPreferred && <i className="fa fa-star text-primary me-1" />}
                  {thumb.filename || `#${thumb.id}`}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  renderPreviewBox() {
    const { isLoading, thumbnail } = this.state;
    const { imageStyle } = this.props;
    const { attachment } = ImageModal.derive(this.props);
    if (isLoading) {
      return (
        <div
          className="d-flex justify-content-center align-items-center"
          style={{ width: imageStyle?.width || 120, height: imageStyle?.height || 120, ...imageStyle }}
        >
          <div className="spinner-border text-primary" role="status">
            <span className="visually-hidden">Loading...</span>
          </div>
        </div>
      );
    }
    return (
      <img
        src={isValidImageSrc(thumbnail) ? thumbnail : DEFAULT_UNAVAILABLE}
        alt={attachment?.filename}
        style={{ ...imageStyle }}
        onError={() => this.setState({ thumbnail: DEFAULT_UNAVAILABLE })}
      />
    );
  }

  render() {
    const { showPop, popObject, placement = 'right', disableHover } = this.props;
    const {
      isPdf, isLoading, modalPreviewSrc, selectedId,
    } = this.state;
    const { attachment, candidates } = ImageModal.derive(this.props);
    // Filename of the image currently shown large (any file type). Folded into the modal
    // title (rather than its own caption band in the body) to reclaim body height.
    const selectedFilename = candidates.find((c) => c.id === selectedId)?.filename
      || attachment?.filename || '';
    const modalTitle = selectedFilename ? (
      <span className="d-flex align-items-center gap-2" style={{ minWidth: 0 }}>
        <span className="text-truncate">{popObject.title}</span>
        <span
          className="text-body-secondary text-truncate"
          style={{ fontSize: '0.85em', fontWeight: 400 }}
          title={selectedFilename}
        >
          <i className="fa fa-file-o me-1" aria-hidden="true" />
          {selectedFilename}
        </span>
      </span>
    ) : popObject.title;

    if (showPop) {
      return <div className="preview-table">{this.renderPreviewBox()}</div>;
    }

    const clickProps = this.isClickable() ? {
      onClick: this.handleModalShow,
      onKeyPress: this.handleModalShow,
      role: 'button',
      tabIndex: 0,
    } : {};

    return (
      <div>
        <div
          className="preview-table"
          {...clickProps}
        >
          {isLoading || disableHover ? this.renderPreviewBox() : (
            <OverlayTrigger placement={placement} overlay={this.showPopObject()}>
              {this.renderPreviewBox()}
            </OverlayTrigger>
          )}
        </div>

        <AppModal
          title={modalTitle}
          show={this.state.showModal}
          onHide={this.handleModalClose}
          dialogClassName="noticeModal"
          size="xxxl"
          scrollable
          bodyClassName="d-flex flex-column"
          closeLabel="Close"
          showFooter
        >
          {/* landscape body: rail (fixed width, scrolls) + preview (grows). Sized by flex
              against the (now-scrollable) modal body instead of a guessed vh figure, so
              header/footer stay put and only this row scrolls if it ever doesn't fit. */}
          <div className="d-flex flex-row gap-2 flex-grow-1" style={{ minHeight: 0 }}>
            {this.renderCarousel()}
            {/* flex-grown preview container: with the `centered` modal not stretching
                .modal-content to fill the dialog, nothing here has a definite height, so
                percentage heights don't resolve — the box just hugs its child's own size. */}
            <div
              className="d-flex justify-content-center align-items-center bg-light rounded position-relative"
              style={{ flex: '1 1 auto', minWidth: 0, minHeight: 0 }}
            >
              {isLoading ? (
                <div className="spinner-border text-primary" role="status">
                  <span className="visually-hidden">Loading...</span>
                </div>
              ) : isPdf && modalPreviewSrc ? (
                // <img> falls back to its intrinsic aspect ratio when height:100% can't
                // resolve, so the box still hugs a sensible size; an iframe has no such
                // fallback and collapses to the browser's tiny default, so it alone needs
                // an explicit (always-resolvable) height to render at a usable size.
                <iframe
                  src={modalPreviewSrc}
                  style={{ border: 'none', width: '100%', height: '70vh' }}
                  title="PDF Viewer"
                />
              ) : (
                <img
                  src={isValidImageSrc(modalPreviewSrc) ? modalPreviewSrc : DEFAULT_UNAVAILABLE}
                  style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                  alt={attachment?.filename}
                  onError={this.handleImageError}
                />
              )}
            </div>
          </div>
        </AppModal>
      </div>
    );
  }
}

ImageModal.propTypes = {
  // analysis mode (preferred): everything is derived from the container
  container: PropTypes.shape({
    name: PropTypes.string,
    children: PropTypes.arrayOf(PropTypes.shape({})),
    extended_metadata: PropTypes.shape({}),
  }),
  onPreferredThumbnailChange: PropTypes.func,
  // single-image mode (mutually exclusive with `container`): element table/list thumbnails
  attachment: PropTypes.shape({
    id: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    filename: PropTypes.string,
    thumb: PropTypes.bool,
    identifier: PropTypes.string,
    is_new: PropTypes.bool,
    is_pending: PropTypes.bool,
    file: PropTypes.shape({
      type: PropTypes.string,
      preview: PropTypes.string,
    }),
  }),
  popObject: PropTypes.shape({
    title: PropTypes.string,
  }).isRequired,
  placement: PropTypes.string,
  disableClick: PropTypes.bool,
  disableHover: PropTypes.bool,
  useOriginalImage: PropTypes.bool,
  imageStyle: PropTypes.shape({
    width: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    height: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
  }),
  showPop: PropTypes.bool,
};

ImageModal.defaultProps = {
  container: null,
  attachment: null,
  onPreferredThumbnailChange: () => { },
  placement: 'right',
  disableClick: false,
  disableHover: false,
  useOriginalImage: false,
  imageStyle: {},
  showPop: false,
};
