import React, { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Button } from 'react-bootstrap';
import { GenLayerGroups, filterSegmentKlasses } from 'chem-generic-ui';

import ApiClient from 'src/api_clients/ChemotionApiClient';
import DeviceDescriptionFetcher from 'src/fetchers/DeviceDescriptionFetcher';
import UserStore from 'src/stores/alt/stores/UserStore';
import { aviatorNavigation } from 'src/utilities/routesUtils';

const sameId = (a, b) => String(a) === String(b);

const userSegmentKlasses = () => (UserStore.getState() && UserStore.getState().segmentKlasses) || [];

const isShown = (picked) => !!picked.show || picked.show === undefined;

export const detailsFormKlassIds = (deviceDescription, segmentKlasses, withDeleted = false) => {
  const detailIds = filterSegmentKlasses(segmentKlasses, deviceDescription, 'detail').map((k) => String(k.id));
  const ids = [];
  [...(deviceDescription.ontologies || [])]
    .sort((a, b) => a.index - b.index)
    .filter((ontology) => withDeleted || !ontology.is_deleted)
    .forEach((ontology) => (ontology.segments || []).forEach((picked) => {
      const id = String(picked.segment_klass_id);
      if (isShown(picked) && detailIds.includes(id) && !ids.includes(id)) { ids.push(id); }
    }));
  return ids;
};

export const shownSegments = (deviceDescription, segmentKlasses) => {
  const segments = deviceDescription.segments || [];
  return detailsFormKlassIds(deviceDescription, segmentKlasses)
    .map((id) => segments.find((segment) => sameId(segment.segment_klass_id, id)))
    .filter(Boolean);
};

export const setupComponentRows = (setup) => {
  const rows = (setup.setup_descriptions && setup.setup_descriptions.setup) || [];
  return rows.filter((row, i) => row.device_description_id
    && rows.findIndex((r) => sameId(r.device_description_id, row.device_description_id)) === i);
};

const rowLabel = (row) => row.short_label || `Device ${row.device_description_id}`;

const layersOf = (segment) => (segment && segment.properties && segment.properties.layers) || {};

const filterLinks = (segment, keep) => {
  const layers = layersOf(segment);
  const next = { ...layers };
  let changed = false;
  Object.keys(layers)
    .sort((a, b) => (layers[a].position || 0) - (layers[b].position || 0))
    .forEach((name) => {
      const { links } = layers[name];
      if (!links) { return; }
      const kept = links.filter(keep);
      if (kept.length !== links.length) {
        next[name] = { ...layers[name], links: kept };
        changed = true;
      }
    });
  if (!changed) { return segment; }
  return Object.assign(Object.create(Object.getPrototypeOf(segment)), segment, {
    properties: { ...segment.properties, layers: next },
  });
};

export const withoutLinks = (segment, keys) => filterLinks(segment, (key) => !keys.includes(key));

export const linkedElsewhere = (setup, ownKlassId, key, segmentKlasses = userSegmentKlasses()) => {
  const shownIds = detailsFormKlassIds(setup, segmentKlasses, true);
  let where = false;
  (setup.segments || []).some((segment) => {
    if (sameId(segment.segment_klass_id, ownKlassId)) { return false; }
    if (!shownIds.some((id) => sameId(id, segment.segment_klass_id))) { return false; }
    const layer = Object.values(layersOf(segment)).find((l) => (l.links || []).includes(key));
    if (layer) { where = `${segment.klass_label || 'form'} › ${layer.label || layer.key}`; }
    return !!layer;
  });
  return where;
};

const untickedKlassIds = (setup, shownIds) => {
  const ids = [];
  (setup.ontologies || []).forEach((ontology) => (ontology.segments || []).forEach((picked) => {
    const id = String(picked.segment_klass_id);
    if (!isShown(picked) && !shownIds.includes(id) && !ids.includes(id)) { ids.push(id); }
  }));
  return ids;
};

export const tidyLinks = (setup, segmentKlasses = userSegmentKlasses()) => {
  if (segmentKlasses.length < 1) { return null; }
  const segments = setup.segments || [];
  const isSetup = setup.device_class === 'setup';
  const keys = isSetup ? setupComponentRows(setup).map((row) => String(row.device_description_id)) : [];
  const order = isSetup ? detailsFormKlassIds(setup, segmentKlasses, true) : [];
  const unticked = isSetup ? untickedKlassIds(setup, order) : [];
  const seen = new Set();
  const next = segments.map((segment) => (
    !isSetup || unticked.includes(String(segment.segment_klass_id))
      ? filterLinks(segment, () => false)
      : filterLinks(segment, (key) => keys.includes(key))
  ));
  order.forEach((id) => {
    const i = segments.findIndex((segment) => sameId(segment.segment_klass_id, id));
    if (i < 0) { return; }
    next[i] = filterLinks(segments[i], (key) => {
      if (!keys.includes(key) || seen.has(key)) { return false; }
      seen.add(key);
      return true;
    });
  });
  return next.some((segment, i) => segment !== segments[i]) ? next : null;
};

