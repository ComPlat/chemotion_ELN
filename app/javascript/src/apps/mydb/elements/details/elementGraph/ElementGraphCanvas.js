import React, {
  useMemo, useState, useCallback, useEffect, useRef,
} from 'react';
import PropTypes from 'prop-types';
import ReactFlow, {
  Controls, MiniMap, Background, Panel, useNodesState, useReactFlow,
} from 'reactflow';
import { Button, ButtonGroup } from 'react-bootstrap';

import layoutElementGraph from 'src/apps/mydb/elements/details/elementGraph/elementGraphLayout';
import { toReactFlow, nodeStyle, EDGE_STYLE } from 'src/apps/mydb/elements/details/elementGraph/elementGraphStyle';
import ElementGraphNode, {
  NODE_WIDTH, NODE_HEIGHT,
} from 'src/apps/mydb/elements/details/elementGraph/ElementGraphNode';
import ElementGraphLegend from 'src/apps/mydb/elements/details/elementGraph/ElementGraphLegend';
import ElementGraphExportButton from 'src/apps/mydb/elements/details/elementGraph/ElementGraphExportButton';
import { openNode } from 'src/apps/mydb/elements/details/elementGraph/elementGraphActions';

// defined outside the component so reactflow does not warn about a new object per render
const nodeTypes = { elementNode: ElementGraphNode };

export const tooltipLines = (node, edges) => {
  const relations = [...new Set(
    edges
      .filter((e) => e.source === node.id || e.target === node.id)
      .map((e) => (EDGE_STYLE[e.relation] || {}).label || e.relation)
  )];
  return [
    ['Type', node.type],
    ['Name', node.name],
    ['Short label', node.short_label],
    ['DOI', node.doi],
    ['Relations', relations.join(', ')],
  ].filter(([, value]) => value);
};

export const canvasStyle = (isFullscreen) => (
  isFullscreen
    ? { flex: '1 1 0', minHeight: 0, background: '#fff' }
    : { height: 'calc(100vh - 300px)', minHeight: 400 }
);

export const wrapperStyle = (isFullscreen) => (
  isFullscreen
    ? {
      display: 'flex', flexDirection: 'column', height: '100vh', background: '#fff', padding: 8,
    }
    : undefined
);

export const GraphToolbar = ({
  rootLabel, isFullscreen, canFullscreen, onReset, onToggleFullscreen,
}) => {
  const { fitView } = useReactFlow();

  // the canvas size changes with fullscreen: fit again once the layout settled
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return undefined; }
    const timer = setTimeout(() => fitView(), 100);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFullscreen]);

  const reset = () => {
    onReset();
    setTimeout(() => fitView(), 0);
  };

  return (
    <Panel position="top-right">
      <ButtonGroup size="sm">
        <Button variant="light" title="Reset layout" onClick={reset}>
          <i className="fa fa-undo" />
        </Button>
        {canFullscreen && (
          <Button
            variant="light"
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            onClick={onToggleFullscreen}
          >
            <i className={isFullscreen ? 'fa fa-compress' : 'fa fa-expand'} />
          </Button>
        )}
        <ElementGraphExportButton fileLabel={rootLabel} />
      </ButtonGroup>
    </Panel>
  );
};

GraphToolbar.propTypes = {
  rootLabel: PropTypes.string.isRequired,
  isFullscreen: PropTypes.bool.isRequired,
  canFullscreen: PropTypes.bool.isRequired,
  onReset: PropTypes.func.isRequired,
  onToggleFullscreen: PropTypes.func.isRequired,
};

