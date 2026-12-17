// Forward synthesis canvas layout: the three inputs on the left, the synthesis
// step in the middle and the predicted products on the right, best rank first.
// Both columns are centred on the synthesis step. Positions are vertical
// centres: render with nodeOrigin={[0, 0.5]}.
import {
  MOLECULE_COLUMN, arrowEdge, cheapestPrice
} from 'src/apps/mydb/elements/details/predictions/retroTree';

// Node ids double as the labels ForwardActions.handleChange switches on.
export const FORWARD_INPUTS = [
  { id: 'Reactant', optional: false },
  { id: 'Reagent', optional: true },
  { id: 'Solvent', optional: true },
];

// Products shown at first, and how many more each "Show more" click reveals.
export const OUTCOME_PAGE = 5;

const SYNTHESIS_ID = 'Synthesis';
const SYNTHESIS_COLUMN = 200;

// Box heights follow the fixed 120px drawings in prediction.scss.
const INPUT_HEIGHT = { filled: 190, empty: 100 };
const OUTCOME_HEIGHT = 152;
const MORE_HEIGHT = 31;
const GAP = 24;
const OUTCOME_ROW = OUTCOME_HEIGHT + GAP;

const centredRow = (index, count) => (index - (count - 1) / 2) * OUTCOME_ROW;

const inputCentres = (inputs) => {
  const heights = FORWARD_INPUTS.map(({ id }) => (inputs[id]?.smiles ? INPUT_HEIGHT.filled : INPUT_HEIGHT.empty));
  const total = heights.reduce((sum, h) => sum + h, 0) + GAP * (heights.length - 1);
  let top = -total / 2;
  return heights.map((h) => {
    const centre = top + h / 2;
    top += h + GAP;
    return centre;
  });
};

// `inputs` maps an input id to { smiles, png } of the dropped sample. Only the
// best `visibleCount` products are drawn; a "more" button below them stands for
// the rest.
export function layoutForward(inputs = {}, outcomes = [], visibleCount = OUTCOME_PAGE) {
  const nodes = [];
  const edges = [];

  const inputYs = inputCentres(inputs);
  FORWARD_INPUTS.forEach(({ id, optional }, i) => {
    nodes.push({
      id,
      type: 'forwardInput',
      data: { label: id, optional, ...inputs[id] },
      position: { x: 0, y: inputYs[i] },
      selectable: false,
    });
    edges.push(arrowEdge(id, SYNTHESIS_ID));
  });

  nodes.push({
    id: SYNTHESIS_ID,
    type: 'synthesis',
    data: { ready: Boolean(inputs.Reactant?.smiles) },
    position: { x: MOLECULE_COLUMN, y: 0 },
    selectable: false,
  });

  const sorted = [...outcomes].sort((a, b) => a.rank - b.rank);
  const shown = sorted.slice(0, visibleCount);
  const remaining = sorted.length - shown.length;
  const outcomeX = MOLECULE_COLUMN + SYNTHESIS_COLUMN;

  shown.forEach((outcome, i) => {
      const id = `outcome.${i}`;
      nodes.push({
        id,
        type: 'outcome',
        data: {
          smiles: outcome.smiles,
          svg: outcome.png,
          buy: outcome.is_buyable,
          buyables: outcome.buyables,
          price: cheapestPrice(outcome.buyables),
          rank: outcome.rank,
          prob: outcome.prob,
        },
        position: { x: outcomeX, y: centredRow(i, shown.length) },
      });
      edges.push(arrowEdge(SYNTHESIS_ID, id, outcome.rank === 1));
    });

  if (remaining > 0) {
    nodes.push({
      id: 'outcome.more',
      type: 'more',
      data: { remaining, next: Math.min(OUTCOME_PAGE, remaining) },
      position: {
        x: outcomeX,
        y: centredRow(shown.length - 1, shown.length) + OUTCOME_HEIGHT / 2 + GAP + MORE_HEIGHT / 2,
      },
      selectable: false,
    });
  }

  return { nodes, edges };
}
