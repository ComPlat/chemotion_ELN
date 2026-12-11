/*
The variations grid itself: the row-level columns every variation has regardless of its scheme, the
column groups and their headers, visibility, ordering and persistence, and the AG Grid instance that
holds them.

What a column of the scheme shows - materials and reaction fields - lives in
ReactionVariationSchemaComponents.
*/
import React, {
  useCallback, useContext, useEffect, useMemo, useRef, useState
} from 'react';
import { createPortal } from 'react-dom';
import PropTypes from 'prop-types';
import { AgGridReact } from 'ag-grid-react';
import {
  Button, ButtonGroup, Form
} from 'react-bootstrap';
import Reaction from 'src/models/Reaction';
import { permitOn } from 'src/components/common/uis';
import DragHandle from 'src/components/common/DragHandle';
import DeleteButton from 'src/components/common/DeleteButton';
import AppModal from 'src/components/common/AppModal';
import cs from 'classnames';
import {
  AnalysesCell, resolveAutofillSamples, applyAutofillSamples
} from 'src/apps/mydb/elements/details/reactions/variationsTab/ReactionVariationsAnalyses';
import ReactionUpdateHandler from 'src/apps/mydb/elements/details/reactions/schemeTab/ReactionUpdateUtils';
import {
  getInitialColumnState,
  persistColumnState,
  placeUnknownColumns,
  isHiddenByDefault,
  isHiddenInDefaultLayout,
  persistUserColumnKinds,
  clearUserColumnKinds,
  getShownCellDetails,
  persistShownCellDetails,
  differingColumnIds,
  GROUP_ID_SEPARATOR
} from 'src/apps/mydb/elements/details/reactions/variationsTab/ReactionVariationsUtils';
import ColumnChooser from 'src/apps/mydb/elements/details/reactions/variationsTab/ReactionVariationsColumnChooser';
import VariationsGridContext
  from 'src/apps/mydb/elements/details/reactions/variationsTab/ReactionVariationsGridContext';
import { SortableHeaderName }
  from 'src/apps/mydb/elements/details/reactions/variationsTab/ReactionVariationsSortHeader';
import {
  schemaBuildColumnGroups,
  switchRowToUnit,
} from 'src/apps/mydb/elements/details/reactions/variationsTab/ReactionVariationSchemaComponents';
import {
  segmentBuildColumnGroups
} from 'src/apps/mydb/elements/details/reactions/variationsTab/ReactionVariationSegmentComponents';

// Material group names contain underscores, so the group id needs a separator that cannot collide.

// Pseudo material groups, so the row-level and reaction-level columns are toggled like the rest.

const VARIATION_GROUP = 'variation_fields';
const ANALYSES_GROUP = 'analyses_fields';
const NOTES_GROUP = 'notes_fields';
// Marks the material name cells that follow the horizontal scroll inside their own group.
const STICKY_NAME_CLASS = 'variations-sticky-name';
// Grey background for a cell whose value cannot be edited there, as in the previous variations table.
const READ_ONLY_CELL_CLASS = 'variations-cell--read-only';
const readOnlyRowRule = { [READ_ONLY_CELL_CLASS]: ({ data }) => !data?.data || !permitOn(data.data) };
const STICKY_NAME_FLOATING_CLASS = 'variations-sticky-name--floating';
// Marks the group heading that follows the horizontal scroll inside its own group.
const STICKY_GROUP_LABEL_CLASS = 'variations-sticky-group-label';
// Keys that move a text caret, and the elements that have one - see suppressKeyboardEvent below.
const CARET_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
const CARET_ELEMENTS = ['INPUT', 'TEXTAREA'];
// Ctrl/Cmd shortcuts of a text field - select all, copy, paste, cut, undo, redo - which the grid
// would otherwise claim for its rows (Ctrl+A selects them all, and swallows the key doing so).
const TEXT_SHORTCUT_KEYS = ['a', 'c', 'v', 'x', 'z', 'y'];

/*
Whether a key pressed in a cell belongs to the input under the cursor rather than to the grid: a
caret key, or a text shortcut. Only from an input, so the read-only cells still work as grid cells.
*/
const isInputKeyboardEvent = (event) => {
  if (!CARET_ELEMENTS.includes(event.target?.tagName)) {
    return false;
  }
  if (CARET_KEYS.includes(event.key)) {
    return true;
  }
  return Boolean(event.ctrlKey || event.metaKey) && TEXT_SHORTCUT_KEYS.includes(event.key?.toLowerCase());
};

// Element by element, numerically: [2,1] sorts before [10,2].
const compareGroups = (a, b) => {
  const left = a ?? [];
  const right = b ?? [];

  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const difference = (Number(left[i]) || 0) - (Number(right[i]) || 0);
    if (difference !== 0) {
      return difference;
    }
  }
  return 0;
};

const AnalysesLinkCell = ({ data }) => {
  const {
    onAnalysesChange, allReactionAnalyses, analysisTabIndex, reactionShortLabel, getRowHandler
  } = useContext(VariationsGridContext);

  return (
    <AnalysesCell
      analyses={data.analyses ?? []}
      allReactionAnalyses={allReactionAnalyses}
      analysisTabIndex={analysisTabIndex}
      reactionShortLabel={reactionShortLabel}
      rowId={data.label}
      disabled={!permitOn(data.data)}
      onChange={(analyses) => onAnalysesChange(data.idx, analyses)}
      // Reads a dataset's reaction_variation.json against this row, and - once the user has
      // confirmed what it says - applies it through the row's own update handler, so it recomputes
      // exactly as typing the amounts would.
      resolveAutofill={(samples) => resolveAutofillSamples(data.data, samples)}
      applyAutofill={(resolved) => applyAutofillSamples(getRowHandler(data), resolved)}
    />
  );
};