const ElementGraphCanvas = ({ graph, onRecenter }) => {
  const [tooltip, setTooltip] = useState(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const wrapperRef = useRef(null);
  const canFullscreen = typeof document !== 'undefined' && !!document.fullscreenEnabled;

  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement
      && document.fullscreenElement === wrapperRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    // both return promises that reject when the browser refuses (e.g. no user gesture, iframe policy)
    const request = document.fullscreenElement
      ? document.exitFullscreen()
      : wrapperRef.current && wrapperRef.current.requestFullscreen();
    if (request && request.catch) request.catch(() => {});
  }, []);

  const { nodes: layoutNodes, edges } = useMemo(() => {
    const positions = layoutElementGraph(graph.nodes, graph.edges);
    const flow = toReactFlow(graph, positions);
    return {
      edges: flow.edges,
      // layout positions are node centres, reactflow wants the top-left corner
      nodes: flow.nodes.map((n) => ({
        ...n,
        position: { x: n.position.x - NODE_WIDTH / 2, y: n.position.y - NODE_HEIGHT / 2 },
        data: { ...n.data, onRecenter },
      })),
    };
  }, [graph, onRecenter]);

  // positions live in state so nodes can be dragged; a new graph re-seeds them
  const [nodes, setNodes, onNodesChange] = useNodesState(layoutNodes);
  useEffect(() => { setNodes(layoutNodes); }, [layoutNodes, setNodes]);
  const resetLayout = useCallback(() => setNodes(layoutNodes), [layoutNodes, setNodes]);
  const rootLabel = (graph.nodes.find((n) => n.id === graph.root) || {}).label || '';

  const onNodeClick = useCallback((_event, node) => openNode(node.data), []);
  const onNodeMouseEnter = useCallback((event, node) => {
    const box = event.currentTarget.closest('.element-graph-canvas').getBoundingClientRect();
    setTooltip({
      x: event.clientX - box.left + 12,
      y: event.clientY - box.top + 12,
      lines: tooltipLines(node.data, graph.edges),
    });
  }, [graph]);
  const onNodeMouseLeave = useCallback(() => setTooltip(null), []);

  const miniMapColor = useCallback((n) => nodeStyle(n.data).color, []);

  return (
    <div ref={wrapperRef} style={wrapperStyle(isFullscreen)}>
      <div
        className="element-graph-canvas position-relative border rounded"
        style={canvasStyle(isFullscreen)}
      >
        <ReactFlow
          // fitView only applies on mount: a new root or radius remounts the flow so it is fitted again
          key={`${graph.root}:${graph.radius}`}
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          fitView
          nodesConnectable={false}
          nodesDraggable
          nodeDragThreshold={3}
          onNodesChange={onNodesChange}
          onNodeDragStart={onNodeMouseLeave}
          elementsSelectable
          onNodeClick={onNodeClick}
          onNodeMouseEnter={onNodeMouseEnter}
          onNodeMouseLeave={onNodeMouseLeave}
          onMoveStart={onNodeMouseLeave}
        >
          <Controls showInteractive={false} />
          <MiniMap nodeColor={miniMapColor} pannable zoomable />
          <Background />
          <GraphToolbar
            rootLabel={rootLabel}
            isFullscreen={isFullscreen}
            canFullscreen={canFullscreen}
            onReset={resetLayout}
            onToggleFullscreen={toggleFullscreen}
          />
        </ReactFlow>
        {tooltip && (
          <div
            className="element-graph-tooltip position-absolute bg-dark text-white rounded p-2 small"
            style={{ left: tooltip.x, top: tooltip.y, zIndex: 10, pointerEvents: 'none', maxWidth: 300 }}
          >
            {tooltip.lines.map(([key, value]) => (
              <div key={key}>
                <strong>{`${key}: `}</strong>
                {value}
              </div>
            ))}
          </div>
        )}
      </div>
      <ElementGraphLegend />
    </div>
  );
};

ElementGraphCanvas.propTypes = {
  graph: PropTypes.shape({
    root: PropTypes.string,
    radius: PropTypes.number,
    nodes: PropTypes.arrayOf(PropTypes.object),
    edges: PropTypes.arrayOf(PropTypes.object),
  }).isRequired,
  onRecenter: PropTypes.func,
};

ElementGraphCanvas.defaultProps = {
  onRecenter: undefined,
};

export default ElementGraphCanvas;
