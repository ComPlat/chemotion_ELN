import React, { Component } from 'react';
import PropTypes from 'prop-types';
import { Overlay, Popover } from 'react-bootstrap';
import { DragSource, DropTarget } from 'react-dnd';
import { DragDropItemTypes } from 'src/utilities/DndConst';
import Well from 'src/apps/mydb/elements/details/wellplates/designerTab/Well';

const wellSource = {
  canDrag(props) {
    return !props.readOnly;
  },
  beginDrag(props) {
    return props;
  }
};

const wellTarget = {
  canDrop(props, monitor) {
    if (props.readOnly) { return false; }

    const item = monitor.getItem();
    const itemType = monitor.getItemType();
    let canDrop = true;
    if (itemType == 'sample' && props.well.sample) {
      canDrop = false;
    } else if (itemType == 'well' && !item.well.sample && !props.well.sample) {
      canDrop = false;
    }
    return canDrop;
  },
  drop(props, monitor) {
    if (props.readOnly) { return; }

    const item = monitor.getItem();
    const itemType = monitor.getItemType();
    if (itemType == 'sample') {
      props.dropSample(item.element, props.well);
    } else if (itemType == 'well') {
      props.swapWells(item.well, props.well);
    }
  }
};

const collectTarget = (connect, monitor) => ({
  connectDropTarget: connect.dropTarget(),
  isOver: monitor.isOver(),
  canDrop: monitor.canDrop()
});

const collectSource = (connect, monitor) => ({
  connectDragSource: connect.dragSource(),
  isDragging: monitor.isDragging()
});

class WellContainer extends Component {
  constructor(props) {
    super(props);
    this.state = { hovered: false };
    this.wellRef = React.createRef();
  }

  render() {
    const {
      isDragging, connectDragSource, connectDropTarget, well, isOver, canDrop, active, readOnly, onClear, forPrint
    } = this.props;
    const { hovered } = this.state;
    const styleOverrides = {
      backgroundColor: well.color_code || 'white',
    };

    const classes = ['wellplate-well-container']
    if (active) classes.push('active')
    if (well.sample) classes.push('has-sample')
    if (canDrop) classes.push('border-dashed')

    return (
      connectDragSource(connectDropTarget(
        <div
          ref={this.wellRef}
          className={`${classes.join(' ')} position-relative`}
          style={{ ...styleOverrides }}
          onMouseEnter={() => this.setState({ hovered: true })}
          onMouseLeave={() => this.setState({ hovered: false })}
        >
          <Well
            active={active}
            label={well.label}
            sample={well.sample}
            forPrint={forPrint}
          />
          {hovered && well.sample && !readOnly && (
            <button
              type="button"
              aria-label="Clear well"
              title="Clear well"
              className="btn btn-link p-0 border-0 lh-1 position-absolute top-0 end-0"
              onClick={(event) => { event.stopPropagation(); onClear(well); }}
            >
              <i className="fa fa-minus-circle text-danger" />
            </button>
          )}
          <Overlay
            target={this.wellRef.current}
            show={hovered && !!well.sample && !forPrint && !isDragging}
            placement="right"
            flip
          >
            <Popover>
              <Popover.Header>{well.sample?.short_label}</Popover.Header>
              <Popover.Body className="text-center">
                {well.sample?.svgPath && (
                  <img src={well.sample.svgPath} alt={well.sample.name} width={250} height={250} />
                )}
                <div>{[well.sample?.name, well.sample?.external_label].filter(Boolean).join(' ')}</div>
                <div>{well.sample?.molecule?.iupac_name}</div>
              </Popover.Body>
            </Popover>
          </Overlay>
        </div>
      ))
    );
  }
}

export default DropTarget([DragDropItemTypes.WELL, DragDropItemTypes.SAMPLE], wellTarget, collectTarget)(DragSource(DragDropItemTypes.WELL, wellSource, collectSource)(WellContainer));

WellContainer.propTypes = {
  connectDragSource: PropTypes.func.isRequired,
  connectDropTarget: PropTypes.func.isRequired,
  isDragging: PropTypes.bool.isRequired,
  isOver: PropTypes.bool.isRequired,
  canDrop: PropTypes.bool.isRequired,
  swapWells: PropTypes.func.isRequired,
  dropSample: PropTypes.func.isRequired,
  well: PropTypes.object,
  readOnly: PropTypes.bool,
  onClear: PropTypes.func.isRequired,
  forPrint: PropTypes.bool,
};

WellContainer.defaultProps = {
  readOnly: false,
  forPrint: false,
};