AnalysesLinkCell.propTypes = {
  data: PropTypes.shape({
    idx: PropTypes.number.isRequired,
    label: PropTypes.oneOfType([
      PropTypes.number,
      PropTypes.string,
    ]).isRequired,
    data: PropTypes.instanceOf(Reaction).isRequired,
    analyses: PropTypes.arrayOf(
      PropTypes.oneOfType([PropTypes.string, PropTypes.number])
    ),
  }).isRequired,
};

const OpenVariationCell = ({ data }) => {
  const { setActiveVariation } = useContext(VariationsGridContext);

  const { onDeleteVariation, onCopyVariation } = useContext(VariationsGridContext);
  const [showConfirm, setShowConfirm] = useState(false);

  return (
    <ButtonGroup>
    <Button
      variant="info"
      size="sm"
      type="button"
      onClick={() => {
        setActiveVariation(data);
      }}
    >
      Open
    </Button>
      <Button
        variant="success"
        size="sm"
        type="button"
        title={`Copy variation ${data.label}`}
        aria-label={`Copy variation ${data.label}`}
        disabled={!permitOn(data.data)}
        onClick={() => onCopyVariation(data.idx)}
      >
        <i className="fa fa-clone" aria-hidden="true" />
      </Button>
      <DeleteButton
        disabled={!permitOn(data.data)}
        onClick={() => setShowConfirm(true)}
      />
      {showConfirm && (
        <AppModal
          show
          onHide={() => setShowConfirm(false)}
          animation={false}
          title="Confirm Removal"
          closeLabel="Cancel"
          primaryActionLabel="Remove variation"
          onPrimaryAction={() => {
            setShowConfirm(false);
            onDeleteVariation(data.idx);
          }}
        >
          {`Are you sure you want to remove variation ${data.label}?`}
        </AppModal>
      )}
    </ButtonGroup>
  );
};

OpenVariationCell.propTypes = {
  data: PropTypes.shape({
    idx: PropTypes.number.isRequired,
    label: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    data: PropTypes.instanceOf(Reaction).isRequired,
  }).isRequired,
};

/*
The row's note: shown in the cell, cut short to fit, and written in a modal - a note is prose, which a
single-line cell input would not do justice to. Without write permission the modal only shows it.
*/
const NotesCell = ({ data }) => {
  const { onNotesChange } = useContext(VariationsGridContext);
  const [draft, setDraft] = useState(null);
  const editable = permitOn(data.data);
  const notes = data.notes ?? '';

  return (
    <>
      <Button
        variant="link"
        size="sm"
        className="variations-notes-cell p-0 w-100 text-start text-truncate text-body text-decoration-none"
        title={notes || (editable ? 'Add a note' : '')}
        onClick={() => setDraft(notes)}
      >
        {notes || <span className="text-muted">{editable ? 'Add note' : '-'}</span>}
      </Button>
      {draft !== null && (
        <AppModal
          show
          onHide={() => setDraft(null)}
          animation={false}
          title={`Note for variation ${data.label}`}
          closeLabel="Cancel"
          primaryActionLabel="Save"
          primaryActionDisabled={!editable}
          onPrimaryAction={() => {
            onNotesChange(data.idx, draft);
            setDraft(null);
          }}
        >
          <Form.Control
            as="textarea"
            rows={6}
            value={draft}
            readOnly={!editable}
            placeholder="Start typing your note..."
            onChange={(event) => setDraft(event.target.value)}
          />
        </AppModal>
      )}
    </>
  );
};

NotesCell.propTypes = {
  data: PropTypes.shape({
    idx: PropTypes.number.isRequired,
    label: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    notes: PropTypes.string,
    data: PropTypes.instanceOf(Reaction).isRequired,
  }).isRequired,
};

const GroupCell = ({ data }) => {
  const { onGroupChange, onGroupBlur } = useContext(VariationsGridContext);

  return (
    <Form.Control
      type="text"
      size="sm"
      value={data.group.join('.')}
      disabled={!permitOn(data.data)}
      onChange={(event) => onGroupChange(event.target.value, data.idx)}
      onBlur={() => onGroupBlur(data.idx)}
    />
  );
};

GroupCell.propTypes = {
  data: PropTypes.shape({
    idx: PropTypes.number.isRequired,
    data: PropTypes.instanceOf(Reaction).isRequired,
    group: PropTypes.arrayOf(
      PropTypes.oneOfType([PropTypes.number, PropTypes.string])
    ).isRequired,
  }).isRequired,
};

/*
Header of a movable column. AG Grid drags the whole header cell, so the handle is an affordance
rather than the drag source; it is revealed on hover by the stylesheet.
*/
const DraggableHeader = ({
  displayName, column, enableSorting, progressSort
}) => (
  <div className="d-flex align-items-center gap-1 w-100">
    <DragHandle />
    <SortableHeaderName
      displayName={displayName}
      column={column}
      enableSorting={enableSorting}
      progressSort={progressSort}
    />
  </div>
);

DraggableHeader.propTypes = {
  displayName: PropTypes.string.isRequired,
  // eslint-disable-next-line react/forbid-prop-types
  column: PropTypes.object,
  enableSorting: PropTypes.bool,
  progressSort: PropTypes.func,
};

DraggableHeader.defaultProps = {
  column: null,
  enableSorting: false,
  progressSort: () => {},
};

/*
Heading of a group: its name - or what the group brings instead, e.g. the schema groups'
shared-sample name - and, for a group that may move, a drag handle. Showing and hiding columns is the
column chooser's job (ReactionVariationsColumnChooser), one place for the whole grid.

Deliberately not `w-100`: updateStickyNames travels this along the horizontal scroll inside its own
group, and measures it to know how far it may go, which only works while it is as wide as its contents
rather than as wide as the group.
*/
const GroupHeader = ({ displayName, movable, label }) => (
  <div className={`d-flex align-items-center gap-1 ${STICKY_GROUP_LABEL_CLASS}`}>
    {movable && <DragHandle />}
    {label ?? <span className="text-truncate">{displayName}</span>}
  </div>
);

GroupHeader.propTypes = {
  displayName: PropTypes.string.isRequired,
  movable: PropTypes.bool.isRequired,
  label: PropTypes.node,
};

