import React, { Component } from 'react';
import html2pdf from 'html2pdf.js/src';
import PropTypes from 'prop-types';
import {
  Button, Card, ListGroup, ListGroupItem, Table, Tabs, Tab
} from 'react-bootstrap';
import { findIndex } from 'lodash';
import { List } from 'immutable';
import { StoreContext } from 'src/stores/mobx/RootStore';
import LoadingActions from 'src/stores/alt/actions/LoadingActions';
import ElementActions from 'src/stores/alt/actions/ElementActions';
import DetailActions from 'src/stores/alt/actions/DetailActions';
import Wellplate from 'src/apps/mydb/elements/details/wellplates/designerTab/Wellplate';
import WellplateList from 'src/apps/mydb/elements/details/wellplates/listTab/WellplateList';
import WellplateProperties from 'src/apps/mydb/elements/details/wellplates/propertiesTab/WellplateProperties';
import WellplateDetailsContainers from
  'src/apps/mydb/elements/details/wellplates/analysesTab/WellplateDetailsContainers';
// eslint-disable-next-line import/no-named-as-default
import WellplateDetailsAttachments from
  'src/apps/mydb/elements/details/wellplates/attachmentsTab/WellplateDetailsAttachments';
import Attachment from 'src/models/Attachment';
import Utils from 'src/utilities/Functions';
import UIStore from 'src/stores/alt/stores/UIStore';
import UIActions from 'src/stores/alt/actions/UIActions';
import UserStore from 'src/stores/alt/stores/UserStore';
import MatrixCheck from 'src/components/common/MatrixCheck';
import ElementDetailCard from 'src/apps/mydb/elements/details/ElementDetailCard';
import DetailCardButton from 'src/apps/mydb/elements/details/DetailCardButton';
import ExportSamplesButton from 'src/apps/mydb/elements/details/ExportSamplesButton';
import ElementDetailSortTab from 'src/apps/mydb/elements/details/ElementDetailSortTab';
import { addSegmentTabs } from 'src/components/generic/SegmentDetails';
import PrivateNoteElement from 'src/apps/mydb/elements/details/PrivateNoteElement';
import CommentSection from 'src/components/comments/CommentSection';
import CommentActions from 'src/stores/alt/actions/CommentActions';
import CommentModal from 'src/components/common/CommentModal';
import { commentActivation } from 'src/utilities/CommentHelper';
import { formatTimeStampsOfElement } from 'src/utilities/timezoneHelper';
import WellplateModel from 'src/models/Wellplate';
// eslint-disable-next-line import/no-named-as-default
import VersionsTable from 'src/apps/mydb/elements/details/VersionsTable';
import { EditUserLabels } from 'src/components/UserLabels';

export default class WellplateDetails extends Component {
  /* eslint-disable react/destructuring-assignment */
  // eslint-disable-next-line react/static-property-placement
  static contextType = StoreContext;

  constructor(props) {
    super(props);
    const { wellplate } = props;
    this.state = {
      wellplate,
      activeTab: UIStore.getState().wellplate.activeTab,
      showWellplate: true,
      printing: false,
      printCopy: false,
      visible: List(),
      currentUser: (UserStore.getState() && UserStore.getState().currentUser) || {},
    };
    this.handleWellplateChanged = this.handleWellplateChanged.bind(this);
    this.onUIStoreChange = this.onUIStoreChange.bind(this);
    this.handleSubmit = this.handleSubmit.bind(this);
    this.onTabPositionChanged = this.onTabPositionChanged.bind(this);
    this.handleSegmentsChange = this.handleSegmentsChange.bind(this);
  }

  componentDidMount() {
    const { wellplate } = this.props;
    const { currentUser } = this.state;

    UIStore.listen(this.onUIStoreChange);

    if (MatrixCheck(currentUser.matrix, commentActivation) && !wellplate.isNew) {
      CommentActions.fetchComments(wellplate);
    }
  }

