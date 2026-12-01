import React from 'react';
import PropTypes from 'prop-types';
import { DropTarget } from 'react-dnd';
import { DragDropItemTypes } from 'src/utilities/DndConst';

const headerTarget = {
  canDrop(props) {
    return !props.readOnly;
  },
  drop(props, monitor) {
    if (props.empty === 0) {
      props.onFull(props.axis, props.index);
      return;
    }

    props.onFill(monitor.getItem().element, props.axis, props.index);
  }
};

const collectTarget = (connect, monitor) => ({
  connectDropTarget: connect.dropTarget(),
  canDrop: monitor.canDrop()
});

const HeaderDropTarget = ({
  connectDropTarget, canDrop, className, children, axis, index, empty, filled, readOnly, onClear, clearTitle
}) => {
  const clearable = !readOnly && filled > 0;
  const spot = axis === 'x' ? 'top-0 translate-middle-x' : 'top-50 translate-middle';

  return connectDropTarget(
    <div
      className={`${className} position-relative ${axis === 'x' ? 'pt-3' : ''}`}
      style={{
        outline: canDrop && empty > 0 ? '1px dashed var(--bs-border-color)' : 'none',
        outlineOffset: '-1px',
      }}
    >
      {children}
      {clearable && (
        <button
          type="button"
          aria-label={clearTitle}
          title={clearTitle}
          className={`btn btn-link p-0 border-0 lh-1 position-absolute start-50 ${spot}`}
          onClick={() => onClear(axis, index, filled)}
        >
          <i className="fa fa-minus-circle text-danger" />
        </button>
      )}
    </div>
  );
};

HeaderDropTarget.propTypes = {
  connectDropTarget: PropTypes.func.isRequired,
  canDrop: PropTypes.bool.isRequired,
  axis: PropTypes.oneOf(['x', 'y']).isRequired,
  index: PropTypes.number.isRequired,
  filled: PropTypes.number.isRequired,
  empty: PropTypes.number.isRequired,
  onFill: PropTypes.func.isRequired,
  onFull: PropTypes.func.isRequired,
  onClear: PropTypes.func.isRequired,
  clearTitle: PropTypes.string.isRequired,
  readOnly: PropTypes.bool,
  className: PropTypes.string,
  children: PropTypes.node,
};

HeaderDropTarget.defaultProps = {
  readOnly: false,
  className: '',
  children: null,
};

export default DropTarget(DragDropItemTypes.SAMPLE, headerTarget, collectTarget)(HeaderDropTarget);
