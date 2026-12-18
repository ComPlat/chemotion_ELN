import React, {
  createContext, memo, useContext, useEffect, useRef, useState
} from 'react';
import PropTypes from 'prop-types';
import classNames from 'classnames';
import { Handle, NodeToolbar, Position } from 'reactflow';
import { Button } from 'react-bootstrap';
import DropTargetMolecule from 'src/apps/mydb/elements/details/predictions/dragNdrop';
import CopyButton from 'src/components/common/CopyButton';
import ApiClient from 'src/api_clients/ChemotionApiClient';

// Node boxes for the forward and retrosynthesis canvases. They live at module
// level so reactflow keeps the same component types between renders, and each
// box keeps its own hover state so hovering does not re-render the whole canvas.

// Actions the boxes can trigger; the Forward / Retro containers provide the
// handlers that apply to their canvas.
export const PredictionFlowContext = createContext({
  onExpand: () => {},
  onToggleFold: () => {},
  onDropSample: () => {},
  onShowMore: () => {},
  onRemoveInput: () => {},
});

const SMILES_PREVIEW = 32;

const shortSmiles = (smiles = '') => (
  smiles.length > SMILES_PREVIEW ? `${smiles.slice(0, SMILES_PREVIEW - 1)}…` : smiles
);

const formatPercent = (value) => (
  Number.isFinite(value) ? `${Math.round(value * 100)}%` : '–'
);

export const imageSrc = (base64) => `data:image/${base64?.startsWith('iVBOR') ? 'png' : 'svg+xml'};base64,${base64}`;

// Forward drawings get one fixed height (4:3 of the box width), so forwardTree.js can stack the boxes evenly.
const Drawing = ({ src, alt, fixed }) => {
  const image = <img className="retro-node__image object-fit-contain" src={imageSrc(src)} alt={alt} />;
  return fixed ? <div className="ratio ratio-4x3">{image}</div> : image;
};

Drawing.propTypes = {
  src: PropTypes.string.isRequired,
  alt: PropTypes.string,
  fixed: PropTypes.bool,
};

Drawing.defaultProps = {
  alt: '',
  fixed: false,
};

// The handles only anchor the edges; users cannot draw their own connections.
const NodeHandles = () => (
  <>
    <Handle type="target" position={Position.Left} isConnectable={false} />
    <Handle type="source" position={Position.Right} isConnectable={false} />
  </>
);

// Hover state for one box; the popup follows it. Closing waits a moment so the
// mouse can move from the box onto the popup.
const useHover = () => {
  const [hovered, setHovered] = useState(false);
  const closeTimer = useRef(null);
  useEffect(() => () => clearTimeout(closeTimer.current), []);
  return [hovered, {
    onMouseEnter: () => {
      clearTimeout(closeTimer.current);
      setHovered(true);
    },
    onMouseLeave: () => {
      closeTimer.current = setTimeout(() => setHovered(false), 200);
    },
  }];
};

// Keep clicks on a box's own buttons from also selecting the box.
const stopping = (handler) => (event) => {
  event.stopPropagation();
  handler();
};

const SHOWN_VENDORS = 5;

const MAX_BATCH = 20;
const BATCH_WAIT_MS = 50;
const RETRY_WAIT_MS = 1000;
const LOOKUP_FAILED = { error: 'PubChem lookup failed' };

const compoundInfoCache = new Map();
const waitingLookups = new Map();

const postCompoundInfos = (smiles) => ApiClient
  .postJson('/api/v1/prediction/compound_infos', { body: { smiles } })
  .catch(() => ({}));

const lookUp = async (smiles) => {
  const results = await postCompoundInfos(smiles);
  const failed = smiles.filter((one) => !results[one] || results[one].error);
  if (failed.length === 0) return results;
  await new Promise((resolve) => { setTimeout(resolve, RETRY_WAIT_MS); });
  return { ...results, ...(await postCompoundInfos(failed)) };
};

