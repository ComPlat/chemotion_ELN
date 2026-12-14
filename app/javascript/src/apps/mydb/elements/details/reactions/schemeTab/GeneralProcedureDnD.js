import React from 'react';
import { DropTarget } from 'react-dnd';
import { compose } from 'redux';
import { DragDropItemTypes } from 'src/utilities/DndConst';
import DetailActions from 'src/stores/alt/actions/DetailActions';
import ElementActions from 'src/stores/alt/actions/ElementActions.js';
import { aviatorNavigation } from 'src/utilities/routesUtils';

const updRxnOriName = (oriRxn, sourceTag) => {
  const nextRxn = oriRxn;
  nextRxn.origin = sourceTag;
  nextRxn.name = nextRxn.extractNameFromOri(sourceTag);
  nextRxn.changed = true;
  return nextRxn;
};

const gpTarget = {
  drop(targetProps, monitor) {
    const sourceProps = monitor.getItem();
    const source = sourceProps.element;
    const sourceTag = { id: source.id, short_label: source.short_label };
    const oriRxn = targetProps.reaction;
    const nextRxn = updRxnOriName(oriRxn, sourceTag);
    DetailActions.changeCurrentElement(oriRxn, nextRxn);
  },
};

const gpDropCollect = (connect, monitor) => (
  {
    connectDropTarget: connect.dropTarget(),
    isOver: monitor.isOver(),
    canDrop: monitor.canDrop(),
  }
);

const dndStyle = (canDrop, isOver) => {
  const style = {};
  if (canDrop) {
    style.borderStyle = 'dashed';
    style.borderWidth = 2;
    style.opacity = 0.5;
  }
  if (isOver) {
    style.borderColor = '#337ab7';
    style.opacity = 0.2;
  }
  return style;
};

const showReaction = (reaction) => {
  aviatorNavigation(reaction.type, reaction.id, true, false);
  ElementActions.fetchReactionById(reaction.id);
}

const GpContent = ({ reaction }) => (
  // origin is stored as sent, so its short label can be an object
  reaction.origin && reaction.origin.short_label && typeof reaction.origin.short_label !== 'object'
    ? <span className="c-bs-primary gp-content">
      <span className="spacer-10" />
      <a role="link" onClick={() => { showReaction(reaction.origin) }}>{reaction.origin.short_label}</a>
    </span>
    : null
);

const GeneralProcedureDnd = ({ connectDropTarget, isOver, canDrop,
  reaction }) => {
  const style = dndStyle(canDrop, isOver);

  return (
    reaction.role === 'parts'
      ? compose(connectDropTarget)(
        <div style={style} className="gp-drop-zone">
          <i className="fa fa-home c-bs-primary gp-icon" />
          <GpContent reaction={reaction} />
        </div>,
      )
      : null
  );
};

export default compose(
  DropTarget(DragDropItemTypes.GENERALPROCEDURE, gpTarget, gpDropCollect),
)(GeneralProcedureDnd);
