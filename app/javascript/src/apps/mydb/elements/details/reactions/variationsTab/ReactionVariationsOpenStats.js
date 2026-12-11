/*
What the variations grid hands to OpenStats.

OpenStats reads the rows the server exports (Usecases::Reactions::Variations::ThirdPartyAppExport)
column by column, in the order of `columnOrder`: each entry is a path into a row, such as
`startingMaterials.0.mass` - the mass of the first starting material - or `metadata.group`. Materials
are addressed by their position in the reaction, the way a variation stores them, so the columns of
the grid translate into paths without knowing the samples. Columns OpenStats has no value for - the
controls, the analyses, segments, derived quantities - are left out.
*/

const OPENSTATS_MATERIAL_GROUPS = {
  starting_materials: 'startingMaterials',
  reactants: 'reactants',
  solvents: 'solvents',
  products: 'products',
};

const OPENSTATS_MATERIAL_FIELDS = {
  mass: 'mass',
  volume: 'volume',
  amount: 'amount',
};

const OPENSTATS_ROW_FIELDS = {
  variation_group: 'metadata.group',
  variation_notes: 'metadata.notes',
  reaction_temperature: 'properties.temperature',
  reaction_duration: 'properties.duration',
};

const MATERIAL_COLUMN = /^(starting_materials|reactants|solvents|products)_(\d+)_(\w+)$/;

// The OpenStats path of a grid column, or null if OpenStats has no value for it.
const openStatsColumnPath = (colId) => {
  if (OPENSTATS_ROW_FIELDS[colId]) {
    return OPENSTATS_ROW_FIELDS[colId];
  }
  const match = MATERIAL_COLUMN.exec(colId ?? '');
  if (!match) {
    return null;
  }
  const [, matGroup, sampleIdx, field] = match;
  // A product's equivalent is its yield.
  const target = field === 'eq'
    ? (matGroup === 'products' ? 'yield' : 'equivalent')
    : OPENSTATS_MATERIAL_FIELDS[field];

  return target ? `${OPENSTATS_MATERIAL_GROUPS[matGroup]}.${sampleIdx}.${target}` : null;
};

// The visible columns of the grid, in the order it shows them, as OpenStats paths.
const openStatsColumnOrder = (columnState) => [
  ...new Set(
    (columnState ?? [])
      .filter((column) => !column.hide)
      .map((column) => openStatsColumnPath(column.colId))
      .filter(Boolean)
  ),
];

/*
The ids of the stored variations behind the selected grid rows. A grid row's `idx` is its position
in the list, which is also the position of its stored variation (see ReactionVariations).
*/
const selectedVariationIds = (selectedRows, storedVariations) => (selectedRows ?? [])
  .map((row) => storedVariations?.[row.idx]?.id)
  .filter(Boolean);

export {
  openStatsColumnPath,
  openStatsColumnOrder,
  selectedVariationIds,
};