const sendWaitingLookups = async () => {
  const batch = [...waitingLookups];
  waitingLookups.clear();
  for (let from = 0; from < batch.length; from += MAX_BATCH) {
    const chunk = batch.slice(from, from + MAX_BATCH);
    // eslint-disable-next-line no-await-in-loop
    const results = await lookUp(chunk.map(([smiles]) => smiles));
    chunk.forEach(([smiles, resolve]) => {
      const info = results[smiles];
      resolve(!info || info.error ? LOOKUP_FAILED : info);
    });
  }
};

const fetchCompoundInfo = (smiles) => {
  if (!compoundInfoCache.has(smiles)) {
    compoundInfoCache.set(smiles, new Promise((resolve) => {
      if (waitingLookups.size === 0) setTimeout(sendWaitingLookups, BATCH_WAIT_MS);
      waitingLookups.set(smiles, resolve);
    }));
  }
  return compoundInfoCache.get(smiles);
};

const useCompoundInfo = (smiles) => {
  const [info, setInfo] = useState(null);
  useEffect(() => {
    let live = true;
    fetchCompoundInfo(smiles).then((json) => { if (live) setInfo(json); });
    return () => { live = false; };
  }, [smiles]);
  return info;
};

const BUY_BADGES = {
  checking: ['unavailable', 'Checking…'],
  unknown: ['unavailable', 'Unknown'],
  yes: ['buyable', 'Buyable'],
  no: ['unavailable', 'Not buyable'],
};

// Buyable means PubChem lists a vendor.
const useBuyStatus = (smiles) => {
  const info = useCompoundInfo(smiles);
  if (!info) return 'checking';
  if (info.error) return 'unknown';
  return info.vendors?.length ? 'yes' : 'no';
};

const BuyBadge = ({ status }) => {
  const [variant, label] = BUY_BADGES[status];
  return <span className={`retro-badge retro-badge--${variant}`}>{label}</span>;
};

BuyBadge.propTypes = {
  status: PropTypes.oneOf(Object.keys(BUY_BADGES)).isRequired,
};

const ExternalLink = ({ href, children }) => (
  <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
);

ExternalLink.propTypes = {
  href: PropTypes.string.isRequired,
  children: PropTypes.node.isRequired,
};

const CompoundInfo = ({ smiles }) => {
  const info = useCompoundInfo(smiles);
  if (!info) {
    return (
      <div className="retro-popup__note">
        <i className="fa fa-spinner fa-spin me-1" aria-hidden="true" />
        Loading…
      </div>
    );
  }
  if (info.error) return <div className="retro-popup__note">PubChem lookup failed</div>;
  if (!info.cid) return <div className="retro-popup__note">Not found in PubChem</div>;

  return (
    <>
      {info.cas && (
        <div>
          {`CAS ${info.cas}`}
          <CopyButton text={info.cas} variant="light" size="xxsm" className="ms-1" tooltipId="copy_cas" />
        </div>
      )}
      <div className="fw-semibold mt-2">Vendors</div>
      {info.vendors.length > 0 ? (
        <ul className="ps-3 my-1">
          {info.vendors.slice(0, SHOWN_VENDORS).map((vendor) => (
            <li key={vendor.name}>
              {vendor.url ? <ExternalLink href={vendor.url}>{vendor.name}</ExternalLink> : vendor.name}
            </li>
          ))}
        </ul>
      ) : (
        <div className="retro-popup__note">No vendor sells this molecule</div>
      )}
      <ExternalLink href={info.pubchem_url}>
        {info.vendors.length > SHOWN_VENDORS
          ? `+${info.vendors.length - SHOWN_VENDORS} more vendors on PubChem`
          : 'View on PubChem'}
      </ExternalLink>
    </>
  );
};

CompoundInfo.propTypes = {
  smiles: PropTypes.string.isRequired,
};

const MoleculePopup = ({ smiles }) => (
  <div className="retro-popup">
    <div className="retro-popup__smiles">
      {smiles}
      <CopyButton text={smiles} variant="light" size="xxsm" className="ms-1" tooltipId="copy_smiles" />
    </div>
    <CompoundInfo smiles={smiles} />
  </div>
);

MoleculePopup.propTypes = {
  smiles: PropTypes.string.isRequired,
};

