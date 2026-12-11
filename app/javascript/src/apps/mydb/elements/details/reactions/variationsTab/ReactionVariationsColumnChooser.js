import React, { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import {
  Badge, Button, Form, OverlayTrigger, Popover,
} from 'react-bootstrap';
import ReorderableList from 'src/components/common/ReorderableList';
import { CELL_DETAILS } from 'src/apps/mydb/elements/details/reactions/variationsTab/ReactionVariationsUtils';

// A checkbox that can also say "some": `indeterminate` is a DOM property, not an attribute.
const TriStateCheck = ({
  id, checked, indeterminate, label, onChange,
}) => {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <Form.Check
      ref={ref}
      type="checkbox"
      id={id}
      className="mb-0 text-truncate"
      label={label}
      checked={checked}
      onChange={onChange}
    />
  );
};

TriStateCheck.propTypes = {
  id: PropTypes.string.isRequired,
  checked: PropTypes.bool.isRequired,
  indeterminate: PropTypes.bool.isRequired,
  label: PropTypes.string.isRequired,
  onChange: PropTypes.func.isRequired,
};

/*
What a click on a group's checkbox does. Between all shown and all hidden lies a step that shows only
the columns whose value differs between the rows, passed in both directions: all shown, differing only,
all hidden - and back the same way. Which way it is going is `direction`, set on entering the step. A
group in which no column differs, or every one does, has no such step. A group partly shown in some
other way is shown in full, rather than hiding what the user kept.

Returns the columns to show and to hide, and the direction to remember (null to leave it).
*/
const nextGroupVisibility = (colIds, shownColIds, differingColIds, direction) => {
  const shown = colIds.filter((colId) => shownColIds.includes(colId));
  const differing = colIds.filter((colId) => differingColIds.includes(colId));
  const others = colIds.filter((colId) => !differing.includes(colId));
  const hasMiddle = differing.length > 0 && differing.length < colIds.length;
  const showAll = { show: colIds, hide: [], direction: null };
  const hideAll = { show: [], hide: colIds, direction: null };
  const middle = (towards) => ({ show: differing, hide: others, direction: towards });

  if (hasMiddle && shown.length === differing.length && differing.every((colId) => shown.includes(colId))) {
    return direction === 'showing' ? showAll : hideAll;
  }
  if (shown.length === colIds.length) {
    return hasMiddle ? middle('hiding') : hideAll;
  }
  if (shown.length === 0) {
    return hasMiddle ? middle('showing') : showAll;
  }
  return showAll;
};

/*
One group of the grid: a checkbox for the whole group - ticked while all of its columns are shown,
half-ticked while some are - and, unfolded, one per column. See nextGroupVisibility for what a click on
it does.
*/
const GroupEntry = ({
  group, hiddenColumns, differingColumns, setColumnsHidden, direction, onDirectionChange,
  expanded, onToggleExpanded,
}) => {
  const colIds = group.columns.map((column) => column.colId);
  const shownColIds = colIds.filter((colId) => !hiddenColumns.includes(colId));
  const shownCount = shownColIds.length;
  const allShown = shownCount === colIds.length;
  const differing = colIds.filter((colId) => differingColumns.includes(colId));
  const showsDifferingOnly = differing.length > 0 && differing.length < colIds.length
    && shownCount === differing.length && differing.every((colId) => shownColIds.includes(colId));

  const toggleGroup = () => {
    const next = nextGroupVisibility(colIds, shownColIds, differingColumns, direction);
    if (next.show.length > 0) setColumnsHidden(next.show, false);
    if (next.hide.length > 0) setColumnsHidden(next.hide, true);
    if (next.direction) onDirectionChange(next.direction);
  };

  return (
    <div className="reaction-variations-column-chooser__group flex-grow-1 min-w-0">
      <div className="d-flex align-items-center gap-2">
        <TriStateCheck
          id={`toggle-group-${group.groupId}`}
          checked={allShown}
          indeterminate={shownCount > 0 && !allShown}
          label={group.headerName}
          onChange={toggleGroup}
        />
        <span
          className="text-muted small ms-auto text-nowrap"
          title={showsDifferingOnly ? 'Only the columns whose value differs between the rows' : undefined}
        >
          {`${shownCount}/${colIds.length}${showsDifferingOnly ? ' differing' : ''}`}
        </span>
        <Button
          variant="link"
          size="sm"
          className="p-0"
          aria-expanded={expanded}
          aria-label={`${expanded ? 'Hide' : 'Show'} the columns of ${group.headerName}`}
          onClick={onToggleExpanded}
        >
          <i className={`fa ${expanded ? 'fa-chevron-up' : 'fa-chevron-down'}`} aria-hidden="true" />
        </Button>
      </div>
      {expanded && (
        <div className="reaction-variations-column-chooser__columns">
          {group.columns.map((column) => (
            <Form.Check
              key={column.colId}
              type="checkbox"
              id={`toggle-column-${column.colId}`}
              label={column.headerName}
              checked={!hiddenColumns.includes(column.colId)}
              onChange={(event) => setColumnsHidden([column.colId], !event.target.checked)}
            />
          ))}
        </div>
      )}
    </div>
  );
};

const groupShape = PropTypes.shape({
  groupId: PropTypes.string.isRequired,
  headerName: PropTypes.string.isRequired,
  fixedPosition: PropTypes.bool,
  columns: PropTypes.arrayOf(PropTypes.shape({
    colId: PropTypes.string.isRequired,
    headerName: PropTypes.string.isRequired,
  })).isRequired,
});

