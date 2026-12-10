/* eslint-disable react/display-name, no-param-reassign, react-hooks/immutability */
import { AgGridReact } from 'ag-grid-react';
import ReactDOM from 'react-dom';
import React, {
  useRef, useState, useCallback, useEffect, useMemo
} from 'react';
import {
  Button, OverlayTrigger, Tooltip, Alert,
  ButtonGroup
} from 'react-bootstrap';
import { isEqual } from 'lodash';
import PropTypes from 'prop-types';
import Reaction from 'src/models/Reaction';
import {
  createVariationsRow, copyVariationsRow, updateVariationsRow, getVariationsColumns, materialTypes,
  addMissingColumnsToVariations, removeObsoleteColumnsFromVariations, getColumnDefinitions,
  removeObsoleteColumnDefinitions, getInitialGridState, persistRowOrder, setRowOrder,
  areVariationsEqualIgnoringOrder, setLayout, persistTableLayout, cellDataTypes,
  getReactionSegments, processHeaderForCsvExport
} from 'src/apps/mydb/elements/details/reactions/variationsTab/ReactionVariationsUtils';
import {
  getReactionAnalyses, updateAnalyses, AutofillVariationSamplesModal
} from 'src/apps/mydb/elements/details/reactions/variationsTab/ReactionVariationsAnalyses';
import {
  updateVariationsOnAuxChange, getReactionMaterials, getReactionMaterialsIDsToLabels,
  removeObsoleteMaterialColumns, updateColumnDefinitionsMaterialsOnAuxChange,
  getReactionMaterialsHashes, resolveReactionVolumeFromContext, getValidReactionVolume,
  cellIsEditable, SAMPLE_LABELS_WITH_SUM
} from 'src/apps/mydb/elements/details/reactions/variationsTab/ReactionVariationsMaterials';
import {
  ColumnSelection,
  RemoveVariationsModal,
  TopHorizontalScrollbar
} from 'src/apps/mydb/elements/details/reactions/variationsTab/ReactionVariationsComponents';
import ReactionVariationsSummary
  from 'src/apps/mydb/elements/details/reactions/variationsTab/ReactionVariationsSummary';
import { analysisAccordionIndex, mergeFetchedStatisticalAnalyses }
  from 'src/apps/mydb/elements/details/reactions/variationsTab/ReactionVariationsSummaryUtils';
import columnDefinitionsReducer
  from 'src/apps/mydb/elements/details/reactions/variationsTab/ReactionVariationsReducers';
import GasPhaseReactionStore from 'src/stores/alt/stores/GasPhaseReactionStore';
import UIStore from 'src/stores/alt/stores/UIStore';
import { rootStore } from 'src/stores/mobx/RootStore';
import ThirdPartyAppFetcher from 'src/fetchers/ThirdPartyAppFetcher';

const OPENSTATS_TPA_NAME = 'OpenStats';

const findOpenStatsApp = () => {
  const { thirdPartyApps = [] } = UIStore.getState() ?? {};
  return thirdPartyApps.find((tpa) => tpa.name === OPENSTATS_TPA_NAME);
};

const notify = ({ title, message, level }) => rootStore.notificationsStore.add({
  title,
  message,
  level,
  autoDismiss: 10,
  position: 'tr',
});

const initializeGridStore = (initialVariations = []) => ({
  reactionVariations: initialVariations,
  selectedColumns: getVariationsColumns(initialVariations),
  columnDefinitions: [],
  reactionSegments: {},
  asyncDataLoaded: false,
  gridVersion: 0,
});

const initializeReactionVolumeByRowId = (rows = [], reactionVolume = null) => {
  const validReactionVolume = getValidReactionVolume(reactionVolume);
  if (!validReactionVolume) {
    return {};
  }

  return Object.fromEntries(
    rows
      .filter((row) => row?.id !== undefined && row?.id !== null)
      .map((row) => [row.id, validReactionVolume])
  );
};