const MoleculeNodeBox = ({
  id, type, data, selected
}) => {
  const [hovered, hoverHandlers] = useHover();
  const { onExpand, onToggleFold } = useContext(PredictionFlowContext);
  const isRoot = type === 'root';
  const buyStatus = useBuyStatus(data.smiles);
  // Only retrosynthesis molecules (type 'custom') can be expanded further.
  const canExpand = type === 'custom' && !data.expanded;
  const hasLineOut = data.expanded && !data.folded;

  return (
    <div
      className={classNames('retro-node', {
        'retro-node--root': isRoot,
        'retro-node--buyable': buyStatus === 'yes',
        'retro-node--selected': selected,
      })}
      // eslint-disable-next-line react/jsx-props-no-spreading
      {...hoverHandlers}
    >
      <NodeToolbar
        isVisible={hovered}
        position={hasLineOut ? Position.Top : Position.Right}
        align={hasLineOut ? 'center' : 'start'}
        offset={4}
        {...hoverHandlers}
      >
        <MoleculePopup smiles={data.smiles} />
      </NodeToolbar>
      <NodeHandles />

      {isRoot && <div className="retro-node__label">Target</div>}
      {data.svg
        ? <Drawing src={data.svg} alt={data.smiles} fixed={type === 'outcome'} />
        : <div className="retro-node__smiles">{shortSmiles(data.smiles)}</div>}
      <BuyBadge status={buyStatus} />
      {type === 'outcome' && (
        <div className="retro-node__rank">{`#${data.rank} · ${formatPercent(data.prob)}`}</div>
      )}

      {data.expanded && (
        <button
          type="button"
          className="retro-node__toggle"
          title={data.folded ? 'Show this branch' : 'Hide this branch'}
          onClick={stopping(() => onToggleFold(id))}
        >
          <i className={`fa fa-chevron-${data.folded ? 'right' : 'down'}`} aria-hidden="true" />
          {data.folded && <span className="ms-1">{`${data.hiddenCount} hidden`}</span>}
        </button>
      )}
      {canExpand && (
        <button
          type="button"
          className="retro-node__toggle"
          title="Find precursors (or double-click the molecule)"
          onClick={stopping(() => onExpand({ id, type, data }))}
        >
          <i className="fa fa-plus" aria-hidden="true" />
        </button>
      )}
    </div>
  );
};

MoleculeNodeBox.propTypes = {
  id: PropTypes.string.isRequired,
  type: PropTypes.string.isRequired,
  // eslint-disable-next-line react/forbid-prop-types
  data: PropTypes.object.isRequired,
  selected: PropTypes.bool,
};

MoleculeNodeBox.defaultProps = {
  selected: false,
};

const ReactionNodeBox = ({ data, selected }) => {
  const [hovered, hoverHandlers] = useHover();

  return (
    <div
      className={classNames('retro-reaction', { 'retro-reaction--selected': selected })}
      // eslint-disable-next-line react/jsx-props-no-spreading
      {...hoverHandlers}
    >
      <NodeToolbar isVisible={hovered} position={Position.Top} offset={4} {...hoverHandlers}>
        <div className="retro-popup retro-popup--reaction">
          {data.svg && <img src={imageSrc(data.svg)} alt={data.smiles} />}
          <div>
            Plausibility:
            {' '}
            <b>{formatPercent(data.plausibility)}</b>
          </div>
          {data.necessary_reagent && (
            <div>
              Necessary reagent:
              {' '}
              <b>{data.necessary_reagent}</b>
            </div>
          )}
        </div>
      </NodeToolbar>
      <NodeHandles />
      <span className="retro-reaction__rank">{`#${data.rank}`}</span>
      <span className="retro-reaction__score">{formatPercent(data.plausibility)}</span>
    </div>
  );
};

ReactionNodeBox.propTypes = {
  // eslint-disable-next-line react/forbid-prop-types
  data: PropTypes.object.isRequired,
  selected: PropTypes.bool,
};

ReactionNodeBox.defaultProps = {
  selected: false,
};

