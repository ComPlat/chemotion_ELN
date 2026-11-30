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
One group of the grid: a checkbox for the whole group - ticked while all of its columns are shown,
half-ticked while some are - and, unfolded, one per column.
*/
const GroupEntry = ({
  group, hiddenColumns, setColumnsHidden, expanded, onToggleExpanded,
}) => {
  const colIds = group.columns.map((column) => column.colId);
  const shownCount = colIds.filter((colId) => !hiddenColumns.includes(colId)).length;
  const allShown = shownCount === colIds.length;

  return (
    <div className="reaction-variations-column-chooser__group flex-grow-1 min-w-0">
      <div className="d-flex align-items-center gap-2">
        <TriStateCheck
          id={`toggle-group-${group.groupId}`}
          checked={allShown}
          indeterminate={shownCount > 0 && !allShown}
          label={group.headerName}
          // Partly shown counts as shown: a click shows the rest rather than hiding what the user kept.
          onChange={() => setColumnsHidden(colIds, allShown)}
        />
        <span className="text-muted small ms-auto text-nowrap">{`${shownCount}/${colIds.length}`}</span>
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
  setColumnsHidden: PropTypes.func.isRequired,
  expanded: PropTypes.bool.isRequired,
  onToggleExpanded: PropTypes.func.isRequired,
};

/*
The one place to choose what the variations grid shows: every group and column, in the order the grid
has them - the groups that may move can be dragged here as in the grid header - and the details the
cells can show on top of their values. A group whose columns are all hidden drops out of the grid
header, so this is also the way back to it.
*/
const ColumnChooser = ({
  groups, hiddenColumns, setColumnsHidden, onReorderGroups, shownDetails, onDetailsChange, onReset,
}) => {
  const [expanded, setExpanded] = useState(() => new Set());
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
      setColumnsHidden={setColumnsHidden}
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
  setColumnsHidden: PropTypes.func.isRequired,
  onReorderGroups: PropTypes.func.isRequired,
  shownDetails: PropTypes.objectOf(PropTypes.bool).isRequired,
  onDetailsChange: PropTypes.func.isRequired,
  onReset: PropTypes.func.isRequired,
};

export default ColumnChooser;