GroupHeader.defaultProps = {
  label: null,
};

const buildColumnGroups = (variations, currentSegment, segmentFields) => {
  // The row-level columns are a group of their own so that the column chooser lists them like
  // everything else.
  const group = [
    {
      groupId: VARIATION_GROUP,
      headerName: 'Variation',
      pinned: 'left',
      // Row identity and the sticky material name belong at the left edge, so these stay put while
      // every other column can be dragged into whatever order suits the comparison.
      fixedPosition: true,
      columns: [
        {
          colId: 'variation_index',
          headerName: '#',
          // Not movable, so no DraggableHeader - but it sorts, and says so like every other column.
          headerComponent: SortableHeaderName,
          width: 75,
          valueGetter: ({ data }) => data.label,
          // Every row has a number of its own; that is not a value that differs between variations.
          context: { compareValue: () => null },
          // Rows are put in order by dragging them by this handle (see onRowDragEnd). AG Grid leaves
          // managed dragging out while the rows are sorted, as there is no order to drop into then.
          rowDrag: ({ data }) => permitOn(data.data),
          cellClass: 'text-center',
        },
        {
          colId: 'variation_control',
          headerName: 'Control',
          width: 125,
          // Buttons, with nothing to order by.
          sortable: false,
          cellRenderer: OpenVariationCell,
        },
        {
          colId: 'variation_group',
          headerName: 'Group',
          headerComponent: SortableHeaderName,
          headerComponentParams: {
            description: 'Groups variations, e.g. a screening series: enter a number such as 2 or 2.1. '
              + 'Sorting by this column orders 2.1 before 10.2.',
          },
          width: 110,
          valueGetter: ({ data }) => data.group,
          // "10.2" after "2.1", not before it: a group is a sequence of numbers, so it is compared
          // as one rather than as the text it is displayed as.
          comparator: compareGroups,
          cellClassRules: readOnlyRowRule,
          cellRenderer: GroupCell,
        },
      ],
    },
    /*
     Analyses are a group of their own rather than part of Variation: they get their own header and
     drag handle, and their own entry in the column chooser, so they can be hidden or moved
     independently.
     */
    {
      groupId: ANALYSES_GROUP,
      headerName: 'Analyses',
      columns: [
        {
          colId: 'variation_analyses',
          headerName: 'Linked analyses',
          width: 140,
          sortable: false,
          // Compared by the analyses a row links to, in whatever order it lists them.
          context: { compareValue: ({ data }) => [...(data.analyses ?? [])].map(String).sort() },
          cellRenderer: AnalysesLinkCell,
        },
      ],
    },
    {
      groupId: NOTES_GROUP,
      headerName: 'Notes',
      columns: [
        {
          colId: 'variation_notes',
          headerName: 'Notes',
          width: 200,
          valueGetter: ({ data }) => data.notes ?? '',
          cellClassRules: readOnlyRowRule,
          cellRenderer: NotesCell,
        },
      ],
    },
  ];

  // "Schema" shows the reaction scheme; every other entry of the picker is a segment klass, whose
  // editable fields become the columns instead.
  return group.concat(
    currentSegment === 'Schema'
      ? schemaBuildColumnGroups(variations)
      : segmentBuildColumnGroups(currentSegment, segmentFields)
  );
};

const buildColumnDefs = (columnGroups, hiddenColumns) => columnGroups.map((group) => {
  const movable = !group.fixedPosition;

  return {
    groupId: group.groupId,
    headerName: group.headerName,
    marryChildren: true,
    // AG Grid's own sticky label is off: updateStickyNames moves the heading instead, on the same
    // events as the material name cells, so the two travel together rather than on separate clocks.
    suppressStickyLabel: true,
    headerGroupComponent: GroupHeader,
    headerGroupComponentParams: {
      movable,
      // A group may bring params of its own, e.g. the schema groups' shared-sample label.
      ...(group.headerGroupComponentParams ?? {}),
    },
    children: group.columns.map((column) => ({
      // A movable column advertises it with a drag handle; the fixed ones keep whatever header they
      // brought along, e.g. the material column's scroll-following name.
      ...(movable ? { headerComponent: DraggableHeader } : {}),
      ...column,
      pinned: group.pinned,
      suppressMovable: !movable,
      lockPosition: movable ? undefined : 'left',
      hide: hiddenColumns.includes(column.colId),
    })),
  };
});

// Rows are picked by checkbox - for "Send to OpenStats" - not by clicking them, which would fight the inputs.
const ROW_SELECTION = {
  mode: 'multiRow', checkboxes: true, headerCheckbox: true, enableClickSelection: false,
};
const SELECTION_COLUMN_DEF = { pinned: 'left', width: 50, suppressMovable: true };

// Columns AG Grid adds of its own accord, such as the selection checkboxes, are named like this.
const isServiceColumn = (colId) => colId.startsWith('ag-Grid-');

const DEFAULT_COL_DEF = {
  editable: false,
  /*
  Every column sorts unless it says otherwise, and the ones that do not - Control, Analyses, and the
  rich text fields - turn it off where they are defined. A column of cell renderers has no value of
  its own, so each one carries a `valueGetter` saying what it is ordered by.
  */
  sortable: true,
  filter: false,
  resizable: true,
  // Columns are draggable; the Variation group opts out per column, see buildColumnGroups.
  autoHeight: true,
  cellStyle: { display: 'flex', alignItems: 'center', overflow: 'visible' },
  /*
  Hands the caret keys and the text shortcuts back to the input under the cursor.

  A cell holds a live input rather than an AG Grid editor, so `cellCtrl.editing` is never true, and
  the early return that normally keeps arrow keys working inside an editor never fires: the grid
  reads every arrow as "move to the next cell" and preventDefaults it, caret and all. Only keys
  aimed at a caret are taken back, and only from an input, so arrowing across the read-only cells
  still walks the grid as before. The same goes for Ctrl/Cmd+A and the other text shortcuts, which
  the grid would otherwise run as row operations - see isInputKeyboardEvent.
  */
  suppressKeyboardEvent: ({ event }) => isInputKeyboardEvent(event),
};

