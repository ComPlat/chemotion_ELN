import React, {
  useMemo, useState, useCallback, useEffect, useRef,
} from 'react';
import PropTypes from 'prop-types';
import ReactFlow, {
  Controls, MiniMap, Background, Panel, useNodesState, useReactFlow, useNodesInitialized,
} from 'reactflow';
import { Button, ButtonGroup } from 'react-bootstrap';

import layoutElementGraph from 'src/apps/mydb/elements/details/elementGraph/elementGraphLayout';
import { toReactFlow, nodeStyle, EDGE_STYLE } from 'src/apps/mydb/elements/details/elementGraph/elementGraphStyle';
import ElementGraphNode, {
  NODE_WIDTH, NODE_HEIGHT,
} from 'src/apps/mydb/elements/details/elementGraph/ElementGraphNode';
import ElementGraphLegend from 'src/apps/mydb/elements/details/elementGraph/ElementGraphLegend';
import ElementGraphExportButton from 'src/apps/mydb/elements/details/elementGraph/ElementGraphExportButton';
import {
  edgesWithHandles, nextLayoutSize,
} from 'src/apps/mydb/elements/details/elementGraph/elementGraphEdges';
import { openNode } from 'src/apps/mydb/elements/details/elementGraph/elementGraphActions';

// defined outside the component so reactflow does not warn about a new object per render
const nodeTypes = { elementNode: ElementGraphNode };
const FIT_VIEW_OPTIONS = { padding: 0.05 };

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

// Hover box: the structure / scheme image enlarged above the text lines (restricted nodes show no image).
export const TOOLTIP_WIDTH = 320;
const TOOLTIP_IMAGE_HEIGHT = 220;
const TOOLTIP_LINE_HEIGHT = 18;
const TOOLTIP_OFFSET = 12;

export const tooltipImage = (node) => (node && !node.restricted && node.svg_path ? node.svg_path : null);

// Places the box at the cursor, flipped to the left / above when it would leave the canvas.
export const tooltipPosition = (cursor, canvas, lineCount, hasImage) => {
  const height = (hasImage ? TOOLTIP_IMAGE_HEIGHT + 8 : 0) + lineCount * TOOLTIP_LINE_HEIGHT + 16;
  let x = cursor.x + TOOLTIP_OFFSET;
  let y = cursor.y + TOOLTIP_OFFSET;
  if (x + TOOLTIP_WIDTH > canvas.width) x = Math.max(0, cursor.x - TOOLTIP_OFFSET - TOOLTIP_WIDTH);
  if (y + height > canvas.height) y = Math.max(0, cursor.y - TOOLTIP_OFFSET - height);
  return { x, y };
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
  rootLabel, isFullscreen, canFullscreen, onReset, onToggleFullscreen, layoutKey,
}) => {
  const { fitView } = useReactFlow();

  // fit whenever a new layout is in place and reactflow has measured its nodes; the timeout lets the
  // re-seeded positions reach the store first. A drag does not change layoutKey, so it never refits.
  const nodesInitialized = useNodesInitialized();
  useEffect(() => {
    if (!nodesInitialized) return undefined;
    const timer = setTimeout(() => fitView(FIT_VIEW_OPTIONS), 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodesInitialized, layoutKey]);

  // the canvas size changes with fullscreen: fit again once the layout settled
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return undefined; }
    const timer = setTimeout(() => fitView(FIT_VIEW_OPTIONS), 100);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFullscreen]);

  const reset = () => {
    onReset();
    setTimeout(() => fitView(FIT_VIEW_OPTIONS), 0);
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
  layoutKey: PropTypes.any,
};

GraphToolbar.defaultProps = {
  layoutKey: undefined,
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

  // canvas size, quantised by aspect ratio: only a notable ratio change (e.g. fullscreen) triggers a re-layout
  const canvasRef = useRef(null);
  const [layoutSize, setLayoutSize] = useState(null);
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return undefined;
    const measure = () => setLayoutSize((last) => nextLayoutSize(last, {
      width: el.clientWidth, height: el.clientHeight,
    }));
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const { nodes: layoutNodes, edges: baseEdges } = useMemo(() => {
    // lay out once the canvas is measured, not first for a default ratio and then again
    if (!layoutSize) return { nodes: [], edges: [] };
    const positions = layoutElementGraph(graph.nodes, graph.edges, {
      width: layoutSize?.width, height: layoutSize?.height,
    });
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
  }, [graph, onRecenter, layoutSize]);

  // positions live in state so nodes can be dragged; a new graph re-seeds them
  const [nodes, setNodes, onNodesChange] = useNodesState(layoutNodes);
  useEffect(() => { setNodes(layoutNodes); }, [layoutNodes, setNodes]);
  const edges = useMemo(
    () => edgesWithHandles(baseEdges, nodes, NODE_WIDTH, NODE_HEIGHT),
    [baseEdges, nodes]
  );
  const resetLayout = useCallback(() => setNodes(layoutNodes), [layoutNodes, setNodes]);
  const rootLabel = (graph.nodes.find((n) => n.id === graph.root) || {}).label || '';

  const onNodeClick = useCallback((_event, node) => openNode(node.data), []);
  const onNodeMouseEnter = useCallback((event, node) => {
    const box = event.currentTarget.closest('.element-graph-canvas').getBoundingClientRect();
    const lines = tooltipLines(node.data, graph.edges);
    const image = tooltipImage(node.data);
    const position = tooltipPosition(
      { x: event.clientX - box.left, y: event.clientY - box.top },
      { width: box.width, height: box.height },
      lines.length,
      !!image
    );
    setTooltip({ ...position, lines, image });
  }, [graph]);
  const onNodeMouseLeave = useCallback(() => setTooltip(null), []);

  const miniMapColor = useCallback((n) => nodeStyle(n.data).color, []);

  return (
    <div ref={wrapperRef} style={wrapperStyle(isFullscreen)}>
      <div
        ref={canvasRef}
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
          fitViewOptions={FIT_VIEW_OPTIONS}
          // the default minimum zoom (0.5) cannot show a graph of a few dozen elements as a whole
          minZoom={0.05}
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
            layoutKey={layoutNodes}
          />
        </ReactFlow>
        {tooltip && (
          <div
            className="element-graph-tooltip position-absolute bg-dark text-white rounded p-2 small"
            style={{
              left: tooltip.x, top: tooltip.y, zIndex: 10, pointerEvents: 'none', maxWidth: TOOLTIP_WIDTH,
            }}
          >
            {tooltip.image && (
              // structures are drawn dark on transparent: give them a white background
              <div className="bg-white rounded mb-2 text-center" style={{ width: TOOLTIP_WIDTH - 16 }}>
                <img
                  src={tooltip.image}
                  alt=""
                  style={{ maxWidth: '100%', height: TOOLTIP_IMAGE_HEIGHT, objectFit: 'contain' }}
                />
              </div>
            )}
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