  componentDidUpdate(prevProps) {
    const { wellplate: newWellplate } = this.props;
    const { wellplate: previousWellplate } = prevProps;
    if (newWellplate.id !== previousWellplate.id || newWellplate.updated_at !== previousWellplate.updated_at) {
      this.setState({
        wellplate: newWellplate,
      });
    }
  }

  componentWillUnmount() {
    UIStore.unlisten(this.onUIStoreChange);
  }

  handleSegmentsChange(se) {
    const { wellplate } = this.state;
    if (wellplate.isReadOnly) { return; }

    const { segments } = wellplate;
    const idx = findIndex(segments, (o) => o.segment_klass_id === se.segment_klass_id);
    if (idx >= 0) { segments.splice(idx, 1, se); } else { segments.push(se); }
    wellplate.segments = segments;
    wellplate.changed = true;
    this.setState({ wellplate });
  }

  handleSubmit() {
    const { wellplate } = this.state;
    if (wellplate.isReadOnly) { return; }

    this.context.attachmentNotificationStore.clearMessages();
    LoadingActions.start();
    if (wellplate.isNew) {
      ElementActions.createWellplate(wellplate);
    } else {
      ElementActions.updateWellplate(wellplate);
    }
    if (wellplate.is_new) {
      const force = true;
      DetailActions.close(wellplate, force);
    }
    wellplate.updateChecksum();
  }

  handleWellplateChanged(el) {
    const wellplate = el;
    wellplate.changed = true;
    this.setState({ wellplate });
  }

  printDetails() {
    const { wellplate } = this.state;
    const readoutTitles = wellplate.readout_titles || [];
    const description = (wellplate.description?.ops || [])
      .map((op) => (typeof op.insert === 'string' ? op.insert : '')).join('').trim();
    const filledWells = wellplate.wells
      .filter((well) => well.sample)
      .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);

