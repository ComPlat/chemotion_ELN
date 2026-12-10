import React, { useCallback, useContext, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import {
  Button, Col, Form, OverlayTrigger, Popover, Row, Table
} from 'react-bootstrap';
import { Select } from 'src/components/common/Select';
import { StoreContext } from 'src/stores/mobx/RootStore';
import { patchMofDetails } from 'src/components/mof/mofUtils';

// Inline (SUR)MOF configuration, shown on the Properties tab when the sample
// type is MOF. Persisted on sample_details.mof; see mofUtils.js for the field
// shape and how identifiers are preserved while editing metadata.

const SUBSTRATE_OPTIONS = ['Silicon', 'Glass', 'Aluminium oxide'].map((v) => ({ label: v, value: v }));
const COATING_OPTIONS = ['Gold', 'Platinum'].map((v) => ({ label: v, value: v }));
const CATENATION_OPTIONS = ['cat0', 'cat1', 'cat2', 'cat3'].map((v) => ({ label: v, value: v }));
const TOPOLOGY_OPTIONS = [
  ['pcu', 'Primitive cubic net; commonly represented by 6-connected nodes.'],
  ['fcu', 'Face-centred cubic net; commonly represented by 12-connected nodes.'],
  ['bcu', 'Body-centred cubic topology.'],
  ['dia', 'Diamond-like 4-connected network.'],
  ['sod', 'Sodalite-type cage network.'],
  ['rho', 'RHO-type cage-based network.'],
  ['rtl', 'Three-dimensional net with rtl connectivity.'],
  ['pts', 'Three-dimensional net with pts connectivity.'],
  ['sql', 'Two-dimensional square-grid topology.'],
  ['hcb', 'Two-dimensional honeycomb topology.'],
  ['kgm', 'Two-dimensional kagome topology.'],
  ['fes', 'Three-dimensional framework topology.'],
  ['lon', 'Three-dimensional net with lon connectivity.'],
  ['nbo', 'Niobium-oxide-type net.'],
  ['acs', 'Three-dimensional net with acs connectivity.'],
  ['tbo', 'Truncated-bipyramidal / cubic-type network (topology label).'],
  ['ith', 'Three-dimensional net identified by the symbol ith.'],
  ['srs', 'Three-connected chiral three-dimensional network.'],
  ['nbo-a', 'Variant/related net associated with nbo.'],
  ['rtl-a', 'Variant/related net associated with rtl.'],
  ['pts-a', 'Variant/related net associated with pts.'],
  ['mtn', 'Net associated with the MFI zeolite framework family.'],
  ['zeo', 'Broad zeolite-related framework designation; not a single unique net symbol in all contexts.'],
  ['bnn', 'Boron-nitride-related network.'],
  ['qtz', 'Quartz-type network.'],
  ['utp', 'Three-dimensional uninodal net with 3-connected nodes.'],
  ['cds', 'Cadmium-sulfide-type network.'],
  ['ths', 'ThSi₂-type network.'],
  ['sod-a', 'Variant/related net associated with sod.'],
].map(([value, description]) => ({ label: value, value, description }));

const toOption = (value) => (value ? { label: value, value } : null);

const emptyDefect = () => ({
  defect_type: '',
  description: '',
});

/**
 * (SUR)MOF details editor. Fully controlled: every edit calls onChange with the
 * next mof object so it can be persisted onto
 * sample_details.mof. Uses Chemotion's shared Select / Form components.
 */
const MofDetails = ({ mof, onChange, disabled }) => {
  const data = mof || {};
  const topologyOption = TOPOLOGY_OPTIONS.find((option) => option.value === data.topology);
  const surfaceCoated = data.surface_coated ?? Boolean(data.substrate || data.coating || data.dimensions);
  const fragments = useMemo(() => (mof?.fragments || []), [mof]);
  const defects = useMemo(() => (mof?.defects || []), [mof]);
  // Optional fragment columns, revealed on demand via the toolbar toggle buttons.
  const [extraCols, setExtraCols] = useState({ smiles: false, inchikey: false, comment: false });
  const toggleCol = useCallback((key) => setExtraCols((cols) => ({ ...cols, [key]: !cols[key] })), []);
  const { notifications } = useContext(StoreContext) || {};

  // Preserve the full analysis identifier unless its structural inputs change.
  const update = useCallback((patch) => {
    onChange(patchMofDetails(mof || {}, patch));
  }, [mof, onChange]);

  const updateFragment = useCallback((index, patch) => {
    if (disabled) return;
    update({ fragments: fragments.map((frag, idx) => (idx === index ? { ...frag, ...patch } : frag)) });
  }, [fragments, update, disabled]);

  // The fragment ratio holds the derived stoichiometric coefficient (e.g. a node
  // to linker ratio of 1:6), so it is a non-negative number and not capped at 1.
  // A negative or non-numeric entry warns and is floored at 0.
  const updateRatio = useCallback((index, value) => {
    if (value === '') {
      updateFragment(index, { ratio: null });
      return;
    }
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric < 0) {
      notifications?.add?.({
        message: 'Ratio value should be a non-negative number',
        level: 'error',
      });
    }
    const safe = Number.isFinite(numeric) ? Math.max(0, numeric) : 0;
    updateFragment(index, { ratio: safe });
  }, [updateFragment, notifications]);

  const updateDefect = useCallback((index, patch) => {
    update({ defects: defects.map((defect, idx) => (idx === index ? { ...defect, ...patch } : defect)) });
  }, [defects, update]);

  const addDefect = useCallback(() => {
    update({ defects: [...defects, emptyDefect()] });
  }, [defects, update]);

  const removeDefect = useCallback((index) => {
    update({ defects: defects.filter((_, idx) => idx !== index) });
  }, [defects, update]);

  const cell = (index, field) => (
    <Form.Control
      size="sm"
      type="text"
      aria-label={field === 'type_function' ? 'Fragment type/function' : 'Fragment comment'}
      value={fragments[index][field] || ''}
      disabled={disabled}
      onChange={(e) => updateFragment(index, { [field]: e.target.value })}
    />
  );

  const defectCell = (index, field, placeholder = '') => (
    <Form.Control
      size="sm"
      type="text"
      value={defects[index][field] || ''}
      placeholder={placeholder}
      disabled={disabled}
      onChange={(e) => updateDefect(index, { [field]: e.target.value })}
    />
  );

  return (
    <div className="mof-details">
      {surfaceCoated && (
        <Row className="mb-4">
          <Col md={4}>
            <Form.Group>
              <Form.Label>substrate</Form.Label>
              <Select
                name="mofSubstrate"
                isClearable
                isDisabled={disabled}
                value={toOption(data.substrate)}
                options={SUBSTRATE_OPTIONS}
                onChange={(opt) => update({ substrate: opt?.value || '' })}
              />
            </Form.Group>
          </Col>
          <Col md={4}>
            <Form.Group>
              <Form.Label>coating</Form.Label>
              <Select
                name="mofCoating"
                isClearable
                isDisabled={disabled}
                value={toOption(data.coating)}
                options={COATING_OPTIONS}
                onChange={(opt) => update({ coating: opt?.value || '' })}
              />
            </Form.Group>
          </Col>
          <Col md={4}>
            <Form.Group>
              <Form.Label>dimensions</Form.Label>
              <Form.Control
                type="text"
                value={data.dimensions || ''}
                disabled={disabled}
                onChange={(e) => update({ dimensions: e.target.value })}
              />
            </Form.Group>
          </Col>
        </Row>
      )}

      <hr className="my-4" />
      <section className="mof-fragments-section mb-4" aria-label="MOF configuration">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
          <h5 className="mb-0">MOF configuration</h5>
          <div className="d-flex align-items-center gap-2">
            <Button
              size="sm"
              variant={extraCols.smiles ? 'secondary' : 'outline-secondary'}
              active={extraCols.smiles}
              onClick={() => toggleCol('smiles')}
            >
              SMILES
            </Button>
            <Button
              size="sm"
              variant={extraCols.inchikey ? 'secondary' : 'outline-secondary'}
              active={extraCols.inchikey}
              onClick={() => toggleCol('inchikey')}
            >
              InChIKey
            </Button>
            <Button
              size="sm"
              variant={extraCols.comment ? 'secondary' : 'outline-secondary'}
              active={extraCols.comment}
              onClick={() => toggleCol('comment')}
            >
              Comment
            </Button>
          </div>
        </div>
        <Table bordered size="sm" className="mof-fragments-table mb-0">
          <thead>
            <tr>
              <th style={{ width: '11%' }}>Type/Function</th>
              <th>Molecule</th>
              {extraCols.smiles && <th>SMILES</th>}
              {extraCols.inchikey && <th>InChIKey</th>}
              <th style={{ width: '22%' }}>IUPAC</th>
              <th style={{ width: '6%' }}>Ratio</th>
              {extraCols.comment && <th>Comment</th>}
            </tr>
          </thead>
          <tbody>
            {fragments.length === 0 && (
              <tr>
                <td
                  colSpan={4 + (extraCols.smiles ? 1 : 0) + (extraCols.inchikey ? 1 : 0)
                    + (extraCols.comment ? 1 : 0)}
                  className="text-muted text-center py-3"
                >
                  Fragments are populated from the CIF.
                </td>
              </tr>
            )}
            {fragments.map((frag, index) => {
              const svgSrc = frag.svg_file ? `/images/molecules/${frag.svg_file}` : null;
              const name = frag.sum_formula || frag.iupac || frag.smiles || '';
              return (
                // eslint-disable-next-line react/no-array-index-key
                <tr key={index}>
                  <td>{cell(index, 'type_function')}</td>
                  <td className="align-middle text-start">
                    {svgSrc ? (
                      <OverlayTrigger
                        trigger={['hover', 'focus']}
                        placement="right"
                        overlay={(
                          <Popover id={`mof-fragment-${index}`}>
                            <Popover.Header as="h3" className="text-break font-monospace">
                              {frag.smiles}
                            </Popover.Header>
                            <Popover.Body>
                              <img
                                src={svgSrc}
                                alt={frag.smiles}
                                style={{ maxWidth: '32vw', maxHeight: '26vh' }}
                              />
                            </Popover.Body>
                          </Popover>
                        )}
                      >
                        <span className="text-break" role="button" tabIndex={0}>{name}</span>
                      </OverlayTrigger>
                    ) : (
                      <span className="text-break">
                        {name || <span className="text-muted">(no structure)</span>}
                      </span>
                    )}
                  </td>
                  {extraCols.smiles && (
                    <td className="align-middle text-start text-break">{frag.smiles || ''}</td>
                  )}
                  {extraCols.inchikey && (
                    <td className="align-middle text-break font-monospace small">{frag.inchikey || ''}</td>
                  )}
                  <td className="align-middle text-start text-break">{frag.iupac || ''}</td>
                  <td>
                    <Form.Control
                      size="sm"
                      type="number"
                      min={0}
                      step="any"
                      aria-label="Fragment ratio"
                      placeholder="Unknown"
                      value={frag.ratio ?? ''}
                      disabled={disabled}
                      onChange={(e) => updateRatio(index, e.target.value)}
                    />
                  </td>
                  {extraCols.comment && <td>{cell(index, 'comment')}</td>}
                </tr>
              );
            })}
          </tbody>
        </Table>
      </section>

      <hr className="my-4" />
      <Row className="mb-4 align-items-start">
        <Col md={3}>
          <Form.Group controlId="mofFormatId">
            <Form.Label>Format ID</Form.Label>
            <Form.Control type="text" value={data.format_id || ''} disabled readOnly />
          </Form.Group>
        </Col>
        <Col md={3}>
          <Form.Group controlId="mofFormatKey">
            <Form.Label>Format Key</Form.Label>
            <Form.Control type="text" value={data.format_key || ''} disabled readOnly />
          </Form.Group>
        </Col>
        <Col md={3}>
          <Form.Group>
            <Form.Label>Topology Code(s)</Form.Label>
            <Select
              name="mofTopology"
              isClearable={false}
              isDisabled={disabled}
              value={toOption(data.topology)}
              options={TOPOLOGY_OPTIONS}
              aria-describedby={topologyOption ? 'mofTopologyDescription' : undefined}
              onChange={(opt) => update({ topology: opt?.value || '' })}
            />
          </Form.Group>
        </Col>
        <Col md={3}>
          <Form.Group>
            <Form.Label>Catenation</Form.Label>
            <Select
              name="mofCatenation"
              isClearable={false}
              isDisabled={disabled}
              value={toOption(data.cat)}
              options={CATENATION_OPTIONS}
              onChange={(opt) => update({ cat: opt?.value || '' })}
            />
          </Form.Group>
        </Col>
      </Row>

      {topologyOption && (
        <p id="mofTopologyDescription" className="small text-muted mb-0" aria-live="polite">
          <strong>{topologyOption.value}</strong>
          {`: ${topologyOption.description}`}
        </p>
      )}

      <hr className="my-4" />
      <section className="mof-defects-section" aria-label="Defects">
        <div className="d-flex justify-content-between align-items-center mb-2">
          <h5 className="mb-0">Defects</h5>
          {!disabled && (
            <Button size="sm" variant="primary" onClick={addDefect} aria-label="Add defect">
              <i className="fa fa-plus" />
            </Button>
          )}
        </div>
        <Table bordered size="sm" className="mof-defects-table mb-0">
          <thead>
            <tr>
              <th style={{ width: '30%' }}>Type of defect</th>
              <th>Description</th>
              {!disabled && <th style={{ width: '48px', whiteSpace: 'nowrap' }} aria-label="Actions" />}
            </tr>
          </thead>
          <tbody>
            {defects.length === 0 && (
              <tr>
                <td colSpan={2 + (disabled ? 0 : 1)} className="text-muted text-center py-3">
                  No defects yet.
                  {!disabled && ' Use the + button to add one.'}
                </td>
              </tr>
            )}
            {defects.map((defect, index) => (
              // eslint-disable-next-line react/no-array-index-key
              <tr key={index}>
                <td>{defectCell(index, 'defect_type')}</td>
                <td>{defectCell(index, 'description')}</td>
                {!disabled && (
                  <td className="text-center align-middle" style={{ width: '48px', whiteSpace: 'nowrap' }}>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => removeDefect(index)}
                      aria-label="Remove defect"
                    >
                      <i className="fa fa-minus" />
                    </Button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </Table>
      </section>
    </div>
  );
};

MofDetails.propTypes = {
  onChange: PropTypes.func.isRequired,
  mof: PropTypes.shape({
    fragments: PropTypes.arrayOf(PropTypes.object),
    defects: PropTypes.arrayOf(PropTypes.object),
    format_id: PropTypes.string,
    format_key: PropTypes.string,
    topology: PropTypes.string,
    cat: PropTypes.string,
    ccdc_no: PropTypes.string,
    surface_coated: PropTypes.bool,
    substrate: PropTypes.string,
    coating: PropTypes.string,
    dimensions: PropTypes.string,
    mofid: PropTypes.string,
    mofkey: PropTypes.string,
    filename: PropTypes.string,
  }),
  disabled: PropTypes.bool,
};

MofDetails.defaultProps = {
  mof: null,
  disabled: false,
};

export default MofDetails;