// Forward synthesis input: one of Reactant / Reagent / Solvent, filled by
// dropping a sample from the element list.
const ForwardInputNodeBox = ({ data }) => {
  const { onDropSample, onRemoveInput } = useContext(PredictionFlowContext);

  return (
    <div className={classNames('retro-node', 'retro-node--input', { 'retro-node--filled': data.smiles })}>
      <NodeHandles />
      {data.smiles && (
        <Button
          variant="link"
          size="sm"
          className="position-absolute top-0 end-0 m-1 p-0 lh-1 text-secondary nodrag"
          aria-label={`Remove ${data.label}`}
          onClick={stopping(() => onRemoveInput(data.label))}
        >
          <i className="fa fa-times small" aria-hidden="true" />
        </Button>
      )}
      <div className="retro-node__label">{data.label}</div>
      {data.png && <Drawing src={data.png} alt={data.smiles} fixed />}
      {data.smiles
        ? <div className="retro-node__smiles" title={data.smiles}>{shortSmiles(data.smiles)}</div>
        : (
          <>
            <div className="retro-node__smiles">{data.optional ? 'optional' : 'required'}</div>
            <div className="retro-node__drop nodrag">
              <DropTargetMolecule onChange={(event) => onDropSample(data.label, event)} />
            </div>
          </>
        )}
    </div>
  );
};

ForwardInputNodeBox.propTypes = {
  // eslint-disable-next-line react/forbid-prop-types
  data: PropTypes.object.isRequired,
};

const SynthesisNodeBox = ({ data }) => (
  <div className={classNames('retro-reaction', 'retro-reaction--synthesis', { 'retro-reaction--ready': data.ready })}>
    <NodeHandles />
    <i className="fa fa-flask" aria-hidden="true" />
    <span className="retro-reaction__score">Synthesis</span>
  </div>
);

SynthesisNodeBox.propTypes = {
  // eslint-disable-next-line react/forbid-prop-types
  data: PropTypes.object.isRequired,
};

// Stands in for the ranked products that are not drawn yet.
const MoreNodeBox = ({ data }) => {
  const { onShowMore } = useContext(PredictionFlowContext);

  return (
    <div className="retro-node border-0 shadow-none p-0 bg-transparent">
      <Button variant="outline-primary" size="sm" className="w-100 nodrag" onClick={stopping(onShowMore)}>
        <i className="fa fa-chevron-down me-1" aria-hidden="true" />
        {`Show ${data.next} more (${data.remaining} left)`}
      </Button>
    </div>
  );
};

MoreNodeBox.propTypes = {
  // eslint-disable-next-line react/forbid-prop-types
  data: PropTypes.object.isRequired,
};

const MoleculeNode = memo(MoleculeNodeBox);
const ReactionNode = memo(ReactionNodeBox);
const ForwardInputNode = memo(ForwardInputNodeBox);
const SynthesisNode = memo(SynthesisNodeBox);
const MoreNode = memo(MoreNodeBox);

export const retroNodeTypes = {
  root: MoleculeNode,
  custom: MoleculeNode,
  reaction: ReactionNode,
};

export const forwardNodeTypes = {
  forwardInput: ForwardInputNode,
  synthesis: SynthesisNode,
  outcome: MoleculeNode,
  more: MoreNode,
};

// Key to the canvas symbols; `variant` picks the forward or retro entries.
export const PredictionLegend = ({ variant }) => (
  <div className="retro-legend">
    <span>
      <span className="retro-badge retro-badge--buyable">Buyable</span>
      {' '}
      a vendor on PubChem sells it
    </span>
    <span>
      <span className="retro-badge retro-badge--unavailable">Not buyable</span>
      {' '}
      no vendor found
    </span>
    {variant === 'retro' ? (
      <>
        <span>
          <span className="retro-reaction retro-reaction--legend">#1</span>
          {' '}
          reaction rank · plausibility
        </span>
        <span>
          <i className="fa fa-plus" aria-hidden="true" />
          {' '}
          find precursors
        </span>
        <span>
          <i className="fa fa-chevron-down" aria-hidden="true" />
          {' '}
          hide / show branch
        </span>
      </>
    ) : (
      <span>
        <span className="retro-node__rank">#1 · 85%</span>
        {' '}
        product rank · probability
      </span>
    )}
  </div>
);

PredictionLegend.propTypes = {
  variant: PropTypes.oneOf(['forward', 'retro']).isRequired,
};
