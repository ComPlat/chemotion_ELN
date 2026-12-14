import React, { useMemo, useState, useCallback } from 'react';
import PropTypes from 'prop-types';
import ReactFlow, { Controls, MiniMap, Background } from 'reactflow';

import layoutElementGraph from 'src/apps/mydb/elements/details/elementGraph/elementGraphLayout';
import { toReactFlow, nodeStyle, EDGE_STYLE } from 'src/apps/mydb/elements/details/elementGraph/elementGraphStyle';
import ElementGraphNode, {
  NODE_WIDTH, NODE_HEIGHT,
} from 'src/apps/mydb/elements/details/elementGraph/ElementGraphNode';
import ElementGraphLegend from 'src/apps/mydb/elements/details/elementGraph/ElementGraphLegend';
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

const ElementGraphCanvas = ({ graph, onRecenter }) => {
  const [tooltip, setTooltip] = useState(null);

  const { nodes, edges } = useMemo(() => {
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
    <div>
      <div
        className="element-graph-canvas position-relative border rounded"
        style={{ height: 'calc(100vh - 300px)', minHeight: 400 }}
      >
        <ReactFlow
          // fitView only applies on mount: a new root or radius remounts the flow so it is fitted again
          key={`${graph.root}:${graph.radius}`}
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          fitView
          nodesConnectable={false}
          nodesDraggable={false}
          elementsSelectable
          onNodeClick={onNodeClick}
          onNodeMouseEnter={onNodeMouseEnter}
          onNodeMouseLeave={onNodeMouseLeave}
          onMoveStart={onNodeMouseLeave}
        >
          <Controls showInteractive={false} />
          <MiniMap nodeColor={miniMapColor} pannable zoomable />
          <Background />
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
