import React, {
  useCallback, useEffect, useMemo, useRef, useState,
} from 'react';
import PropTypes from 'prop-types';
import {
  Alert, Button, Form, Spinner,
} from 'react-bootstrap';
import ElementGraphFetcher from 'src/fetchers/ElementGraphFetcher';
import ElementGraphCanvas from 'src/apps/mydb/elements/details/elementGraph/ElementGraphCanvas';
import ElementGraphRelationFilter from 'src/apps/mydb/elements/details/elementGraph/ElementGraphRelationFilter';
import {
  filterGraph, loadHiddenGroups, saveHiddenGroups,
} from 'src/apps/mydb/elements/details/elementGraph/elementGraphFilter';

const DEFAULT_RADIUS = 5;
const RADIUS_OPTIONS = Array.from({ length: 10 }, (_, i) => i + 1);
const ROOT_TYPES = ['sample', 'reaction', 'wellplate', 'research_plan', 'screen', 'element'];
const NATIVE_TYPES = ['sample', 'reaction', 'wellplate', 'research_plan', 'screen'];

// Maps the client model type to the API element_type. Anything that is not a
// native element is a generic element ('element').
const toApiType = (type) => {
  if (type === 'researchPlan' || type === 'research_plans') return 'research_plan';
  return NATIVE_TYPES.includes(type) ? type : 'element';
};

const ElementGraphTab = ({ element, elementType }) => {
  const apiType = toApiType(elementType || element.type);
  const [radius, setRadius] = useState(DEFAULT_RADIUS);
  const [graph, setGraph] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [rootOverride, setRootOverride] = useState(null);
  const [originLabel, setOriginLabel] = useState(null);
  const [hiddenGroups, setHiddenGroups] = useState(loadHiddenGroups);
  const requestCounter = useRef(0);

  const rootType = rootOverride ? rootOverride.type : apiType;
  const rootId = rootOverride ? rootOverride.id : element.id;

  const load = useCallback(() => {
    requestCounter.current += 1;
    const requestId = requestCounter.current;
    setLoading(true);
    setError(null);
    ElementGraphFetcher.fetch({ elementType: rootType, elementId: rootId, radius })
      .then((result) => {
        if (requestId !== requestCounter.current) return;
        setGraph(result);
        setLoading(false);
        if (!rootOverride) {
          const rootNode = result.nodes.find((n) => n.id === result.root);
          setOriginLabel(rootNode ? rootNode.label : null);
        }
      })
      .catch((e) => {
        if (requestId !== requestCounter.current) return;
        setError(e?.message || 'Unable to load the graph');
        setLoading(false);
      });
  // rootOverride is covered by rootType/rootId
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rootType, rootId, radius]);

  // A different element resets any re-rooting.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRootOverride(null);
  }, [element.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load, element.updated_at]);

  // Stable identity: the canvas memoizes its layout on this callback.
  const onRecenter = useCallback((node) => {
    if (!node || !ROOT_TYPES.includes(node.type)) return;
    setRootOverride({ type: node.type, id: node.element_id, label: node.label });
  }, []);

  const onFilterChange = useCallback((next) => {
    setHiddenGroups(next);
    saveHiddenGroups(next);
  }, []);

  const visibleGraph = useMemo(() => filterGraph(graph, hiddenGroups), [graph, hiddenGroups]);

  const renderBody = () => {
    if (error) {
      return (
        <Alert variant="danger" className="d-flex justify-content-between align-items-center">
          <span>{error}</span>
          <Button variant="danger" size="sm" onClick={load}>Retry</Button>
        </Alert>
      );
    }
    if (loading || !graph) {
      return (
        <div className="text-center p-5">
          <Spinner animation="border" role="status" />
        </div>
      );
    }
    if (graph.nodes.length <= 1) {
      return <div className="text-center text-muted p-5">No related elements</div>;
    }
    return <ElementGraphCanvas graph={visibleGraph} onRecenter={onRecenter} />;
  };

  return (
    <div className="element-graph-tab p-3">
      <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
        <Form.Label htmlFor="element-graph-radius" className="mb-0">Radius</Form.Label>
        <Form.Select
          id="element-graph-radius"
          size="sm"
          className="w-auto"
          value={radius}
          onChange={(e) => setRadius(parseInt(e.target.value, 10))}
        >
          {RADIUS_OPTIONS.map((r) => <option key={r} value={r}>{r}</option>)}
        </Form.Select>
        <Button variant="light" size="sm" className="refresh-button" onClick={load}>
          <i className="fa fa-refresh me-1" />
          Refresh
        </Button>
        {rootOverride && (
          <Button variant="light" size="sm" className="back-button" onClick={() => setRootOverride(null)}>
            {`Back to ${originLabel || 'original element'}`}
          </Button>
        )}
        <ElementGraphRelationFilter hiddenGroups={hiddenGroups} onChange={onFilterChange} />
      </div>
      {graph?.truncated && (
        <Alert variant="warning">
          Showing the first 500 elements. Reduce the radius to see a complete graph.
        </Alert>
      )}
      {renderBody()}
    </div>
  );
};

ElementGraphTab.propTypes = {
  element: PropTypes.shape({
    id: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    type: PropTypes.string,
    updated_at: PropTypes.oneOfType([PropTypes.string, PropTypes.number, PropTypes.object]),
    isNew: PropTypes.bool,
  }).isRequired,
  elementType: PropTypes.string,
};

ElementGraphTab.defaultProps = {
  elementType: null,
};

export default ElementGraphTab;
