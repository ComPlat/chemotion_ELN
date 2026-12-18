import React, { useMemo } from 'react';
import { Accordion, Form } from 'react-bootstrap';
import { cloneDeep } from 'lodash';
import { GenInterface, GenUIProvider, filterSegmentKlasses } from 'chem-generic-ui';

import UserStore from 'src/stores/alt/stores/UserStore';
import GenericSGDetails from 'src/components/generic/GenericSGDetails';
import { genericEditMode, isHostReadOnly } from 'src/components/generic/genericEditMode';
import Segment from 'src/models/Segment';
import { rootStore } from 'src/stores/mobx/RootStore';
import {
  keepLinksUnique, setupComponentRows, setupLayerLinks, tidyLinks,
} from 'src/apps/mydb/elements/details/deviceDescriptions/SetupComponents';
import { observer } from 'mobx-react';

const OntologySegmentsList = ({ store, element, isSelection }) => {
  const isSetup = element.device_class === 'setup';

  const componentsKey = isSetup
    ? setupComponentRows(element).map((row) => `${row.device_description_id}:${row.short_label}`).join('|')
    : null;
  const layerLinksFor = useMemo(
    () => (componentsKey === null ? null : setupLayerLinks(() => store.device_description)),
    [componentsKey, store]
  );

  const ontologies = element['ontologies'] || [];
  if (ontologies.length < 1) { return null; }

  const restoreWithUniqueLinks = (restored, previousProperties) => {
    const { segment, messages } = keepLinksUnique(element, restored, previousProperties);
    messages.forEach((message) => rootStore.notificationsStore.add({
      title: 'Link not restored', message, level: 'warning', autoDismiss: 8,
    }));
    return segment;
  };

  const withTidyLinks = (segments, ontologiesNow = element.ontologies) => (
    isSetup && tidyLinks({ ...element, ontologies: ontologiesNow, segments })
  ) || segments;

  let list = [];
  const segmentKlasses = filterSegmentKlasses(
    (UserStore.getState() && UserStore.getState().segmentKlasses) || [],
    element,
    'detail'
  );
  let existingSegment = {}

  const toggleSegment = (segment) => {
    store.toggleSegment(segment);
  }

  const handleSegmentsChange = (segment) => {
    let segments = [...element.segments];
    const sid = segments.findIndex((s) => s.segment_klass_id === segment.segment_klass_id);
    if (sid >= 0) { segments.splice(sid, 1, segment); } else { segments.push(segment); }

    store.changeDeviceDescription('segments', withTidyLinks(segments));
  }

  const changeFormSelection = (index_ontology, index_segment, event) => {
    event.stopPropagation();
    let ontologies = [...element.ontologies];
    ontologies[index_ontology].segments[index_segment].show = event.target.checked;
    store.changeDeviceDescription('ontologies', ontologies);
    const segments = element.segments || [];
    const tidied = withTidyLinks(segments, ontologies);
    if (tidied !== segments) { store.changeDeviceDescription('segments', tidied); }
  }

  const displayGenericSegment = (segment) => {
    const layersLayout = (
      <GenInterface
        generic={segment}
        fnChange={handleSegmentsChange}
        extLayers={[]}
        genId={segment.id}
        isPreview={false}
        isSearch={false}
        isActiveWF
        fnNavi={() => {}}
        expandAll={false}
        editMode={genericEditMode(isHostReadOnly(element))}
      />
    );
    return (
      <GenUIProvider defaultShowOverview={false}>
        <div style={{ margin: '5px' }}>{layersLayout}</div>
      </GenUIProvider>
    );
  }

  const genericFormFields = (rows, ontology, index) => {
    ontology['segments'].forEach((segment, j) => {
      const segmentKlass = segmentKlasses.find((s) => segment['segment_klass_id'] == s.id);
      if (!segmentKlass) { return; }
      existingSegment = element['segments'].find((s) => {
        return segment['segment_klass_id'] === s.segment_klass_id;
      });

      const segmentElement = existingSegment ? existingSegment : Segment.buildEmpty(cloneDeep(segmentKlass));

      if (isSelection) {
        const accordionRowIdent = `segment-row-${j}`;
        const showValue = segment['show'] === undefined ? true : segment['show'];
        rows.push(
          <Accordion
            className="mb-4"
            key={`ontology-row-segments-list-${j}`}
          >
            <Accordion.Item eventKey={accordionRowIdent}>
              <Accordion.Header>
                <div className="d-flex gap-2">
                  <div onClick={(event) => event.stopPropagation()}>
                    <Form.Check
                      type="checkbox"
                      label="Use this form for"
                      checked={showValue}
                      onChange={(event) => changeFormSelection(index, j, event)}
                    />
                  </div>
                  <b>{segmentKlass.label}</b>
                </div>
              </Accordion.Header>
              <Accordion.Body>
                {displayGenericSegment(segmentElement)}
              </Accordion.Body>
            </Accordion.Item>
          </Accordion>
        );
      } else {
        if (segment['show'] || segment['show'] === undefined) {
          rows.push(
            <GenericSGDetails
              key={`ontology-segment-${index}-${segment.segment_klass_id}`}
              uiCtrl
              segment={segmentElement}
              layerLinks={layerLinksFor ? layerLinksFor(segment.segment_klass_id) : null}
              fnRestored={isSetup ? restoreWithUniqueLinks : null}
              klass={segmentKlass}
              onChange={handleSegmentsChange}
              defaultShowOverview={false}
              readOnly={isHostReadOnly(element)}
            />
          );
        }
      }
    });
    return rows;
  }

  const segmentsOfOntologies = () => {
    list = [];

    ontologies
      .sort((a, b) => a.index - b.index)
      .forEach((ontology, index) => {
        let rows = [];
        if (!ontology['segments']) { return null; }
        if (store.ontology_index_for_edit !== index && store.ontology_index_for_edit !== -1) { return null; }

        const detailSegments = ontology['segments'].filter(
          (s) => segmentKlasses.some((klass) => String(klass.id) === String(s['segment_klass_id']))
        );
        if (detailSegments.length < 1) { return null; }
        const showSegment = detailSegments.filter((s) => s['show'] !== false);
        if (showSegment.length < 1 && !isSelection) { return null; }

        let deletedClass = '';
        const accordionIdent = isSelection ? `segment-selection-${index}` : `segment-${index}`;
        let isActive = store.toggable_segments.findIndex(i => i === accordionIdent) === -1;

        if (ontology.is_deleted) {
          deletedClass = ' text-decoration-line-through';
          isActive = false;
        }

        rows = genericFormFields(rows, ontology, index);

        if (isSelection) {
          list.push(<h3 className="mb-4">{ontology.data.label}</h3>);
          list.push(rows);
        } else {
          list.push(
            <Accordion
              className={`mb-4${deletedClass}`}
              activeKey={isActive && accordionIdent}
              onSelect={() => toggleSegment(accordionIdent)}
              key={`ontology-segments-list-${index}`}
            >
              <Accordion.Item eventKey={accordionIdent}>
                <Accordion.Header>
                  {`${ontology.data.label}`}
                </Accordion.Header>
                <Accordion.Body>
                  <div className="mb-3">
                    {rows}
                  </div>
                </Accordion.Body>
              </Accordion.Item>
            </Accordion>
          );
        }
      });
    return list;
  }

  return segmentsOfOntologies();
}

export default observer(OntologySegmentsList);