const linkKeys = (segment) => Object.values(layersOf(segment)).flatMap((layer) => layer.links || []);

export const keepLinksUnique = (setup, segment, previousProperties, segmentKlasses = userSegmentKlasses()) => {
  const rows = setupComponentRows(setup);
  const held = linkKeys({ properties: previousProperties });
  const dropped = [];
  const messages = [];
  Object.values(layersOf(segment)).forEach((layer) => (layer.links || []).forEach((key) => {
    if (held.includes(key) || dropped.includes(key)) { return; }
    const row = rows.find((r) => sameId(r.device_description_id, key));
    const where = row && linkedElsewhere(setup, segment.segment_klass_id, key, segmentKlasses);
    if (row && !where) { return; }
    dropped.push(key);
    const label = row ? rowLabel(row) : `Device ${key}`;
    messages.push(where
      ? `${label} was not restored: it is linked in ${where}.`
      : `${label} was not restored: it is no longer in the Setup description.`);
  }));
  return { segment: withoutLinks(segment, dropped), messages };
};

export const componentFromAnswer = (id, answer) => {
  const { status, json } = answer || {};
  if ([401, 403, 404].includes(status)) {
    throw Object.assign(new Error('not available'), { unavailable: true });
  }
  if (!status || status >= 400 || !json || json.error || !json.device_description) {
    throw new Error(`could not load device description ${id}`);
  }
  return DeviceDescriptionFetcher.deviceDescriptionElement(json, id);
};

const fetchComponent = (id) => ApiClient.getJson(`/api/v1/device_descriptions/${id}`, {
  handleResponseSuccess: (response) => response.json()
    .catch(() => null)
    .then((json) => ({ status: response.status, json })),
});

const loadDetailsForms = (id) => fetchComponent(id)
  .then((answer) => shownSegments(componentFromAnswer(id, answer), userSegmentKlasses()));

const sectionNotes = {
  unavailable: 'Component not available (deleted, or no access).',
  failed: 'Could not load this component.',
  empty: 'No Details forms shown in this component.',
};

export const ComponentSection = ({ id, row, unlink }) => {
  const [status, setStatus] = useState('loading');
  const [attempt, setAttempt] = useState(0);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);
  const settle = (next) => { if (mounted.current) { setStatus(next); } };
  const load = (key) => loadDetailsForms(key).then((segments) => {
    settle(segments.length > 0 ? 'shown' : 'empty');
    return segments;
  }, (error) => {
    settle(error.unavailable ? 'unavailable' : 'failed');
    throw error;
  });
  const retry = () => {
    setStatus('loading');
    setAttempt(attempt + 1);
  };

  return (
    <div className="setup-component border rounded">
      <div className="d-flex align-items-center gap-2 p-2 bg-gray-100 border-bottom">
        <i className="fa fa-cube text-primary" />
        <span className="text-muted">Component:</span>
        <Button
          variant="link"
          className="p-0 fw-bold text-nowrap"
          title="Open this device description"
          onClick={() => aviatorNavigation('device_description', id, true, true)}
        >
          {rowLabel(row)}
        </Button>
        {unlink && (
          <Button
            size="xsm"
            variant="danger"
            className="ms-auto"
            title="Unlink this component from the layer"
            onClick={unlink}
          >
            Unlink
          </Button>
        )}
      </div>
      <div className="p-2">
        {sectionNotes[status] && (
          <p className="text-muted mb-0">
            {sectionNotes[status]}
            {status === 'failed' && (
              <Button variant="link" size="sm" className="p-0 ms-2 align-baseline" onClick={retry}>
                Retry
              </Button>
            )}
          </p>
        )}
        {status !== 'unavailable' && status !== 'failed' && (
          <GenLayerGroups key={attempt} id={id} load={load} />
        )}
      </div>
    </div>
  );
};

ComponentSection.propTypes = {
  id: PropTypes.oneOfType([PropTypes.number, PropTypes.string]).isRequired,
  row: PropTypes.object.isRequired,
  unlink: PropTypes.func,
};

ComponentSection.defaultProps = {
  unlink: undefined,
};

export const setupLayerLinks = (getSetup) => {
  const rows = setupComponentRows(getSetup());
  const options = rows.map((row) => ({ key: String(row.device_description_id), label: rowLabel(row) }));
  const render = (key, layer, { unlink } = {}) => {
    const row = rows.find((r) => sameId(r.device_description_id, key)) || { device_description_id: key };
    return <ComponentSection id={key} row={row} unlink={unlink} />;
  };
  const byKlass = new Map();
  return (segmentKlassId) => {
    const id = String(segmentKlassId);
    if (!byKlass.has(id)) {
      byKlass.set(id, {
        label: 'Link Component',
        hint: 'Linked components are shown above this layer\'s fields, in the order you link them. '
          + 'Each component can be linked once per setup.',
        options,
        isLinkedElsewhere: (key) => linkedElsewhere(getSetup(), segmentKlassId, key),
        render,
      });
    }
    return byKlass.get(id);
  };
};