const ReactionVariations = ({ reaction, onReactionChange }) => {
  const reactionHasPolymers = reaction.hasPolymers();
  const reactionShortLabel = reaction.short_label;
  const reactionMaterials = getReactionMaterials(reaction);
  const reactionMaterialsHashes = getReactionMaterialsHashes(
    reactionMaterials,
    reaction.gaseous,
    GasPhaseReactionStore.getState().reactionVesselSizeValue
  );
  const gasMode = reaction.gaseous;
  const allReactionAnalyses = getReactionAnalyses(reaction);
  const { dispValue: durationValue = null, dispUnit: durationUnit = 'None' } = reaction.durationDisplay ?? {};
  const { userText: temperatureValue = null, valueUnit: temperatureUnit = 'None' } = reaction.temperature ?? {};
  const vesselVolume = GasPhaseReactionStore.getState().reactionVesselSizeValue;
  const defaultReactionVolume = getValidReactionVolume(reaction.volume);
  const reactionVolumeByRowIdRef = useRef(
    initializeReactionVolumeByRowId(reaction.variations ?? [], defaultReactionVolume)
  );
  const [useReactionVolumeOverride, setUseReactionVolumeOverride] = useState(null);
  const reactionConcentrationMode = reaction.concentration_mode
    ?? (reaction.use_reaction_volume
      ? Reaction.CONCENTRATION_MODES.REACTION_VOLUME
      : Reaction.CONCENTRATION_MODES.SOLVENTS_ONLY);
  const concentrationMode = useReactionVolumeOverride == null
    ? reactionConcentrationMode
    : (useReactionVolumeOverride
      ? Reaction.CONCENTRATION_MODES.REACTION_VOLUME
      : Reaction.CONCENTRATION_MODES.COMBINED);
  const useReactionVolume = concentrationMode === Reaction.CONCENTRATION_MODES.REACTION_VOLUME;
  const concentrationContext = useMemo(() => ({
    concentrationMode,
    useReactionVolume,
    lockReactionVolume: reaction.lock_reaction_volume,
    reactionVolumeByRowIdRef,
  }), [concentrationMode, reaction.lock_reaction_volume, useReactionVolume]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUseReactionVolumeOverride(null);
  }, [reactionConcentrationMode]);

  const gridRef = useRef(null);
  const gridWrapperRef = useRef(null);
  const [gridToken, setGridToken] = useState(0);
  const pendingReactionVariations = useRef(null);
  // The variations as pruned for display on load; not propagated to the parent unless edited afterwards.
  const loadedReactionVariations = useRef(null);
  // The load-time pruning of removed segments only (material keys kept), which is handed to the parent.
  const loadSegmentPrunedVariations = useRef(null);
  const previousReactionMaterialsHashes = useRef(reactionMaterialsHashes);
  const previousGasMode = useRef(gasMode);
  const previousAllReactionAnalyses = useRef(allReactionAnalyses);

  const [gridStore, setGridStore] = useState(() => initializeGridStore(reaction.variations ?? []));
  /*
  Samples awaiting the user's confirmation before being written into a variation row, handed
  up by <AnalysesCellEditor>. Held here, outside the grid, because applying them bumps
  gridVersion and thus re-mounts <AgGridReact> — anything the grid renders dies with it.
  */
  const [pendingAutofill, setPendingAutofill] = useState(null);
  const [awaitingOpenStatsResult, setAwaitingOpenStatsResult] = useState(false);
  // The registered apps reach UIStore only once the UI has initialised, possibly after this mounts.
  const [openStatsApp, setOpenStatsApp] = useState(findOpenStatsApp);
  useEffect(() => {
    const onUIStoreChange = () => setOpenStatsApp(findOpenStatsApp());
    UIStore.listen(onUIStoreChange);
    return () => UIStore.unlisten(onUIStoreChange);
  }, []);
  // OpenStats stores its result server-side. Its analyses are hung into the open reaction's
  // container rather than reloading the reaction, which would throw away unsaved edits.
  const handleOpenStatsContainerFetched = useCallback((fetchedContainer) => {
    const hadUnsavedChanges = reaction.isPendingToSave;
    const added = mergeFetchedStatisticalAnalyses(reaction.container, fetchedContainer);
    if (added.length === 0) {
      return;
    }
    // The added analyses are already saved; marking them as an edit would block sending and
    // ask to save on close. Called from a promise, React 17 would render onReactionChange's
    // setState at once, before updateChecksum; batching holds the render until both ran.
    ReactDOM.unstable_batchedUpdates(() => {
      onReactionChange(reaction);
      if (!hadUnsavedChanges) {
        reaction.updateChecksum();
      }
      setAwaitingOpenStatsResult(false);
    });
  }, [reaction, onReactionChange]);

  const {
    reactionVariations,
    selectedColumns,
    columnDefinitions,
    reactionSegments,
    asyncDataLoaded,
    gridVersion,
  } = gridStore;

  // eslint-disable-next-line react-hooks/exhaustive-deps
  // Fetch grid state on every re-mount.
  const initialGridState = useMemo(
    () => getInitialGridState(reaction.id),
    [reaction.id]
  );

  useEffect(() => {
    /*
    Reset store when parent's `reaction.variations` diverges from `reactionVariations`

    The identity of the `reaction` object is not stable across saves: Saving builds a fresh
    `new Reaction(...)`, so this effect fires on every Save, not only on discard/reload/restore.
    Reset the store only on a genuine out-of-band replacement of the variations, i.e.,
   .
    A Save (rows we just wrote back, deep-equal) or an unrelated Scheme-tab edit (variations untouched) must NOT reset,
    otherwise the user's in-session column selection, layout, and pending edits are lost.
    The comparison ignores row order: the server returns the rows in id order, while the display order
    is a per-browser preference (see `setRowOrder`).
    Switching reactions is handled separately by the <Tab key={`variations_${reaction.id}`}>
    remount, which re-seeds the store via the useState initializer.
    */
    if (asyncDataLoaded && areVariationsEqualIgnoringOrder(reactionVariations, reaction.variations ?? [])) {
      return undefined;
    }

    let isSubscribed = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setGridStore(initializeGridStore(reaction.variations ?? []));
    reactionVolumeByRowIdRef.current = initializeReactionVolumeByRowId(
      reaction.variations ?? [],
      defaultReactionVolume
    );
    setUseReactionVolumeOverride(null);
    pendingReactionVariations.current = null;
    previousReactionMaterialsHashes.current = reactionMaterialsHashes;
    previousGasMode.current = gasMode;
    previousAllReactionAnalyses.current = allReactionAnalyses;

    const fetchData = async () => {
      const segments = await getReactionSegments(reaction);
      if (!isSubscribed) {
        return;
      }

      setGridStore((previousGridStore) => {
        const columnsWithAvailableSegments = {
          ...previousGridStore.selectedColumns,
          segments: previousGridStore.selectedColumns.segments.filter(
            (segment) => Object.hasOwn(segments, segment)
          )
        };
        /*
        Variations can reference materials the reaction no longer has, e.g., a material removed in the "Scheme" tab
        while this tab was unmounted. Such columns can't be displayed, so they are pruned here for display only:
        the propagation effect below doesn't hand the material pruning to the parent (the backend drops those keys
        whenever it saves the materials), so merely opening the tab doesn't mark the reaction as changed.
        Removed segments are pruned for real: the backend keeps their keys.
        */
        const segmentPrunedVariations = removeObsoleteColumnsFromVariations(
          previousGridStore.reactionVariations,
          columnsWithAvailableSegments
        );
        loadSegmentPrunedVariations.current = areVariationsEqualIgnoringOrder(
          segmentPrunedVariations,
          previousGridStore.reactionVariations
        ) ? null : segmentPrunedVariations;
        const updatedSelectedColumns = removeObsoleteMaterialColumns(
          reactionMaterials,
          columnsWithAvailableSegments
        );
        let updatedReactionVariations = removeObsoleteColumnsFromVariations(
          previousGridStore.reactionVariations,
          updatedSelectedColumns
        );
        let updatedColumnDefinitions = getColumnDefinitions(
          updatedSelectedColumns,
          reactionMaterials,
          segments,
          gasMode,
        );

        updatedColumnDefinitions = setLayout(reaction.id, updatedColumnDefinitions);
        updatedReactionVariations = setRowOrder(reaction.id, updatedReactionVariations);
        loadedReactionVariations.current = updatedReactionVariations;

        return {
          ...previousGridStore,
          reactionSegments: segments,
          selectedColumns: updatedSelectedColumns,
          reactionVariations: updatedReactionVariations,
          columnDefinitions: updatedColumnDefinitions,
          asyncDataLoaded: true,
          gridVersion: previousGridStore.gridVersion + 1,
        };
      });
    };

    fetchData();
    return () => {
      isSubscribed = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultReactionVolume, reaction]);

  useEffect(() => {
    /*
    Propagate updates to parent
    */
    if (!asyncDataLoaded) {
      return;
    }
    /*
    An unsaved reaction (e.g., a copy) keeps its variations untouched: its materials are all new, so their columns
    can't be shown yet, and the backend maps the variations to the saved materials on create.
    */
    if (reaction.isNew) {
      return;
    }
    if (reactionVariations === loadedReactionVariations.current) {
      const segmentPrunedVariations = loadSegmentPrunedVariations.current;
      loadSegmentPrunedVariations.current = null;
      if (segmentPrunedVariations) {
        reaction.variations = segmentPrunedVariations;
        onReactionChange(reaction);
      }
      return;
    }
    if (areVariationsEqualIgnoringOrder(reaction.variations, reactionVariations)) {
      return;
    }

    reaction.variations = reactionVariations;
    onReactionChange(reaction);
  }, [asyncDataLoaded, onReactionChange, reaction, reactionVariations]);

  useEffect(() => {
    if (!asyncDataLoaded) {
      return;
    }

    if (gasMode !== previousGasMode.current) {
      /*
      Update gas mode according to "Scheme" tab.
      */
      const updatedSelectedColumns = getVariationsColumns([]);
      const materialsByType = Object.keys(materialTypes).reduce((materials, materialType) => {
        materials[materialType] = [];
        return materials;
      }, {});

      setGridStore((previousGridStore) => ({
        ...previousGridStore,
        selectedColumns: updatedSelectedColumns,
        columnDefinitions: getColumnDefinitions(
          updatedSelectedColumns,
          materialsByType,
          previousGridStore.reactionSegments,
          gasMode
        ),
        reactionVariations: [],
        gridVersion: previousGridStore.gridVersion + 1,
      }));
      /*
      An unsaved reaction isn't propagated by the effect above, but this reset must reach it: entries made for the
      previous gas mode don't fit the new one.
      */
      if (reaction.isNew && (reaction.variations ?? []).length > 0) {
        reaction.variations = [];
        onReactionChange(reaction);
      }

      previousGasMode.current = gasMode;
      previousReactionMaterialsHashes.current = reactionMaterialsHashes;
      return;
    }

    if (isEqual(reactionMaterialsHashes, previousReactionMaterialsHashes.current)) {
      return;
    }
    /*
    Keep set of materials up-to-date.
    Materials could have been added or removed in the "Scheme" tab.
    We need to only *remove* obsolete materials, not *add* missing ones, since users add materials manually.
    */
    setGridStore((previousGridStore) => {
      const updatedSelectedColumns = removeObsoleteMaterialColumns(
        reactionMaterials,
        previousGridStore.selectedColumns
      );

      let updatedReactionVariations = removeObsoleteColumnsFromVariations(
        previousGridStore.reactionVariations,
        updatedSelectedColumns
      );

      let updatedColumnDefinitions = removeObsoleteColumnDefinitions(
        previousGridStore.columnDefinitions,
        updatedSelectedColumns
      );
      /*
      Update column definitions to account for potential changes in the corresponding materials' gas type.
      */
      updatedColumnDefinitions = updateColumnDefinitionsMaterialsOnAuxChange(
        updatedColumnDefinitions,
        reactionMaterials,
        gasMode
      );
      /*
      Update materials in response to changes in non-editable quantities from the "Scheme" tab.
      */
      updatedReactionVariations = updateVariationsOnAuxChange(
        updatedReactionVariations,
        reactionMaterials,
        gasMode,
        vesselVolume
      );

      return {
        ...previousGridStore,
        selectedColumns: updatedSelectedColumns,
        columnDefinitions: updatedColumnDefinitions,
        reactionVariations: updatedReactionVariations,
        gridVersion: previousGridStore.gridVersion + 1,
      };
    });

    previousReactionMaterialsHashes.current = reactionMaterialsHashes;
  }, [
    asyncDataLoaded,
    gasMode,
    onReactionChange,
    reaction,
    reactionMaterials,
    reactionMaterialsHashes,
    vesselVolume,
  ]);

  useEffect(() => {
    if (!asyncDataLoaded) {
      return;
    }

    if (isEqual(allReactionAnalyses, previousAllReactionAnalyses.current)) {
      return;
    }
    /*
    The "Variations" tab holds references to analyses in the "Analyses" tab.
    Users can add, remove, or edit analyses in the "Analyses" tab.
    Every analysis in the "Analyses" tab can be assigned to one or more rows in the "Variations" tab.
    Each row in the variations table keeps references to its assigned analyses
    by tracking the corresponding `analysesIDs`.
    In the example below, variations row "A" keeps a reference to `analysesIDs` "1",
    whereas variations row "C" keeps references to "1" and "3".
    The set of all `analysesIDs` that are referenced by variations is called `referenceIDs`.

    Figure 1
    Analyses tab  Variations tab
    .---.         .---------.
    | 1 |<--------| A: 1    |
    |---|     \   |---------|
    | 2 |      \  | B:      |
    |---|       \ |---------|
    | 3 |<-------\| C: 1, 3 |
    |---|         `---------`
    | 4 |
    `---`

    The table below shows how to keep the state consistent across the "Analyses" tab and "Variations" tab.
    "X" denotes absence of ID.

    Table 1
    .-------------- ---------------- -------------------------------------------------.
    | Analyses tab  | Variations tab | action                                         |
    | (analysesIDs) | (referenceIDs) |                                                |
    |-------------- |--------------- |----------------------------------------------- |
    | ID            | ID             | None                                           |
    |-------------- |--------------- |----------------------------------------------- |
    | X             | ID             | Container with ID removed in "Analyses" tab.   |
    |               |                | Remove ID from `referenceIDs`.                 |
    |-------------- |--------------- |----------------------------------------------- |
    | ID            | X              | Row that's tracking ID removed in "Variations" |
    |               |                | tab. No action required since "Analyses" tab   |
    |               |                | only displays associations to existing rows.   |
    `-------------- ---------------- -------------------------------------------------`
    */
    setGridStore((previousGridStore) => ({
      ...previousGridStore,
      reactionVariations: updateAnalyses(previousGridStore.reactionVariations, allReactionAnalyses)
    }));

    previousAllReactionAnalyses.current = allReactionAnalyses;
  }, [allReactionAnalyses, asyncDataLoaded]);

  const setColumnDefinitions = useCallback((action) => {
    setGridStore((previousGridStore) => ({
      ...previousGridStore,
      columnDefinitions: columnDefinitionsReducer(previousGridStore.columnDefinitions, action)
    }));
  }, []);

  const copyRow = useCallback((data) => {
    const copiedRow = copyVariationsRow(data, reactionVariations);
    const copiedRowReactionVolume = getValidReactionVolume(reactionVolumeByRowIdRef.current?.[data.id])
      ?? defaultReactionVolume;
    if (copiedRowReactionVolume) {
      reactionVolumeByRowIdRef.current[copiedRow.id] = copiedRowReactionVolume;
    }

    setGridStore((previousGridStore) => ({
      ...previousGridStore,
      reactionVariations: [...previousGridStore.reactionVariations, copiedRow]
    }));
  }, [defaultReactionVolume, reactionVariations]);

  const removeRow = useCallback((data) => {
    delete reactionVolumeByRowIdRef.current[data.id];
    setGridStore((previousGridStore) => ({
      ...previousGridStore,
      reactionVariations: previousGridStore.reactionVariations.filter((row) => row.id !== data.id)
    }));
  }, []);

  const updateRow = useCallback(({ data: oldRow, colDef, newValue }) => {
    const { field } = colDef;
    const baseConcentrationContext = {
      ...concentrationContext,
      reactionVolumeByRowId: reactionVolumeByRowIdRef.current,
    };
    const shouldUseEditScopedVolume = colDef.entry === 'concentration'
      && concentrationContext.lockReactionVolume
      && !concentrationContext.useReactionVolume;

    const editScopedReactionVolume = shouldUseEditScopedVolume
      ? getValidReactionVolume(resolveReactionVolumeFromContext(baseConcentrationContext, oldRow))
      : null;

    const concentrationContextForEdit = editScopedReactionVolume
      ? { ...baseConcentrationContext, editScopedReactionVolume }
      : baseConcentrationContext;

    const updatedRow = updateVariationsRow(
      oldRow,
      field,
      newValue,
      reactionHasPolymers,
      {
        changedEntry: colDef.entry,
        concentrationContext: concentrationContextForEdit,
        onConcentrationContextUpdate: (contextUpdate) => {
          if (typeof contextUpdate?.useReactionVolume === 'boolean') {
            setUseReactionVolumeOverride(contextUpdate.useReactionVolume);
          }

          const rowVolumePatch = contextUpdate?.reactionVolumeByRowIdPatch;
          if (rowVolumePatch && typeof rowVolumePatch === 'object') {
            reactionVolumeByRowIdRef.current = {
              ...reactionVolumeByRowIdRef.current,
              ...rowVolumePatch,
            };
          }
        }
      }
    );

    const updatedPendingReactionVariations = pendingReactionVariations.current ?? reactionVariations;
    pendingReactionVariations.current = updatedPendingReactionVariations.map(
      (row) => (row.id === oldRow.id ? updatedRow : row)
    );
    gridRef.current.api.applyTransaction({ update: [updatedRow] });
  }, [concentrationContext, reactionVariations, reactionHasPolymers]);

  /*
  Defer setReactionVariations until all cell editing has stopped.
  Without deferring, ongoing edits (e.g., moving edit focus to cell Y by committing edit of cell X with tab)
  are unintentionally killed during the re-render that's triggered by calling setReactionVariations.
  pendingReactionVariations accumulates intermediate updates that are submitted only when there aren't any ongoing edits.
  */
  const handleCellEditingStopped = useCallback((event) => {
    if (pendingReactionVariations.current !== null && event.api.getEditingCells().length === 0) {
      const updatedReactionVariations = pendingReactionVariations.current;
      setGridStore((previousGridStore) => ({
        ...previousGridStore,
        reactionVariations: updatedReactionVariations
      }));
      pendingReactionVariations.current = null;
    }
  }, []);

  /*
  Resolve the material a `reaction_variation.json` sample identifier refers to.
  Labels are tried in `SAMPLE_LABELS_WITH_SUM` order rather than material order, so an
  identifier that is one material's `short_label` and another's `molecule_formula`
  resolves to the former instead of to whichever material happens to come first.
  */
  const findAutofillVariationSampleFromAnalysis = useCallback(({ sampleIdentifier }) => {
    const flatMaterials = Object.entries(reactionMaterials)
      .flatMap(([matTypeKey, matList]) => matList.map((matListed) => ({ matType: matTypeKey, matItem: matListed })));

    return SAMPLE_LABELS_WITH_SUM.reduce(
      (found, labelKey) => found ?? flatMaterials.find(({ matItem }) => matItem[labelKey] === sampleIdentifier),
      undefined
    );
  }, [reactionMaterials]);

  /*
  Autofill a variation row from an analysis dataset: locate the material matching the
  sample identifier, make its column visible (selecting it first if needed), and write
  the parsed value into the row. Runs as one functional store update so it composes with
  concurrent column/row updates.
  */
  const handleAutofillVariationSampleFromAnalysis = useCallback(({
    foundMat: { matType, matItem },
    value,
    unit,
    variationRow
  }) => {
    setGridStore((previousGridStore) => {
      const {
        selectedColumns: previousSelectedColumns,
        columnDefinitions: previousColumnDefinitions,
        reactionVariations: previousReactionVariations,
        reactionSegments: previousReactionSegments,
      } = previousGridStore;

      let updatedSelectedColumns = previousSelectedColumns;
      let updatedReactionVariations = previousReactionVariations;
      let updatedColumnDefinitions = previousColumnDefinitions;

      if (!previousSelectedColumns[matType].some((x) => x === `${matItem.id}`)) {
        updatedSelectedColumns = {
          ...previousSelectedColumns,
          [matType]: [...previousSelectedColumns[matType], `${matItem.id}`]
        };
        updatedReactionVariations = addMissingColumnsToVariations({
          materials: reactionMaterials,
          segments: previousReactionSegments,
          selectedColumns: updatedSelectedColumns,
          variations: previousReactionVariations,
          reactionHasPolymers,
          durationValue,
          durationUnit,
          temperatureValue,
          temperatureUnit,
          gasMode,
          vesselVolume
        });
        updatedColumnDefinitions = columnDefinitionsReducer(
          previousColumnDefinitions,
          {
            type: 'apply_column_selection',
            materials: reactionMaterials,
            segments: previousReactionSegments,
            selectedColumns: updatedSelectedColumns,
            gasMode
          }
        );
      }

      const targetRow = updatedReactionVariations.find((row) => row.id === variationRow.id);
      /*
      Only entries that the grid itself would let a user edit are eligible: an entry
      without a `valueParser` (e.g. `yield`) or one `cellIsEditable` rejects (a product's
      `amount`, the reference material's `equivalent`) cannot be written, and silently
      un-hiding its column while writing nothing is worse than skipping the value.
      An absent unit is not a wildcard either - `equivalent`'s `units` is `[null]`, so an
      unguarded `includes` would route any unitless value into the equivalent column.
      */
      const matchedColDef = unit == null ? undefined : updatedColumnDefinitions
        .find((matGroup) => matGroup.groupId === matType)?.children
        ?.find((matCd) => matCd.groupId === `${matItem.id}`)?.children
        ?.find((child) => {
          if (!cellDataTypes[child.cellDataType]?.valueParser) return false;
          if (unit === '%' && child.entry === 'equivalent') return true;
          return (child.units ?? []).includes(unit);
        });
      if (!targetRow || !matchedColDef) {
        return previousGridStore;
      }

      const colDef = { ...matchedColDef, hide: false, displayUnit: unit };
      if (!cellIsEditable({ data: targetRow, colDef })) {
        return previousGridStore;
      }

      const { valueParser } = cellDataTypes[colDef.cellDataType];
      const updatedRow = {
        ...targetRow,
        [matType]: {
          ...targetRow[matType],
          [`${matItem.id}`]: valueParser({
            data: targetRow,
            oldValue: targetRow[matType][`${matItem.id}`],
            newValue: `${value}`,
            colDef,
            context: { reactionHasPolymers }
          }),
        },
      };

      updatedColumnDefinitions = updatedColumnDefinitions.map((matGroup) => {
        if (matGroup.groupId !== matType) return matGroup;
        return {
          ...matGroup,
          children: matGroup.children.map((matCd) => {
            if (matCd.groupId !== `${matItem.id}`) return matCd;
            return {
              ...matCd,
              children: matCd.children.map((child) => (child.colId === colDef.colId ? colDef : child)),
            };
          }),
        };
      });

      /*
      Return a new `reactionVariations` array instead of mutating the row in place: the
      "propagate updates to parent" effect only fires on an identity change, and calling
      `onReactionChange` from inside this updater would set state on <ReactionDetails>
      during this component's render.
      */
      return {
        ...previousGridStore,
        reactionVariations: updatedReactionVariations.map(
          (row) => (row.id === targetRow.id ? updatedRow : row)
        ),
        columnDefinitions: updatedColumnDefinitions,
        selectedColumns: updatedSelectedColumns,
        gridVersion: previousGridStore.gridVersion + 1,
      };
    });
  }, [
    reactionMaterials,
    reactionHasPolymers,
    durationValue,
    durationUnit,
    temperatureValue,
    temperatureUnit,
    gasMode,
    vesselVolume,
  ]);

  if (reaction.isNew) {
    return (
      <Alert variant="info">
        Save the reaction to enable the variations tab.
      </Alert>
    );
  }

  const handleRowDrag = (event) => {
    const rowOrder = [];
    event.api.forEachNode((node) => rowOrder.push(node.data.id));

    persistRowOrder(reaction.id, rowOrder);
    const reorderedVariations = rowOrder
      .map((id) => reactionVariations.find((row) => row.id === id))
      .filter(Boolean);
    setGridStore((previousGridStore) => ({
      ...previousGridStore,
      reactionVariations: reorderedVariations
    }));
  };

  const addRow = () => {
    const newRow = createVariationsRow(
      {
        materials: reactionMaterials,
        segments: reactionSegments,
        selectedColumns,
        variations: reactionVariations,
        reactionHasPolymers,
        durationValue,
        durationUnit,
        temperatureValue,
        temperatureUnit,
        gasMode,
        vesselVolume
      }
    );

    if (defaultReactionVolume) {
      reactionVolumeByRowIdRef.current[newRow.id] = defaultReactionVolume;
    }

    setGridStore((previousGridStore) => ({
      ...previousGridStore,
      reactionVariations: [...previousGridStore.reactionVariations, newRow],
    }));
  };

  const sendToOpenStats = () => {
    // The server exports the saved variations, so unsaved edits would silently be left out.
    if (reaction.isPendingToSave) {
      notify({
        title: 'Unsaved changes',
        message: 'Save the reaction before sending its variations to OpenStats.',
        level: 'warning',
      });
      return;
    }

    const selectedCols = gridRef.current.api.getColumnState();

    const columnOrder = selectedCols.filter(
      (col) => !col.hide && col.colId !== 'ag-Grid-SelectionColumn' && col.colId !== 'tools'
    ).map((col) => col.colId);

    const selectedRows = gridRef.current.api.getSelectedRows();
    const variationUuids = selectedRows.map((row) => row.uuid).filter(Boolean);
    if (variationUuids.length === 0) {
      notify({
        title: 'Nothing to send',
        message: 'Select at least one variation row before sending to OpenStats.',
        level: 'warning',
      });
      return;
    }

    const openStats = findOpenStatsApp();
    if (!openStats) {
      notify({
        title: 'OpenStats not configured',
        message: `Third-party app "${OPENSTATS_TPA_NAME}" is not registered on this instance. Ask an admin to add it.`,
        level: 'error',
      });
      return;
    }

    ThirdPartyAppFetcher.fetchVariationsToken(reaction.id, openStats.id, variationUuids, columnOrder)
      .then((url) => {
        if (typeof url !== 'string') {
          throw new Error('OpenStats did not return a link.');
        }
        // Opened after the token round-trip, outside the click, so a pop-up blocker may refuse it.
        // Still wait for a result then: the user may open the link by hand.
        if (!window.open(url, '_blank')) {
          notify({
            title: 'OpenStats window blocked',
            message: `Allow pop-ups for this site and send again, or copy this link into a new tab: ${url}`,
            level: 'warning',
          });
        }
        setAwaitingOpenStatsResult(true);
      })
      .catch((error) => notify({
        title: 'Could not send to OpenStats',
        message: error.message,
        level: 'error',
      }));
  };

  const removeAllRows = () => {
    reactionVolumeByRowIdRef.current = {};
    setGridStore((previousGridStore) => ({
      ...previousGridStore,
      reactionVariations: []
    }));
  };

  const applyColumnSelection = (columns) => {
    setGridStore((previousGridStore) => {
      let updatedReactionVariations = addMissingColumnsToVariations({
        materials: reactionMaterials,
        segments: previousGridStore.reactionSegments,
        selectedColumns: columns,
        variations: previousGridStore.reactionVariations,
        reactionHasPolymers,
        durationValue,
        durationUnit,
        temperatureValue,
        temperatureUnit,
        gasMode,
        vesselVolume
      });
      updatedReactionVariations = removeObsoleteColumnsFromVariations(
        updatedReactionVariations,
        columns
      );

      return {
        ...previousGridStore,
        selectedColumns: columns,
        reactionVariations: updatedReactionVariations,
        columnDefinitions: columnDefinitionsReducer(previousGridStore.columnDefinitions, {
          type: 'apply_column_selection',
          materials: reactionMaterials,
          segments: previousGridStore.reactionSegments,
          selectedColumns: columns,
          gasMode
        }),
        gridVersion: previousGridStore.gridVersion + 1,
      };
    });
  };

  const addVariation = () => (
    <OverlayTrigger
      placement="bottom"
      overlay={(
        <Tooltip>
          Add row with current data from &quot;Scheme&quot; tab.
          <br />
          Changes in &quot;Scheme&quot; tab are not applied to
          {' '}
          <i>existing</i>
          {' '}
          rows.
        </Tooltip>
      )}
    >
      <Button size="sm" onClick={addRow} className="mb-2">
        <i className="fa fa-plus me-1" />
        Add variation
      </Button>
    </OverlayTrigger>
  );

  // Without a registered OpenStats app the button could only ever answer "not configured".
  const sendToTPA = () => (openStatsApp && (
    <OverlayTrigger
      placement="bottom"
      overlay={(
        <Tooltip>
          {reaction.isReadOnly
            ? 'You need write access to store the OpenStats result on this reaction'
            : 'Send data to OpenStats'}
        </Tooltip>
          )}
    >
      {/* A disabled button gets no pointer events, so the span carries the tooltip. */}
      <span className="d-inline-block">
        <Button size="sm" onClick={sendToOpenStats} className="mb-2" disabled={reaction.isReadOnly}>
          <i className="fa fa-external-link me-1" aria-hidden="true" />
          Send to OpenStats
        </Button>
      </span>
    </OverlayTrigger>
  ));

  const exportTable = () => (
    <Button
      size="sm"
      className="mb-2"
      onClick={() => gridRef.current.api.exportDataAsCsv({ processHeaderCallback: processHeaderForCsvExport })}
    >
      <i className="icon-arrow-up-from-bracket me-1" />
      Export to CSV
    </Button>
  );

  if (!asyncDataLoaded) {
    return null;
  }
  const gridOptions = {
    alwaysShowHorizontalScroll: true,
    alwaysShowVerticalScroll: true,
  };

  const context = {
    reactionHasPolymers,
    concentrationContext,
    reactionShortLabel,
    allReactionAnalyses,
    // allReactionAnalyses leaves out unsaved analyses, which the Analyses tab does count.
    analysisTabIndex: (analysisID) => analysisAccordionIndex(reaction.analysisContainers(), analysisID),
    copyRow,
    removeRow,
    setColumnDefinitions,
    requestAutofillConfirmation: setPendingAutofill,
    findAutofillVariationSampleFromAnalysis
  };

  const confirmAutofill = () => {
    pendingAutofill.samples.forEach((sample) => handleAutofillVariationSampleFromAnalysis(sample));
    setPendingAutofill(null);
  };

  return (
    <div>
      <ButtonGroup>
        {addVariation()}
        {sendToTPA()}
        {exportTable()}
        <ColumnSelection
          selectedColumns={selectedColumns}
          availableColumns={{
            ...getReactionMaterialsIDsToLabels(reactionMaterials),
            segments: Object.keys(reactionSegments).reduce((acc, segmentLabel) => {
              acc[segmentLabel] = segmentLabel;
              return acc;
            }, {}),
            properties: { duration: 'Duration', temperature: 'Temperature' },
            metadata: { notes: 'Notes', analyses: 'Analyses', group: 'Group' },
          }}
          onApply={applyColumnSelection}
        />
        <RemoveVariationsModal
          onRemoveAll={removeAllRows}
        />
      </ButtonGroup>
      <div className="ag-theme-alpine ag-theme-reaction-variations" ref={gridWrapperRef}>
        <TopHorizontalScrollbar gridWrapperRef={gridWrapperRef} gridToken={gridToken} />
        <AgGridReact
          // Re-mount grid on version change
          key={`${reaction.id}-schema-${gridVersion}`}
          gridOptions={gridOptions}
          ref={gridRef}
          initialState={initialGridState}
          rowData={reactionVariations}
          getRowId={(params) => params.data.id}
          rowDragManaged
          rowSelection={{ mode: 'multiRow', checkboxes: true, headerCheckbox: true }}
          selectionColumnDef={{ pinned: 'left', width: 50 }}
          columnDefs={columnDefinitions}
          suppressPropertyNamesCheck
          defaultColDef={{
            editable: true,
            sortable: true,
            resizable: true,
            cellStyle: (params) => {
              const { editable } = params.colDef;
              const isEditable = typeof editable === 'function' ? editable(params) : editable;
              return isEditable === false ? { backgroundColor: '#e9ecef' } : null;
            },
          }}
          defaultColGroupDef={{
            resizable: true,
          }}
          dataTypeDefinitions={cellDataTypes}
          tooltipShowDelay={0}
          groupHeaderHeight={53}
          domLayout="autoHeight"
          maintainColumnOrder
          suppressNoRowsOverlay
          suppressDragLeaveHidesColumns
          suppressColumnVirtualisation={typeof window !== 'undefined' && !!window.Cypress}
          context={context}
          /*
           IMPORTANT: In conjunction with `onCellEditRequest`,
           `readOnlyEdit` ensures that all edits of `reaction.variations` go through `updateRow`,
           rather than the grid mutating `reaction.variations` directly on user edits.
           I.e., we take explicit control of state manipulation.
           */
          readOnlyEdit
          onCellEditRequest={updateRow}
          onCellEditingStopped={handleCellEditingStopped}
          onGridPreDestroyed={(event) => persistTableLayout(reaction.id, event, gridStore.columnDefinitions)}
          onStateUpdated={(event) => persistTableLayout(reaction.id, event, gridStore.columnDefinitions)}
          /*
           We need to persist manual row sort (i.e., user changes row order by dragging rows),
           since ag-grid does not persist manual row sort as part of the grid state.
           In contrast to sort by column, we persist manual row sorting in the data, not in the grid state.
           When the event fires, the grid has already mutated the row order, we just need to persist it.
           */
          onRowDragEnd={(event) => handleRowDrag(event)}
          // Signal to `TopHorizontalScrollbar` that ag-grid's DOM nodes have been (re-)created.
          onGridReady={() => setGridToken((token) => token + 1)}
        />
      </div>
      {/*
      The statistics OpenStats sends back are rendered here, below the grid.
      We pass the whole `reaction` (not just its variations) because the summary
      lives on the reaction's "Statistical Analysis" attachments, which the
      component reads + fetches itself.
      */}
      <ReactionVariationsSummary
        reaction={reaction}
        awaitingResult={awaitingOpenStatsResult}
        onContainerFetched={handleOpenStatsContainerFetched}
      />
      <AutofillVariationSamplesModal
        autofill={pendingAutofill}
        onConfirm={confirmAutofill}
        onCancel={() => setPendingAutofill(null)}
      />
    </div>
  );
};

ReactionVariations.propTypes = {
  reaction: PropTypes.instanceOf(Reaction).isRequired,
  onReactionChange: PropTypes.func.isRequired,
};

export default ReactionVariations;