/*
Keeps one ReactionUpdateHandler per variation alive across renders. The handler owns the equivalent
lock state and the debounced mass input, so rebuilding it on every render would defeat both.
*/
const useRowHandlerFactory = (onReactionChange) => {
  const cache = useRef(new Map());
  const onReactionChangeRef = useRef(onReactionChange);

  useEffect(() => {
    onReactionChangeRef.current = onReactionChange;
  }, [onReactionChange]);

  return useCallback((row) => {
    const key = row.data?.id ?? row.idx;
    let entry = cache.current.get(key);

    if (!entry) {
      // Read the row from a ref so a handler built for index 2 keeps reporting the right index
      // after a preceding variation is removed.
      const rowRef = { current: row };
      const handler = new ReactionUpdateHandler({
        reaction: row.data,
        onReactionChange: (updatedReaction) => (
          onReactionChangeRef.current(updatedReaction, rowRef.current.idx)
        ),
        onLockEquivColChange: () => {},
      });
      entry = { handler, rowRef };
      cache.current.set(key, entry);
    } else {
      entry.rowRef.current = row;
      if (entry.handler.reaction !== row.data) {
        entry.handler.reaction = row.data;
      }
    }

    return entry.handler;
  }, []);
};

/*
A second horizontal scrollbar above the grid, kept in step with AG Grid's own at the bottom - as the
previous variations table had - so a wide table can be scrolled without first scrolling down to its
end. It mirrors the grid's scrollbar, pinned column offsets included, and so disappears with it when
nothing overflows. `gridToken` changes once the grid has built the elements it reads.
*/
const TopHorizontalScrollbar = ({ gridElementRef, gridToken }) => {
  const scrollbarRef = useRef(null);
  const spacerRef = useRef(null);

  useEffect(() => {
    const wrapper = gridElementRef.current;
    const scrollbar = scrollbarRef.current;
    const spacer = spacerRef.current;
    if (!wrapper || !scrollbar || !spacer) { return undefined; }

    const viewport = wrapper.querySelector('.ag-body-horizontal-scroll-viewport');
    const container = wrapper.querySelector('.ag-body-horizontal-scroll-container');
    if (!viewport || !container) { return undefined; }

    const leftSpacer = wrapper.querySelector('.ag-horizontal-left-spacer');
    const rightSpacer = wrapper.querySelector('.ag-horizontal-right-spacer');

    // Setting an equal position is skipped, which ends the loop of each bar reacting to the other.
    const sync = (source, target) => {
      if (target.scrollLeft !== source.scrollLeft) {
        target.scrollLeft = source.scrollLeft;
      }
    };
    const syncToGrid = () => sync(scrollbar, viewport);
    const syncFromGrid = () => sync(viewport, scrollbar);

    const syncDimensions = () => {
      scrollbar.style.height = `${viewport.offsetHeight}px`;
      scrollbar.style.marginLeft = `${leftSpacer ? leftSpacer.offsetWidth : 0}px`;
      scrollbar.style.marginRight = `${rightSpacer ? rightSpacer.offsetWidth : 0}px`;
      spacer.style.width = `${container.offsetWidth}px`;
      syncFromGrid();
    };
    syncDimensions();

    scrollbar.addEventListener('scroll', syncToGrid, { passive: true });
    viewport.addEventListener('scroll', syncFromGrid, { passive: true });

    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(syncDimensions);
    [viewport, container, leftSpacer, rightSpacer]
      .filter(Boolean)
      .forEach((element) => resizeObserver?.observe(element));

    return () => {
      scrollbar.removeEventListener('scroll', syncToGrid);
      viewport.removeEventListener('scroll', syncFromGrid);
      resizeObserver?.disconnect();
    };
  }, [gridElementRef, gridToken]);

  return (
    <div className="reaction-variations-grid__top-scroll" ref={scrollbarRef}>
      <div className="reaction-variations-grid__top-scroll-spacer" ref={spacerRef} />
    </div>
  );
};

TopHorizontalScrollbar.propTypes = {
  // eslint-disable-next-line react/forbid-prop-types
  gridElementRef: PropTypes.object.isRequired,
  gridToken: PropTypes.number.isRequired,
};

// Room left below the grid, so that its border and scrollbar do not sit on the card's edge.
const GRID_BOTTOM_GAP = 16;
// Never less than a few rows, however short the window.
const MIN_GRID_HEIGHT = 200;