GroupEntry.propTypes = {
  group: groupShape.isRequired,
  hiddenColumns: PropTypes.arrayOf(PropTypes.string).isRequired,
  differingColumns: PropTypes.arrayOf(PropTypes.string).isRequired,
  setColumnsHidden: PropTypes.func.isRequired,
  direction: PropTypes.oneOf(['hiding', 'showing']),
  onDirectionChange: PropTypes.func.isRequired,
  expanded: PropTypes.bool.isRequired,
  onToggleExpanded: PropTypes.func.isRequired,
};

GroupEntry.defaultProps = {
  direction: null,
};

/*
The one place to choose what the variations grid shows: every group and column, in the order the grid
has them - the groups that may move can be dragged here as in the grid header - and the details the
cells can show on top of their values. A group whose columns are all hidden drops out of the grid
header, so this is also the way back to it.
*/
const ColumnChooser = ({
  groups, hiddenColumns, differingColumns, setColumnsHidden, onReorderGroups, shownDetails, onDetailsChange,
  onReset,
}) => {
  const [expanded, setExpanded] = useState(() => new Set());
  // Per group, which way its "differing only" step was entered - see nextGroupVisibility. Kept here,
  // outside the popover, so it survives closing and reopening it.
  const [directions, setDirections] = useState({});
  const toggleExpanded = (groupId) => setExpanded((previous) => {
    const next = new Set(previous);
    if (next.has(groupId)) next.delete(groupId); else next.add(groupId);
    return next;
  });

  const allColIds = groups.flatMap((group) => group.columns.map((column) => column.colId));
  const hiddenCount = allColIds.filter((colId) => hiddenColumns.includes(colId)).length;
  const fixedGroups = groups.filter((group) => group.fixedPosition);
  const movableGroups = groups.filter((group) => !group.fixedPosition);

  const entry = (group) => (
    <GroupEntry
      group={group}
      hiddenColumns={hiddenColumns}
      differingColumns={differingColumns}
      setColumnsHidden={setColumnsHidden}
      direction={directions[group.groupId] ?? null}
      onDirectionChange={(direction) => setDirections((previous) => ({ ...previous, [group.groupId]: direction }))}
      expanded={expanded.has(group.groupId)}
      onToggleExpanded={() => toggleExpanded(group.groupId)}
    />
  );

  const popover = (
    <Popover className="reaction-variations-grid__column-picker reaction-variations-column-chooser">
      <Popover.Header as="h3">Show or hide columns</Popover.Header>
      <Popover.Body>
        <div className="d-flex gap-3 mb-2">
          <Button size="sm" variant="link" className="p-0" onClick={() => setColumnsHidden(allColIds, false)}>
            Show all
          </Button>
          <Button size="sm" variant="link" className="p-0" onClick={onReset}>
            Reset to default
          </Button>
        </div>
        <h4 className="reaction-variations-column-chooser__heading">Details in the cells</h4>
        {CELL_DETAILS.map(({ key, label }) => (
          <Form.Check
            key={key}
            type="checkbox"
            id={`toggle-detail-${key}`}
            label={label}
            checked={!!shownDetails[key]}
            onChange={(event) => onDetailsChange(key, event.target.checked)}
          />
        ))}
        <h4 className="reaction-variations-column-chooser__heading mt-3">Columns</h4>
        {fixedGroups.map((group) => (
          // Lined up with the draggable ones below, whose handle takes this place.
          <div key={group.groupId} className="d-flex align-items-start reaction-variations-column-chooser__fixed">
            {entry(group)}
          </div>
        ))}
        <ReorderableList
          items={movableGroups}
          getItemId={(group) => group.groupId}
          onReorder={(reordered) => onReorderGroups([...fixedGroups, ...reordered])}
          renderItem={entry}
        />
      </Popover.Body>
    </Popover>
  );

  return (
    <OverlayTrigger
      trigger="click"
      rootClose
      placement="bottom-end"
      overlay={popover}
      // The grid header clips its overflow and the toolbar may sit in a button group: the body is safe.
      container={typeof document === 'undefined' ? undefined : document.body}
    >
      <Button
        size="sm"
        variant="light"
        className="reaction-variations-column-chooser__toggle text-nowrap"
        title="Show or hide columns"
      >
        <i className="fa fa-eye me-1" aria-hidden="true" />
        Show or hide columns
        {hiddenCount > 0 && (
          <Badge bg="secondary" pill className="ms-1" title={`${hiddenCount} hidden`}>
            {`${hiddenCount} hidden`}
          </Badge>
        )}
      </Button>
    </OverlayTrigger>
  );
};

ColumnChooser.propTypes = {
  groups: PropTypes.arrayOf(groupShape).isRequired,
  hiddenColumns: PropTypes.arrayOf(PropTypes.string).isRequired,
  // The columns whose value differs between the rows, for the step between showing and hiding a group.
  differingColumns: PropTypes.arrayOf(PropTypes.string),
  setColumnsHidden: PropTypes.func.isRequired,
  onReorderGroups: PropTypes.func.isRequired,
  shownDetails: PropTypes.objectOf(PropTypes.bool).isRequired,
  onDetailsChange: PropTypes.func.isRequired,
  onReset: PropTypes.func.isRequired,
};

ColumnChooser.defaultProps = {
  differingColumns: [],
};

export { nextGroupVisibility };
export default ColumnChooser;