    return (
      <>
        <p className="mt-3 mb-1">
          {`${wellplate.short_label || ''} · ${wellplate.width} × ${wellplate.height} wells`}
        </p>
        {description && <p>{description}</p>}
        <Table bordered size="sm" className="mt-3">
          <thead>
            <tr>
              <th>Well</th>
              <th>Sample</th>
              <th>Name</th>
              <th>Sum formula</th>
              <th>Molarity (M)</th>
              {readoutTitles.map((title, index) => <th key={`readout-${index}`}>{title}</th>)}
            </tr>
          </thead>
          <tbody>
            {filledWells.map((well) => (
              <tr key={well.id || `${well.position.x}:${well.position.y}`}>
                <td>{well.positionLabel(wellplate.leading_zeros)}</td>
                <td>{well.sample.short_label}</td>
                <td>{[well.sample.name, well.sample.external_label].filter(Boolean).join(' ')}</td>
                <td>{well.sample.molecule_formula}</td>
                <td>{well.sample.molarity_value ? parseFloat(Number(well.sample.molarity_value).toFixed(4)) : ''}</td>
                {readoutTitles.map((title, index) => (
                  <td key={`readout-${index}`}>
                    {[well.readouts?.[index]?.value, well.readouts?.[index]?.unit].filter(Boolean).join(' ')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </Table>
      </>
    );
  }

  handlePrint() {
    if (this.state.printing) { return; }

    this.setState({ printing: true }, () => setTimeout(() => this.setState({ printCopy: true }, () => {
      const done = () => this.setState({ printing: false, printCopy: false });
      const element = document.getElementById('wellplate-print');
      const margin = 10;
      const pageWidth = 297;
      const pageFor = (width, height) => {
        const pageHeight = Math.ceil(((pageWidth - 2 * margin) * height) / width) + 2 * margin;
        return {
          unit: 'mm',
          format: [pageWidth, pageHeight],
          orientation: pageWidth > pageHeight ? 'landscape' : 'portrait',
        };
      };
      const worker = html2pdf()
        .set({
          filename: `${this.state.wellplate.name}-wells.pdf`,
          margin,
          html2canvas: {
            scale: 2,
            width: element.scrollWidth,
            windowWidth: window.innerWidth,
            ignoreElements: (node) => {
              const overlay = document.querySelector('.html2pdf__overlay');
              return !(node.closest('head') || node.closest('.html2pdf__overlay') || node.contains(overlay));
            },
          },
          jsPDF: pageFor(element.scrollWidth, element.scrollHeight),
        })
        .from(element)
        .toCanvas();
      worker
        .get('canvas')
        .then((canvas) => worker.set({ jsPDF: pageFor(canvas.width, canvas.height) }).save())
        .then(done, done);
    }), 50));
  }

  handleWellsChange(wells) {
    const { wellplate } = this.state;
    if (wellplate.isReadOnly) { return; }

    wellplate.wells = wells;
    this.setState({ wellplate });
  }

  handleAddReadout() {
    const { wellplate } = this.state;
    if (wellplate.isReadOnly) { return; }

    wellplate.wells.forEach((well) => {
      well.readouts.push({ value: '', unit: '' });
    });
    this.setState({ wellplate });
  }

  handleRemoveReadout(index) {
    const { wellplate } = this.state;
    if (wellplate.isReadOnly) { return; }

    wellplate.wells.forEach((well) => {
      well.readouts.splice(index, 1);
    });
    this.setState({ wellplate });
  }

  handleChangeProperties(change = {}) {
    const { wellplate } = this.state;
    if (wellplate.isReadOnly) { return; }

    const { type, value } = change;

    if (type === 'name') wellplate.name = value === '' ? 'New Wellplate' : value;
    if (type === 'description') wellplate.description = value;
    if (type === 'readoutTitles') wellplate.readout_titles = value;
    if (type === 'leadingZeros') wellplate.leading_zeros = value;
    if (type === 'size') {
      this.handleSizeChange(value.width, value.height);
      return;
    }

    this.setState({ wellplate });
  }

  /**
   * A resize is its own persisted operation rather than part of the next save.
   *
   * The server reconciles the well rows and refuses a size that would drop a
   * well still holding data, so it has to act on what is actually stored. A
   * wellplate that does not exist yet has nothing stored, so its grid is just
   * rebuilt in memory and goes out with the create request.
   */
  handleSizeChange(width, height) {
    const { wellplate } = this.state;
    if (wellplate.isReadOnly) { return; }

    if (wellplate.isNew) {
      wellplate.changeSize(width, height);
      this.setState({ wellplate });
      return;
    }

    LoadingActions.start();
    ElementActions.resizeWellplate(wellplate.id, width, height);
  }

  handleTabChange(eventKey) {
    const showWellplate = (eventKey === 0);
    this.setState((previousState) => ({ ...previousState, activeTab: eventKey, showWellplate }));
    UIActions.selectTab({ tabKey: eventKey, type: 'wellplate' });
  }

  // handle attachment actions
  handleAttachmentDrop(files) {
    if (this.state.wellplate.isReadOnly) { return; }
    this.setState((prevState) => {
      const newAttachments = files.map((file) => Attachment.fromFile(file));
      const { wellplate } = prevState;

      wellplate.attachments = [
        ...wellplate.attachments || [],
        ...newAttachments
      ];

      wellplate.changed = true;

      return { wellplate };
    });
  }

  handleAttachmentDelete(attachment) {
    const { wellplate } = this.state;
    if (wellplate.isReadOnly) { return; }
    const index = wellplate.attachments.indexOf(attachment);
    wellplate.changed = true;
    wellplate.attachments[index].is_deleted = true;
    this.setState({ wellplate });
  }

  handleAttachmentImport(attachment) {
    const { wellplate } = this.state;
    if (wellplate.isReadOnly) { return; }

    LoadingActions.start();
    const wellplateId = wellplate.id;
    const attachmentId = attachment.id;

    ElementActions.importWellplateSpreadsheet(wellplateId, attachmentId);
  }

  handleAttachmentUndoDelete(attachment) {
    const { wellplate } = this.state;
    if (wellplate.isReadOnly) { return; }
    const index = wellplate.attachments.indexOf(attachment);
    wellplate.attachments[index].is_deleted = false;
    this.setState({ wellplate });
  }

  handleAttachmentDownload(attachment) { // eslint-disable-line class-methods-use-this
    Utils.downloadFile({ contents: `/api/v1/attachments/${attachment.id}`, name: attachment.filename });
  }

  handleAttachmentEdit(attachment) {
    const { wellplate } = this.state;
    if (wellplate.isReadOnly) { return; }
    wellplate.changed = true;
    // update only this attachment
    wellplate.attachments.map((currentAttachment) => {
      if (currentAttachment.id === attachment.id) {
        return attachment;
      }
      return currentAttachment;
    });
    this.setState({ wellplate });
    this.forceUpdate();
  }

  onTabPositionChanged(visible) {
    this.setState({ visible });
  }

  onUIStoreChange(state) {
    if (state.wellplate.activeTab !== this.state.activeTab) {
      this.setState({
        activeTab: state.wellplate.activeTab
      });
    }
  }

  wellplateFooter() {
    const { wellplate, printing } = this.state;
    return (
      <>
        {wellplate && !wellplate.isNew && (
          <ExportSamplesButton type="wellplate" id={wellplate.id} />
        )}
        {printing ? (
          <Button variant="secondary" disabled>
            Printing…
            <i className="fa fa-spinner fa-spin ms-1" />
          </Button>
        ) : (
          <DetailCardButton
            label="Print Wells"
            iconClass="fa fa-print"
            header={false}
            onClick={() => this.handlePrint()}
            disabled={wellplate.size === 0}
          />
        )}
      </>
    );
  }

  render() {
    const { wellplate, showWellplate, visible } = this.state;
    const readoutTitles = wellplate.readout_titles;
    const tabContentsMap = {
      designer: (
        <Tab eventKey="designer" title="Designer" key={`designer_${wellplate.id}`}>
          {
            !wellplate.isNew && <CommentSection section="wellplate_designer" element={wellplate} />
          }
          <Card className="overflow-scroll wellplate-designer-card">
            <Card.Body>
              <Wellplate
                wellplate={wellplate}
                handleWellsChange={(wells) => this.handleWellsChange(wells)}
                readOnly={wellplate.isReadOnly}
              />
            </Card.Body>
          </Card>
        </Tab>
      ),
      list: (
        <Tab eventKey="list" title="List" key={`list_${wellplate.id}`}>
          {
            !wellplate.isNew && <CommentSection section="wellplate_list" element={wellplate} />
          }
          <div className="mb-4">
            <WellplateList
              wells={wellplate.wells}
              readoutTitles={readoutTitles}
              leadingZeros={wellplate.leading_zeros}
              handleLeadingZerosChange={(value) => this.handleChangeProperties({ type: 'leadingZeros', value })}
              handleWellsChange={(w) => this.handleWellsChange(w)}
              readOnly={wellplate.isReadOnly}
            />
          </div>
        </Tab>
      ),
      properties: (
        <Tab eventKey="properties" title="Properties" key={`properties_${wellplate.id}`}>
          {
            !wellplate.isNew && <CommentSection section="wellplate_properties" element={wellplate} />
          }
          <WellplateProperties
            readoutTitles={readoutTitles}
            wellplate={wellplate}
            changeProperties={(c) => this.handleChangeProperties(c)}
            handleAddReadout={(c) => this.handleAddReadout(c)}
            handleRemoveReadout={(c) => this.handleRemoveReadout(c)}
          />
          <EditUserLabels
            element={wellplate}
            fnCb={this.handleWellplateChanged}
          />
          <PrivateNoteElement element={wellplate} disabled={wellplate.isReadOnly} />
          {' '}
          {/* For samples and reactions (<element>): disabled={!<element>.can_update} */}
        </Tab>
      ),
      analyses: (
        <Tab eventKey="analyses" title="Analyses" key={`analyses_${wellplate.id}`}>
          {
            !wellplate.isNew && <CommentSection section="wellplate_analyses" element={wellplate} />
          }
          <ListGroupItem className="pb-2">
            <WellplateDetailsContainers
              wellplate={wellplate}
              setWellplate={(w) => this.setState({ wellplate: w })}
              handleWellplateChanged={this.handleWellplateChanged}
              readOnly={wellplate.isReadOnly}
            />
          </ListGroupItem>
        </Tab>
      ),
      attachments: (
        <Tab eventKey="attachments" title="Attachments" key={`attachments_${wellplate.id}`}>
          <ListGroup fill="true">
            <ListGroupItem>
              <WellplateDetailsAttachments
                wellplate={wellplate}
                attachments={wellplate.attachments}
                onDrop={this.handleAttachmentDrop.bind(this)}
                onDelete={this.handleAttachmentDelete.bind(this)}
                onUndoDelete={this.handleAttachmentUndoDelete.bind(this)}
                onDownload={this.handleAttachmentDownload.bind(this)}
                onImport={this.handleAttachmentImport.bind(this)}
                onEdit={this.handleAttachmentEdit.bind(this)}
                readOnly={wellplate.isReadOnly}
              />
            </ListGroupItem>
          </ListGroup>
        </Tab>
      ),
      history: (
        <Tab
          eventKey="history"
          title="History"
          key={`Versions_Wellplate_${wellplate.id.toString()}`}
        >
          <VersionsTable
            type="wellplates"
            id={wellplate.id}
            element={wellplate}
            parent={this}
            isEdited={wellplate.isEdited}
          />
        </Tab>
      ),
    };

    addSegmentTabs(wellplate, this.handleSegmentsChange, tabContentsMap);

    const tabContents = [];
    visible.forEach((value) => {
      const tabContent = tabContentsMap[value];
      if (tabContent) { tabContents.push(tabContent); }
    });

    // eslint-disable-next-line react/destructuring-assignment
    const activeTab = (this.state.activeTab !== 0 && this.state.activeTab) || visible[0];

    return (
      <ElementDetailCard
        element={wellplate}
        isPendingToSave={wellplate.isPendingToSave}
        saveDisabled={wellplate.isReadOnly}
        title={wellplate.name}
        titleTooltip={formatTimeStampsOfElement(wellplate || {})}
        footerToolbar={this.wellplateFooter()}
        onSave={() => this.handleSubmit()}
        showPrintCode
      >
        <div className="tabs-container--with-borders">
          <ElementDetailSortTab
            type="wellplate"
            availableTabs={Object.keys(tabContentsMap)}
            onTabPositionChanged={this.onTabPositionChanged}
            openedFromCollectionId={this.props.openedFromCollectionId}
          />
          <Tabs
            mountOnEnter
            unmountOnExit
            activeKey={activeTab}
            onSelect={(event) => this.handleTabChange(event)}
            id="wellplateDetailsTab"
            className="has-config-overlay"
          >
            {tabContents}
          </Tabs>
          <CommentModal element={wellplate} />
          {this.state.printCopy && (
            <div style={{ position: 'fixed', left: '-10000px', top: 0 }}>
              <div id="wellplate-print" className="p-3 bg-white" style={{ width: 'max-content' }}>
                <h5>{wellplate.name}</h5>
                <Wellplate wellplate={wellplate} handleWellsChange={() => {}} readOnly forPrint />
                {this.printDetails()}
              </div>
            </div>
          )}
        </div>
      </ElementDetailCard>
    );
  }
}

WellplateDetails.propTypes = {
  wellplate: PropTypes.instanceOf(WellplateModel).isRequired,
  openedFromCollectionId: PropTypes.number,
};

WellplateDetails.defaultProps = {
  openedFromCollectionId: null,
};