/*
The grid grows with its rows (autoHeight), but only as far as one screen: with the Variations tab
scrolled to the top of the detail card, the tab bar, the toolbars and the whole grid fit what the card
shows. Past that the grid gets that fixed height and scrolls its rows itself, so the header and the
horizontal scrollbar stay in view. Returns the fixed height to apply, or null while the grid still fits.
*/
const useGridHeightCap = (gridElementRef, toolbarRef) => {
  const [gridHeight, setGridHeight] = useState(null);

  const syncGridHeight = useCallback(() => {
    const wrapper = gridElementRef.current;
    const scrollContainer = wrapper?.closest('.detail-card__scroll-container');
    if (!wrapper || !scrollContainer) {
      return;
    }

    // The tab bar, the toolbar and the top scrollbar: everything from the tab bar
    // down to the grid, measured as the distance between the two, which scrolling does not change.
    const tabBar = scrollContainer.querySelector('ul.nav-tabs.has-config-overlay');
    const above = wrapper.getBoundingClientRect().top - (tabBar ?? wrapper).getBoundingClientRect().top;
    const cap = Math.max(MIN_GRID_HEIGHT, Math.floor(scrollContainer.clientHeight - above - GRID_BOTTOM_GAP));

    /*
    The height the grid wants for all of its content. `.ag-center-cols-container` is sized to the
    full row set in both layouts, so this also detects when a capped grid has shrunk back under
    the cap.
    */
    const headerHeight = wrapper.querySelector('.ag-header')?.offsetHeight ?? 0;
    const rowsHeight = wrapper.querySelector('.ag-center-cols-container')?.offsetHeight ?? 0;
    const scrollbarHeight = wrapper.querySelector('.ag-body-horizontal-scroll')?.offsetHeight ?? 0;
    const naturalHeight = headerHeight + rowsHeight + scrollbarHeight + 2;

    setGridHeight(naturalHeight > cap ? cap : null);
  }, [gridElementRef]);

  useEffect(() => {
    syncGridHeight();
  }, [syncGridHeight]);

  // The card resized with the window, or the toolbar above the grid wrapped onto another line. Not
  // the grid itself, which changes its height in answer.
  useEffect(() => {
    const scrollContainer = gridElementRef.current?.closest('.detail-card__scroll-container');
    if (!scrollContainer || typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    const observer = new ResizeObserver(syncGridHeight);
    [scrollContainer, toolbarRef?.current].filter(Boolean).forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [gridElementRef, toolbarRef, syncGridHeight]);

  return { gridHeight, syncGridHeight };
};

const VariationSchemaTable = ({
                                variations,
                                onGridApiReady,
                                onReactionChange,
                                setActiveVariation,
                                onGroupChange,
                                onGroupBlur,
                                onCopyVariation,
                                onReorderVariations,
                                onNotesChange,
                                onDeleteVariation,
                                onAnalysesChange,
                                allReactionAnalyses,
                                analysisTabIndex,
                                reactionShortLabel,
                                reactionId,
                                columnChooserContainer,
                                currentSegment,
                                currentSegmentName,
}) => {
  /*
  Seeded from the stored layout so the very first column definitions already carry the right `hide`
  flags; the order is restored from the same state once the grid is ready. A column the stored layout
  does not know - a reaction without one, or a slot added since - starts as isHiddenByDefault says.
  */
  const [hiddenColumns, setHiddenColumns] = useState(() => {
    const storedState = getInitialColumnState(reactionId, currentSegmentName) ?? [];
    const storedColIds = new Set(storedState.map((column) => column.colId));
    const unknownColIds = buildColumnGroups(variations, currentSegmentName, currentSegment)
      .flatMap((group) => group.columns.map((column) => column.colId))
      .filter((colId) => !storedColIds.has(colId));

    return [
      ...storedState.filter((column) => column.hide).map((column) => column.colId),
      ...unknownColIds.filter((colId) => isHiddenByDefault(colId, currentSegmentName)),
    ];
  });
  /*
  Unit a whole column has been switched to from its header, by column id. This is state of the grid
  rather than something read back from the materials on every render: the inputs seed their unit
  into local state when they mount, so the cells are remounted on a change here - see
  MaterialFieldCell. Columns the header has not been used on are absent and follow their materials.
  */
  const [columnUnits, setColumnUnits] = useState({});
  const setColumnUnit = useCallback((colId, unit) => {
    setColumnUnits((previous) => ({ ...previous, [colId]: unit }));
  }, []);
  const [activeSlot, setActiveSlot] = useState(null);
  const [groupOrder, setGroupOrder] = useState([]);
  const gridApiRef = useRef(null);
  const gridElementRef = useRef(null);
  const restoredRef = useRef(false);
  // Bumped once the grid is ready, for TopHorizontalScrollbar to find the elements it mirrors.
  const [gridToken, setGridToken] = useState(0);
  const toolbarRef = useRef(null);
  const { gridHeight, syncGridHeight } = useGridHeightCap(gridElementRef, toolbarRef);

  /*
  Mirrors the grid's own top level header order into state, so the column chooser always lists the
  groups in the order they actually appear. The grid stays the single source of truth: both header
  drags and drags in the chooser end up here.
  */
  const syncGroupOrder = useCallback(() => {
    const api = gridApiRef.current;
    if (!api) {
      return;
    }

    const groupIds = (api.getAllDisplayedColumnGroups() ?? [])
      .filter((entry) => entry?.isColumn === false && !entry.isPadding?.())
      .map((entry) => entry.getGroupId());

    setGroupOrder((previous) => (
      previous.join('|') === groupIds.join('|') ? previous : groupIds
    ));
  }, []);

  /*
  Lays the groups out left to right by moving each one to a running column index. Groups locked to
  the left are counted but not moved: the grid would refuse anyway, and `syncGroupOrder` then pulls
  the column chooser back in line with what actually happened.
  */
  const applyGroupOrder = useCallback((orderedGroups) => {
    const api = gridApiRef.current;
    if (!api) {
      return;
    }

    // Columns of AG Grid's own - the row selection checkboxes - lead the list moveColumns indexes into.
    const serviceColumns = api.getAllGridColumns().findIndex((column) => !isServiceColumn(column.getColId()));
    let index = Math.max(serviceColumns, 0);
    orderedGroups.forEach((group) => {
      const colIds = group.columns?.map((column) => column.colId) || [];
      if (!group.fixedPosition) {
        api.moveColumns(colIds, index);
      }
      index += colIds.length;
    });
  }, []);
  const getRowHandler = useRowHandlerFactory(onReactionChange);

  /*
  Applies the change through the grid API so the columns are not rebuilt, and mirrors it into state
  so the column chooser stays in sync and a later structural rebuild keeps the same columns hidden.
  */
  const setColumnsHidden = useCallback((colIds, hidden) => {
    gridApiRef.current?.setColumnsVisible(colIds, !hidden);
    setHiddenColumns((previous) => {
      const next = new Set(previous);
      colIds.forEach((colId) => (hidden ? next.add(colId) : next.delete(colId)));
      return [...next];
    });
    // Also the user's choice for reactions that have no layout of their own yet.
    persistUserColumnKinds(colIds, hidden, currentSegmentName);
  }, [currentSegmentName]);

  /*
  Keeps each material's name cell at the left edge of the scrolled area for as long as its own group
  is on screen, then lets it scroll away with the group.

  AG Grid absolutely positions cells and sets their `left` inline, so `position: sticky` on the cell
  cannot work: it would drop out of that positioning, land at the row's left edge, and clamp against
  the whole row rather than its group. Translating the very same cell div is the equivalent that
  survives AG Grid's layout, and it is done imperatively because doing it through React state would
  re-render every cell of the grid on every scroll frame.
  */
  const updateStickyNames = useCallback(() => {
    const api = gridApiRef.current;
    const root = gridElementRef.current;
    if (!api || !root) {
      return;
    }

    const { left: scrollLeft } = api.getHorizontalPixelRange();

    root.querySelectorAll(`.ag-center-cols-container .${STICKY_NAME_CLASS}`).forEach((cell) => {
      const column = api.getColumn(cell.getAttribute('col-id'));
      if (!column) {
        return;
      }

      const columnLeft = column.getLeft() ?? 0;
      const columnRight = columnLeft + column.getActualWidth();
      const leaves = column.getParent()?.getDisplayedLeafColumns() ?? [];
      const lastLeaf = leaves[leaves.length - 1];
      const groupRight = lastLeaf
        ? (lastLeaf.getLeft() ?? 0) + lastLeaf.getActualWidth()
        : columnRight;

      // Never travel beyond the group: at its right edge the name goes out of view with it.
      const offset = Math.min(
        Math.max(scrollLeft - columnLeft, 0),
        Math.max(groupRight - columnRight, 0)
      );

      cell.style.transform = offset ? `translateX(${offset}px)` : '';
      cell.classList.toggle(STICKY_NAME_FLOATING_CLASS, offset > 0);
    });

    /*
    The group headings travel the same way, so a wide group still says which material slot is on
    screen when the scroll is halfway through it. The label rather than the header cell is moved -
    the cell is the group, and it is what the travel is clamped against.
    */
    root.querySelectorAll(`.ag-header-container .${STICKY_GROUP_LABEL_CLASS}`).forEach((label) => {
      const cell = label.closest('.ag-header-group-cell');
      if (!cell) {
        return;
      }

      const offset = Math.min(
        Math.max(scrollLeft - cell.offsetLeft, 0),
        Math.max(cell.offsetWidth - label.offsetWidth, 0)
      );

      label.style.transform = offset ? `translateX(${offset}px)` : '';
    });
  }, []);

  const syncActiveSlot = useCallback(() => {
    const api = gridApiRef.current;
    if (!api) {
      return;
    }

    const { left } = api.getHorizontalPixelRange();
    /*
    The name describes whatever sits at the left edge of the scrolled area. Anything that is not a
    material group there - Analyses, Reaction, or AG Grid's own padding groups - means there is no
    material to name, and the pinned column hides itself rather than naming some other material
    further to the right.
    */
    const firstVisible = api.getDisplayedCenterColumns().find(
      (column) => (column.getLeft() ?? 0) + column.getActualWidth() > left + 1
    );
    const parentGroupId = firstVisible?.getParent()?.getGroupId() ?? null;
    const groupId = parentGroupId?.includes(GROUP_ID_SEPARATOR) ? parentGroupId : null;

    setActiveSlot((previous) => {
      if (!groupId) {
        return previous === null ? previous : null;
      }
      if (previous && `${previous.matGroup}${GROUP_ID_SEPARATOR}${previous.sampleIdx}` === groupId) {
        return previous;
      }
      const [matGroup, sampleIdx] = groupId.split(GROUP_ID_SEPARATOR);
      return { matGroup, sampleIdx: Number(sampleIdx) };
    });
  }, []);

  const columnGroups = buildColumnGroups(variations, currentSegmentName, currentSegment);

  /*
  A column that appears while the grid is open - the slot of a material added to the reaction - starts
  as isHiddenByDefault says, like one the stored layout does not know.
  */
  const knownColIdsRef = useRef(null);
  const colIdsKey = columnGroups.flatMap((group) => group.columns.map((column) => column.colId)).join(',');
  useEffect(() => {
    const colIds = colIdsKey ? colIdsKey.split(',') : [];
    const known = knownColIdsRef.current;
    knownColIdsRef.current = new Set(colIds);
    if (!known) {
      return;
    }
    const api = gridApiRef.current;
    const added = colIds.filter((colId) => !known.has(colId));
    // Next to the columns they follow in the definitions, not at the end - see placeUnknownColumns.
    if (api && added.some((colId) => api.getColumn(colId))) {
      const others = api.getColumnState().filter(({ colId }) => !added.includes(colId));
      api.applyColumnState({ state: placeUnknownColumns(others, colIds), applyOrder: true });
      syncGroupOrder();
    }
    const hiddenByDefault = added.filter((colId) => isHiddenByDefault(colId, currentSegmentName));
    if (hiddenByDefault.length > 0) {
      api?.setColumnsVisible(hiddenByDefault, false);
      setHiddenColumns((previous) => [...new Set([...previous, ...hiddenByDefault])]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colIdsKey]);

  /*
  The pinned material column only ever shows the material of the slot currently at the left edge, so
  it is dead weight when there is no such slot - scrolled past the materials, or every material
  group hidden - or when no variation has a material in it. Hidden on top of the user's own choice
  rather than instead of it, so unhiding it from the picker still works once there is something to
  show again.
  */
  // Nothing is hidden automatically any more: the pinned material column that used to hide itself
  // when no material was in view has been replaced by the sticky name cells.
  const effectiveHiddenColumns = hiddenColumns;

  /*
  Keyed on the column layout only, deliberately not on `hiddenColumns`: visibility is applied via
  the grid API, so folding it in here would rebuild every column on each toggle.
  */
  const columnSignature = columnGroups
    .map((group) => {
      // `labelKey` marks a group whose heading depends on its data, e.g. the shared-sample name.
      const label = group.labelKey ? `=${group.labelKey}` : '';
      // With the heading, which for a product's Eq column follows its rows - Yield or Conv.
      const columns = group.columns.map((column) => `${column.colId}=${column.headerName}`);
      return `${group.groupId}${label}[${columns.join(',')}]`;
    })
    .join('|');

  const columnDefs = useMemo(
    () => buildColumnDefs(columnGroups, effectiveHiddenColumns),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [columnSignature]
  );

  /*
  A row added after a column's unit was switched from its header - a new or a copied variation - is
  built from the parent's materials and so comes in the parent's unit. It is brought to the column's
  unit here, so a column never shows mixed units. Only rows the grid has not seen before are touched:
  a unit switched in a single cell of an existing row stays as it is.
  */
  const knownRowIdsRef = useRef(null);
  const rowIdsKey = variations.map((variation) => variation.data?.id).join('|');
  useEffect(() => {
    const knownRowIds = knownRowIdsRef.current;
    knownRowIdsRef.current = new Set(variations.map((variation) => variation.data?.id));
    if (!knownRowIds) {
      return;
    }

    const addedRows = variations.filter((variation) => !knownRowIds.has(variation.data?.id));
    if (addedRows.length === 0) {
      return;
    }

    const switchedColumns = [];
    const collect = (definitions = []) => definitions.forEach((definition) => {
      const params = definition.headerComponentParams;
      if (params?.unitToggle && params.matGroup && columnUnits[definition.colId]) {
        switchedColumns.push({ ...params, unit: columnUnits[definition.colId] });
      }
      collect(definition.children);
    });
    collect(columnDefs);

    addedRows.forEach((variation) => {
      switchedColumns.forEach((column) => switchRowToUnit(variation, getRowHandler, column, column.unit));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowIdsKey]);

  /*
  The variations are rebuilt from the reaction whenever it changes, as new row objects under the same
  ids. AG Grid then hands a cell its new row only where the cell's value changed - so a cell showing
  more than its value, like the gas type next to a material's name, would keep showing the old row
  after e.g. a gas type change in the Scheme tab. A rebuilt list therefore redraws every cell.
  */
  useEffect(() => {
    gridApiRef.current?.refreshCells({ force: true });
  }, [variations]);

  /*
  Details the cells show on top of their values (see CELL_DETAILS), switched in the column chooser.
  They are shown and hidden by stylesheet, which changes how tall the cells are without AG Grid
  noticing: its autoHeight rows keep the height they were measured at, and would clip a detail. So
  the rows are measured again when they change.
  */
  const [shownDetails, setShownDetails] = useState(getShownCellDetails);
  const changeDetail = useCallback((key, shown) => {
    setShownDetails((previous) => {
      const next = { ...previous, [key]: shown };
      persistShownCellDetails(next);
      return next;
    });
  }, []);
  useEffect(() => {
    gridApiRef.current?.resetRowHeights();
    syncGridHeight();
  }, [shownDetails, syncGridHeight]);

  // Writes order, widths and hidden columns back to storage.
  const saveColumnState = () => {
    const api = gridApiRef.current;
    if (!api || !restoredRef.current) {
      return;
    }

    persistColumnState(reactionId, api.getColumnState(), currentSegmentName);
  };

  // Visibility changes settle in state, so they are persisted from here rather than from the grid's
  // visibility event, which fires before `hiddenColumns` has caught up.
  useEffect(() => {
    saveColumnState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hiddenColumns]);

  // The chooser lists the groups in the order the grid shows them.
  const groupsById = Object.fromEntries(columnGroups.map((group) => [group.groupId, group]));
  const orderedGroups = [
    ...groupOrder.map((groupId) => groupsById[groupId]).filter(Boolean),
    ...columnGroups.filter((group) => !groupOrder.includes(group.groupId)),
  ];

  /*
  "Reset to default" in the column chooser: the columns a reaction starts with when the user has
  chosen nothing (see isHiddenByDefault), the groups in their defined order, and no cell details. The
  user's remembered choices go as well, so other reactions without a layout of their own start from
  the default too.
  */
  const resetColumns = () => {
    const colIds = columnGroups.flatMap((group) => group.columns.map((column) => column.colId));
    const hidden = colIds.filter((colId) => isHiddenInDefaultLayout(colId, currentSegmentName));
    const api = gridApiRef.current;
    api?.setColumnsVisible(colIds.filter((colId) => !hidden.includes(colId)), true);
    api?.setColumnsVisible(hidden, false);
    setHiddenColumns(hidden);
    clearUserColumnKinds(currentSegmentName);
    applyGroupOrder(columnGroups);
    const noDetails = Object.fromEntries(Object.keys(shownDetails).map((key) => [key, false]));
    persistShownCellDetails(noDetails);
    setShownDetails(noDetails);
  };

  // See VariationsGridContext: intentionally a fresh object on every render.
  const gridContext = {
    variations,
    columnUnits,
    setColumnUnit,
    getRowHandler,
    setActiveVariation,
    onGroupChange,
    onGroupBlur,
    onCopyVariation,
    onNotesChange,
    onDeleteVariation,
    onAnalysesChange,
    allReactionAnalyses,
    analysisTabIndex,
    reactionShortLabel,
    activeSlot,
  };

  const columnChooser = (
    <ColumnChooser
      groups={orderedGroups.map(({
        groupId, headerName, fixedPosition, columns,
      }) => ({
        groupId,
        headerName,
        fixedPosition: !!fixedPosition,
        columns: columns.map(({ colId, headerName: columnName }) => ({ colId, headerName: columnName })),
      }))}
      hiddenColumns={hiddenColumns}
      // Worked out on every render: the rows are edited in place, so nothing would tell a memo to redo it.
      differingColumns={[...differingColumnIds(orderedGroups, variations)]}
      setColumnsHidden={setColumnsHidden}
      onReorderGroups={applyGroupOrder}
      shownDetails={shownDetails}
      onDetailsChange={changeDetail}
      onReset={resetColumns}
    />
  );

  return (

    <VariationsGridContext.Provider value={gridContext}>
      {/*
      The column chooser belongs with the buttons above the grid, so the parent hands in a place for it
      there; without one it sits right above the grid.
      */}
      {columnChooserContainer && createPortal(columnChooser, columnChooserContainer)}
      <div
        className={cs('reaction-variations-grid__toolbar position-relative', { 'mb-2': !columnChooserContainer })}
        ref={toolbarRef}
      >
        {!columnChooserContainer && columnChooser}
      </div>
      <TopHorizontalScrollbar gridElementRef={gridElementRef} gridToken={gridToken} />
      <div
        className={cs('ag-theme-alpine reaction-variations-grid', {
          'reaction-variations-grid--hide-iupac-names': !shownDetails.iupacNames,
          'reaction-variations-grid--hide-concentration-basis': !shownDetails.concentrationBasis,
          'reaction-variations-grid--hide-duration-times': !shownDetails.durationTimes,
        })}
        ref={gridElementRef}
        style={gridHeight ? { height: `${gridHeight}px` } : undefined}
      >
        <AgGridReact
          columnDefs={columnDefs}
          // Fresh array so an added or removed variation is picked up even though the parent
          // mutates the same array in place. `getRowId` makes AG Grid diff by id, so untouched
          // rows keep their nodes and their cells are left alone.
          rowData={[...variations]}
          getRowId={({ data }) => String(data.data?.id ?? data.idx)}
          // The selected rows are what "Send to OpenStats" sends.
          rowSelection={ROW_SELECTION}
          selectionColumnDef={SELECTION_COLUMN_DEF}
          // AG Grid moves the dragged row itself; the variations are then put in the order it shows.
          rowDragManaged
          animateRows
          onRowDragEnd={({ api }) => {
            const order = [];
            api.forEachNode((node) => order.push(node.data.idx));
            onReorderVariations(order);
          }}
          defaultColDef={DEFAULT_COL_DEF}
          domLayout={gridHeight ? 'normal' : 'autoHeight'}
          headerHeight={32}
          groupHeaderHeight={50}
          suppressCellFocus
          // Keeps a user's drag order when the columns are rebuilt for a structural reason, e.g. a
          // material being added, instead of snapping back to the order of the definitions.
          maintainColumnOrder
          // Dragging a column off the grid would hide it behind the column chooser's back, leaving its
          // checkboxes claiming it is visible. Hiding stays the chooser's job.
          suppressDragLeaveHidesColumns
          // The sticky name cell must survive being scrolled out of the rendered column window,
          // otherwise AG Grid destroys it halfway through its own group.
          suppressColumnVirtualisation
          onGridReady={({ api }) => {
            gridApiRef.current = api;
            setGridToken((token) => token + 1);
            // The parent's toolbar drives the CSV export, so it gets the api too.
            onGridApiReady?.(api);
            const storedState = getInitialColumnState(reactionId, currentSegmentName);
            if (storedState?.length) {
              api.applyColumnState({
                state: placeUnknownColumns(storedState, colIdsKey ? colIdsKey.split(',') : []),
                applyOrder: true,
              });
            }
            // Only from here on may events overwrite what was just loaded.
            restoredRef.current = true;
            syncActiveSlot();
            syncGroupOrder();
            updateStickyNames();
            syncGridHeight();
          }}
          onFirstDataRendered={() => {
            syncActiveSlot();
            updateStickyNames();
            syncGridHeight();
          }}
          onBodyScroll={() => {
            syncActiveSlot();
            updateStickyNames();
          }}
          onModelUpdated={() => {
            updateStickyNames();
            syncGridHeight();
          }}
          onVirtualColumnsChanged={() => {
            syncActiveSlot();
            updateStickyNames();
          }}
          onColumnResized={({ finished }) => {
            syncActiveSlot();
            updateStickyNames();
            if (finished) {
              saveColumnState();
            }
          }}
          onColumnPinned={saveColumnState}
          onColumnMoved={() => {
            syncActiveSlot();
            syncGroupOrder();
            updateStickyNames();
            saveColumnState();
          }}
          onDisplayedColumnsChanged={() => {
            syncGroupOrder();
          }}
        />
      </div>
    </VariationsGridContext.Provider>
  );
};

VariationSchemaTable.propTypes = {
  // Where the column chooser goes (see ReactionVariations); right above the grid without one.
  columnChooserContainer: PropTypes.instanceOf(typeof Element === 'undefined' ? Object : Element),
  onGridApiReady: PropTypes.func,
  variations: PropTypes.arrayOf(PropTypes.shape({
    idx: PropTypes.number.isRequired,
    group: PropTypes.arrayOf(
      PropTypes.oneOfType([PropTypes.number, PropTypes.string])
    ).isRequired,
    data: PropTypes.instanceOf(Reaction).isRequired,
  })).isRequired,
  onReactionChange: PropTypes.func.isRequired,
  setActiveVariation: PropTypes.func.isRequired,
  onGroupChange: PropTypes.func.isRequired,
  onGroupBlur: PropTypes.func.isRequired,
  onCopyVariation: PropTypes.func.isRequired,
  onReorderVariations: PropTypes.func.isRequired,
  onNotesChange: PropTypes.func.isRequired,
  onDeleteVariation: PropTypes.func.isRequired,
  onAnalysesChange: PropTypes.func.isRequired,
  allReactionAnalyses: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
    name: PropTypes.string,
  })).isRequired,
  // Where an analysis is in the Analyses tab, for the links to it; by its place in allReactionAnalyses without.
  analysisTabIndex: PropTypes.func,
  reactionShortLabel: PropTypes.string,
  reactionId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
  currentSegment: PropTypes.shape({}),
  currentSegmentName: PropTypes.string.isRequired
};

VariationSchemaTable.defaultProps = {
  columnChooserContainer: null,
  onGridApiReady: null,
  analysisTabIndex: null,
  reactionShortLabel: '',
  currentSegment: null
};

export {
  isInputKeyboardEvent,
  useGridHeightCap,
  READ_ONLY_CELL_CLASS,
  STICKY_NAME_CLASS
};

export default VariationSchemaTable;
