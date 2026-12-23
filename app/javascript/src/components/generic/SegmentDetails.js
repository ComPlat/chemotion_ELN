/* eslint-disable no-restricted-globals */
import React from 'react';
import PropTypes from 'prop-types';
import { findIndex, cloneDeep, sortBy } from 'lodash';
import { List } from 'immutable';
import { OverlayTrigger, Tooltip, Tab } from 'react-bootstrap';
import { browseElement, filterSegmentKlasses } from 'chem-generic-ui';
import UIStore from 'src/stores/alt/stores/UIStore';
import UserStore from 'src/stores/alt/stores/UserStore';
import GenericSGDetails from 'src/components/generic/GenericSGDetails';
import Segment from 'src/models/Segment';
import MatrixCheck from 'src/components/common/MatrixCheck';
import ElementActions from 'src/stores/alt/actions/ElementActions';
import { isHostReadOnly } from 'src/components/generic/genericEditMode';
import { capitalizeWords } from 'src/utilities/textHelper';

const EMBED_TAB_NAMES = { properties: 'Properties', scheme: 'Scheme', research_plan: 'Research plan' };

const onNaviClick = (type, id) => {
  const { currentCollection } = UIStore.getState();
  const { genericEls = [] } = UserStore.getState();
  const elementAction = browseElement(currentCollection, false, type, id, genericEls);
  if (elementAction != null && ElementActions[elementAction]) {
    ElementActions[elementAction](id);
  }
};

const getSegmentKlasses = (element, kind) => {
  const all = (UserStore.getState() && UserStore.getState().segmentKlasses) || [];
  return filterSegmentKlasses(all, element, kind);
};

const hiddenSegmentsWithInput = (element, visible, kind = 'tab') => getSegmentKlasses(element, kind)
  .filter((klass) => !visible.includes(klass.label))
  .filter((klass) => {
    const segment = (element.segments || []).find((s) => s.segment_klass_id === klass.id);
    return !!segment && segment.properties?.u_flag !== false;
  })
  .map((klass) => klass.label);

const resolveSegment = (element, klass) => {
  const idx = findIndex(element.segments || [], (o) => o.segment_klass_id === klass.id);
  if (idx > -1) return element.segments[idx];
  return Segment.buildEmpty(cloneDeep(klass));
};

const addSegmentTabs = (element, onChange, contentMap, embedTab, titleMap) => {
  const currentUser = (UserStore.getState() && UserStore.getState().currentUser) || {};
  const uiCtrl = MatrixCheck(currentUser.matrix, 'segment');
  if (!uiCtrl) return;
  getSegmentKlasses(element, 'tab').forEach((klass) => {
    const ttl = <Tooltip id="tooltip">{klass.desc}</Tooltip>;
    const idx = findIndex(
      element.segments || [],
      (o) => o.segment_klass_id === klass.id
    );
    if (idx < 0 && !klass.is_active) return;
    const segment = idx > -1
      ? element.segments[idx]
      : Segment.buildEmpty(cloneDeep(klass));
    const title = (
      <OverlayTrigger placement="bottom" delayShow={1000} overlay={ttl}>
        <div>{klass.label}</div>
      </OverlayTrigger>
    );
    // eslint-disable-next-line no-param-reassign
    contentMap[klass.label] = (
      <Tab
        eventKey={klass.label}
        key={`${element.type}_${element.id}_${klass.id}`}
        title={title}
      >
        <GenericSGDetails
          uiCtrl
          segment={segment}
          klass={klass}
          onChange={onChange}
          fnNavi={onNaviClick}
          readOnly={isHostReadOnly(element)}
        />
      </Tab>
    );
  });
  if (!embedTab) return;
  getSegmentKlasses(element, embedTab).forEach((klass) => {
    const has = (element.segments || []).some((o) => o.segment_klass_id === klass.id);
    if (!has && !klass.is_active) return;
    if (Object.prototype.hasOwnProperty.call(contentMap, klass.label)) return;
    // eslint-disable-next-line no-param-reassign
    contentMap[klass.label] = null;
    if (!titleMap) return;
    // eslint-disable-next-line no-param-reassign
    titleMap[klass.label] = (
      <>
        {capitalizeWords(klass.label)}
        {' '}
        <small className="text-muted">{`(in ${EMBED_TAB_NAMES[embedTab]} tab)`}</small>
      </>
    );
  });
};

const SegmentTabs = (element, onChange) => {
  const result = {};
  const currentUser = (UserStore.getState() && UserStore.getState().currentUser) || {};
  const uiCtrl = MatrixCheck(currentUser.matrix, 'segment');
  if (!uiCtrl) return {};
  getSegmentKlasses(element, 'tab').forEach((klass) => {
    const ttl = <Tooltip id="tooltip">{klass.desc}</Tooltip>;
    const idx = findIndex(element.segments || [], (o) => o.segment_klass_id === klass.id);
    if (idx < 0 && !klass.is_active) return;
    const segment = resolveSegment(element, klass);
    const title = (
      <OverlayTrigger placement="bottom" delayShow={1000} overlay={ttl}>
        <div>{klass.label}</div>
      </OverlayTrigger>
    );

    const tabKey = klass.label;
    result[tabKey] = () => (
      <Tab eventKey={tabKey} key={tabKey} title={title}>
        <GenericSGDetails
          uiCtrl={uiCtrl}
          segment={segment}
          klass={klass}
          onChange={onChange}
          fnNavi={onNaviClick}
          readOnly={isHostReadOnly(element)}
        />
      </Tab>
    );
  });
  return result;
};

function PropertiesSegments({
  element, onChange, kind, visible, showHiddenWithInput
}) {
  const currentUser = (UserStore.getState() && UserStore.getState().currentUser) || {};
  const uiCtrl = MatrixCheck(currentUser.matrix, 'segment');
  if (!uiCtrl) return null;
  const shown = visible && showHiddenWithInput
    ? visible.concat(hiddenSegmentsWithInput(element, visible, kind))
    : visible;
  const applicable = getSegmentKlasses(element, kind);
  const klasses = shown
    ? sortBy(
      applicable.filter((klass) => shown.includes(klass.label)),
      (klass) => shown.indexOf(klass.label)
    )
    : applicable;
  if (!klasses.length) return null;
  return (
    <div className="properties-segments">
      {klasses.map((klass) => {
        const idx = findIndex(
          element.segments || [],
          (o) => o.segment_klass_id === klass.id
        );
        if (idx < 0 && !klass.is_active) return null;
        const segment = resolveSegment(element, klass);
        return (
          <div
            className="mt-3"
            key={`prop_seg_${element.type}_${element.id}_${klass.id}`}
          >
            <div className="fw-bold border-bottom mb-2">{klass.label}</div>
            <GenericSGDetails
              uiCtrl
              segment={segment}
              klass={klass}
              onChange={onChange}
              fnNavi={onNaviClick}
              defaultShowOverview={false}
              readOnly={isHostReadOnly(element)}
            />
          </div>
        );
      })}
    </div>
  );
}

PropertiesSegments.propTypes = {
  // eslint-disable-next-line react/forbid-prop-types
  element: PropTypes.object.isRequired,
  onChange: PropTypes.func.isRequired,
  kind: PropTypes.string,
  visible: PropTypes.instanceOf(List),
  showHiddenWithInput: PropTypes.bool,
};

PropertiesSegments.defaultProps = {
  kind: 'properties',
  visible: null,
  showHiddenWithInput: true,
};

export {
  SegmentTabs, addSegmentTabs, PropertiesSegments, hiddenSegmentsWithInput
};
