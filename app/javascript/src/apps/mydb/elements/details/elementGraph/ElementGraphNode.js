import React from 'react';
import PropTypes from 'prop-types';
import { Handle, Position } from 'reactflow';

import { nodeIcon, nodeStyle } from 'src/apps/mydb/elements/details/elementGraph/elementGraphStyle';
import { canRecenter } from 'src/apps/mydb/elements/details/elementGraph/elementGraphActions';

// Nodes have a fixed width so that the canvas can centre them on the layout positions
// (reactflow positions are the top-left corner).
export const NODE_WIDTH = 160;
export const NODE_HEIGHT = 60;
const HIDDEN_HANDLE = { opacity: 0, pointerEvents: 'none' };

const SIDES = [
  ['top', Position.Top], ['right', Position.Right], ['bottom', Position.Bottom], ['left', Position.Left],
];

const ElementGraphNode = ({ data }) => {
  const { isRoot, restricted, label, svg_path: svgPath, onRecenter } = data;
  const { color } = nodeStyle(data);
  const iconClass = restricted ? 'fa fa-lock' : nodeIcon(data);

  const style = {
    width: NODE_WIDTH,
    padding: '4px 6px',
    background: restricted ? '#eeeeee' : '#ffffff',
    color: restricted ? '#9e9e9e' : '#212121',
    border: `${isRoot ? 3 : 1}px solid ${restricted ? '#bdbdbd' : color}`,
    borderRadius: 6,
    fontSize: 11,
    textAlign: 'center',
    cursor: restricted ? 'default' : 'pointer',
    position: 'relative',
  };

  return (
    <div className={`element-graph-node${isRoot ? ' root' : ''}${restricted ? ' restricted' : ''}`} style={style}>
      {SIDES.map(([side, position]) => (
        <Handle
          key={`t-${side}`}
          id={`t-${side}`}
          type="target"
          position={position}
          isConnectable={false}
          style={HIDDEN_HANDLE}
        />
      ))}
      <div className="d-flex align-items-center justify-content-center gap-1">
        <i className={iconClass} style={{ color: restricted ? '#9e9e9e' : color }} />
        <span className="text-truncate">{restricted ? 'Restricted' : label}</span>
      </div>
      {!restricted && svgPath && (
        <img src={svgPath} alt={label} style={{ maxWidth: 80, maxHeight: 60 }} />
      )}
      {canRecenter(data) && onRecenter && (
        <button
          type="button"
          className="btn btn-sm btn-light p-0 px-1 position-absolute"
          style={{ top: 0, right: 0, fontSize: 10, lineHeight: 1.2 }}
          title="Center here"
          onClick={(e) => { e.stopPropagation(); onRecenter(data); }}
        >
          <i className="fa fa-crosshairs" />
        </button>
      )}
      {SIDES.map(([side, position]) => (
        <Handle
          key={`s-${side}`}
          id={`s-${side}`}
          type="source"
          position={position}
          isConnectable={false}
          style={HIDDEN_HANDLE}
        />
      ))}
    </div>
  );
};

ElementGraphNode.propTypes = {
  data: PropTypes.shape({
    isRoot: PropTypes.bool,
    restricted: PropTypes.bool,
    label: PropTypes.string,
    svg_path: PropTypes.string,
    onRecenter: PropTypes.func,
  }).isRequired,
};

export default ElementGraphNode;
